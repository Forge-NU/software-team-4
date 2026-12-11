import { Map as LibreMap, Marker, setWorkerUrl, type GeoJSONSource, type StyleSpecification } from "maplibre-gl";
import { Asset } from "expo-asset";
import { useEffect, useRef } from "react";
import "maplibre-gl/dist/maplibre-gl.css";
import { fitBuildingCamera, isBuildingCentered } from "@/map/building-camera";
import { fitRouteCamera, routeOverlay, routeLineColor, indoorConnectorFilter, INDOOR_CONNECTOR_COLOR,
  ROUTE_FINISH_COLOR, ROUTE_START_ICON, ROUTE_START_PIN_SIZE, TUNNEL_COLOR, type WalkingRoute } from "@/map/walking-route";
import {
  LOCATE_ZOOM, RING_SCALE_AT_ZOOM_22, USER_ACCURACY_LAYER, USER_DOT_LAYER, USER_LOCATION_COLOR,
  USER_LOCATION_SOURCE, userLocationOverlay, type UserPosition,
} from "@/map/user-location";
import { pinsToGeoJSON, PLACE_LAYER, PLACE_SELECTED_LAYER, PLACE_SOURCE, type PlacePin } from "@/map/place-pins";
import { catalogLabelColor, diningLabelColor } from "@/map/map-filters";
import {
  EMPTY_ROUTE_LABELS, ROUTE_DESTINATION_LAYER, ROUTE_LABEL_BLOCK_LAYER, ROUTE_LABEL_SOURCE, ROUTE_NAME_LAYER,
  routeBlockFilter, routeBlockLayout, routeBlockPaint, routeDestinationFilter, routeDestinationLayout,
  routeLabelCoordinates, routeNameFilter, routeNameLayout, routeNameMinZoom, routeNamePaint,
} from "@/map/route-labels";

import {
  ARRIVAL_CAMERA_PADDING, ARRIVAL_MAX_ZOOM, ARRIVAL_HIGHLIGHT_LAYER, ARRIVAL_HIGHLIGHT_PAINT, CAMERA_PADDING, CAMPUS_CENTER, CAMPUS_STYLE, closestEntrance, containsBounds,
  EMPTY_LINES, EMPTY_POINTS, ENTRANCE_LAYER, UNKNOWN_ENTRANCE_LAYER, ICON_SIZE, GRAY_CAMPUS_STYLE, areMarkersInFrame, sameEntranceIds,
  type CampusMapProps, type MapSelection,
} from "@/map/types";

const iconUrls = {
  "entrance-steps": Asset.fromModule(require("../../assets/images/entrances/stair_enterance.png")).uri,
  "entrance-ramp": Asset.fromModule(require("../../assets/images/entrances/ramp_enterance.png")).uri,
};

const baseStyle = CAMPUS_STYLE as StyleSpecification;
const startPinUrl = Asset.fromModule(ROUTE_START_ICON).uri;

// Expo's web target uses the same session/UI with GL JS; iOS/Android use Native.
export function MapView(props: CampusMapProps) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<LibreMap | null>(null);
  const latest = useRef(props);
  const apply = useRef<(() => void) | null>(null);
  useEffect(() => { latest.current = props; apply.current?.(); }, [props]);

  useEffect(() => {
    let disposed = false;
    let observer: ResizeObserver | undefined;
    let timer: ReturnType<typeof setInterval> | undefined;
    void (async () => {
      if (disposed || !container.current) return;
      // Metro does not emit GL JS 6's worker from import.meta.url. npm's
      // postinstall copies the matching installed worker into Expo public/.
      setWorkerUrl(new URL("/vendor/maplibre-gl-worker.mjs", window.location.href).href);
      const instance = new LibreMap({
        container: container.current, style: baseStyle, center: CAMPUS_CENTER, zoom: 16,
        attributionControl: false, maxZoom: 21,
      });
      map.current = instance;
      let ready = false;
      let appliedKey = "";
      let highlightedId: string | undefined;
      let fittedKey = "";
      let fittedSelection: MapSelection | null = null;
      let fittedRoute: WalkingRoute | null = null;
      let overlayRoute: WalkingRoute | null | undefined;
      let overlayUser: UserPosition | null | undefined;
      let overlayPlaces: PlacePin[] | undefined;
      let highlightedPlace: string | null | undefined;
      let labelsVisible: boolean | undefined;
      let catalog: CampusMapProps["buildings"];
      let dining: CampusMapProps["diningGroups"];
      let buildingMarkers: Marker[] = [];
      let diningMarkers: Marker[] = [];
      let startMarker: Marker | null = null;
      let displayedStart: CampusMapProps["routeStart"] = null;
      let indoor = false;
      let overlayLabels: CampusMapProps["routeLabels"];
      let labelZoom = -1;
      let handledRecenter = 0;
      let frameCount = 0;
      let fitFrame = 0;
      instance.on("render", () => { frameCount += 1; });
      instance.on("error", () => {
        appliedKey = "";
        latest.current.onInvalidated();
        latest.current.onError("Some map resources could not load. Check the network connection.");
      });
      instance.on("webglcontextlost", () => {
        ready = false;
        fittedKey = "";
        fittedRoute = null;
        overlayRoute = undefined;
        overlayUser = undefined;
        overlayPlaces = undefined;
        overlayLabels = undefined;
        labelZoom = -1;
        highlightedPlace = undefined;
        indoor = !latest.current.indoorRouting;
        highlightedId = undefined;
        latest.current.onInvalidated();
        latest.current.onError("Map rendering paused. Waiting for graphics to recover.");
      });
      instance.on("webglcontextrestored", () => {
        ready = Boolean(instance.getLayer(ENTRANCE_LAYER));
        update();
      });
      const update = () => {
        if (!ready || disposed) return;
        const { frame, route, destinationFocus, arrivalEntranceId, routeStart, walkingPaths, showWalkingNetwork = true, routeStartDraggable,
          indoorRouting, userLocation, recenterRequest, places, selectedPlaceId, active } = latest.current;
        if (indoorRouting !== indoor) {
          const style = indoorRouting ? GRAY_CAMPUS_STYLE : CAMPUS_STYLE;
          for (const layer of style.layers) {
            for (const [property, value] of Object.entries(layer.paint ?? {})) {
              if (property.endsWith("-color")) {
                instance.setPaintProperty(layer.id, property as Parameters<LibreMap["setPaintProperty"]>[1], value);
              }
            }
          }
          for (const [id, color] of [
            ["campus-surface-lines", "#ad398f"], ["campus-approach-lines", "#ad398f"],
            ["campus-illustration-lines", "#0877bb"],
          ]) {
            instance.setPaintProperty(id, "line-color", indoorRouting ? "#777777" : color);
          }
          indoor = indoorRouting;
        }
        if (routeStart) {
          if (!startMarker) {
            const element = document.createElement("div");
            element.dataset.testid = "walking-start-pin";
            element.setAttribute("role", "img");
            element.setAttribute("aria-label", "Walking start pin");
            Object.assign(element.style, {
              width: `${ROUTE_START_PIN_SIZE.width}px`, height: `${ROUTE_START_PIN_SIZE.height}px`,
              background: `url("${startPinUrl}") center bottom / contain no-repeat`,
            });
            startMarker = new Marker({ element, anchor: "bottom", draggable: routeStartDraggable })
              .setLngLat(routeStart).addTo(instance);
            startMarker.on("dragend", () => {
              const point = startMarker?.getLngLat();
              if (point) latest.current.onMoveRouteStart([point.lng, point.lat]);
            });
          }
          if (routeStart !== displayedStart) startMarker.setLngLat(routeStart);
          startMarker.setDraggable(routeStartDraggable);
          startMarker.getElement().style.cursor = routeStartDraggable ? "grab" : "";
        } else {
          startMarker?.remove();
          startMarker = null;
        }
        displayedStart = routeStart;
        const selection = destinationFocus ?? frame?.selection;
        if (catalog !== latest.current.buildings || dining !== latest.current.diningGroups || labelsVisible !== latest.current.showBuildingNames) {
          labelsVisible = latest.current.showBuildingNames;
          catalog = latest.current.buildings;
          dining = latest.current.diningGroups;
          for (const marker of buildingMarkers) marker.remove();
          for (const marker of diningMarkers) marker.remove();
          const labelButton = (text: string, label: string, color: string) => {
            const button = document.createElement("button");
            button.type = "button";
            button.textContent = text;
            button.title = label;
            button.setAttribute("aria-label", label);
            button.style.cssText = `background:#fff;color:${color};border:1px solid ${color};border-radius:8px;padding:4px 7px;white-space:nowrap;font:600 11px system-ui;cursor:pointer`;
            return button;
          };
          buildingMarkers = (catalog ?? []).map((building) => {
            const button = labelButton(labelsVisible === false ? "▦" : building.name, building.name, catalogLabelColor(building));
            const marker = new Marker({element: button}).setLngLat([building.longitude, building.latitude]).addTo(instance);
            button.onfocus = button.onmouseenter = () => { marker.getElement().style.zIndex = "10"; };
            button.onblur = button.onmouseleave = () => { marker.getElement().style.zIndex = ""; };
            button.onclick = (event) => {
              event.stopPropagation();
              latest.current.onSelectBuilding?.(building);
            };
            return marker;
          });
          const diningColor = diningLabelColor();
          diningMarkers = (dining ?? []).map((group) => {
            const stack = document.createElement("div");
            stack.style.cssText = "display:flex;flex-direction:column;align-items:center;gap:4px;margin-top:18px";
            const marker = new Marker({ element: stack, anchor: "top" })
              .setLngLat([group.building.longitude, group.building.latitude]).addTo(instance);
            const names = labelsVisible === false ? ["▦"] : group.names;
            for (const name of names) {
              const button = labelButton(name, name === "▦" ? group.building.name : name, diningColor);
              button.onfocus = button.onmouseenter = () => { marker.getElement().style.zIndex = "10"; };
              button.onblur = button.onmouseleave = () => { marker.getElement().style.zIndex = ""; };
              button.onclick = (event) => {
                event.stopPropagation();
                latest.current.onSelectBuilding?.(group.building);
              };
              stack.append(button);
            }
            return marker;
          });
        }
        (instance.getSource("campus-entrances") as GeoJSONSource).setData(selection?.entrances ?? EMPTY_POINTS);
        if (arrivalEntranceId !== highlightedId) {
          instance.setFilter(ARRIVAL_HIGHLIGHT_LAYER, ["==", ["get", "entrance_id"], arrivalEntranceId]);
          highlightedId = arrivalEntranceId;
        }
        (instance.getSource("campus-approaches") as GeoJSONSource).setData((!showWalkingNetwork || walkingPaths) ? EMPTY_LINES : (frame?.overlays.approaches ?? EMPTY_LINES));
        (instance.getSource("campus-illustrations") as GeoJSONSource).setData(frame?.overlays.illustrations ?? EMPTY_LINES);
        (instance.getSource("campus-surface") as GeoJSONSource).setData(showWalkingNetwork ? (walkingPaths ?? frame?.overlays.surface_ways ?? EMPTY_LINES) : EMPTY_LINES);
        if (route !== overlayRoute) {
          (instance.getSource("campus-route") as GeoJSONSource).setData(routeOverlay(route));
          overlayRoute = route;
        }
        const labels = latest.current.routeLabels ?? EMPTY_ROUTE_LABELS;
        if (!instance.getLayer(ROUTE_DESTINATION_LAYER)) {
          instance.addLayer({
            id: ROUTE_DESTINATION_LAYER, source: ROUTE_LABEL_SOURCE, type: "symbol",
            filter: routeDestinationFilter, layout: routeDestinationLayout, paint: routeNamePaint,
          });
        }
        if (labels !== overlayLabels) {
          (instance.getSource(ROUTE_LABEL_SOURCE) as GeoJSONSource).setData(labels);
          overlayLabels = labels;
        }
        const box = instance.getContainer().getBoundingClientRect();
        const fittedWalk = route && box.width > 0 && box.height > 0
          ? fitRouteCamera(route.geometry.coordinates, { width: box.width, height: box.height })
          : null;
        const nextZoom = routeNameMinZoom(route ? (fittedWalk?.zoom ?? null) : undefined);
        if (nextZoom !== labelZoom) {
          instance.setLayerZoomRange(ROUTE_NAME_LAYER, nextZoom, 24);
          instance.setLayerZoomRange(ROUTE_DESTINATION_LAYER, nextZoom, 24);
          instance.setLayerZoomRange(ROUTE_LABEL_BLOCK_LAYER, nextZoom, 24);
          labelZoom = nextZoom;
        }
        if (places !== overlayPlaces) {
          (instance.getSource(PLACE_SOURCE) as GeoJSONSource).setData(pinsToGeoJSON(places ?? []));
          overlayPlaces = places;
        }
        if ((selectedPlaceId ?? null) !== highlightedPlace) {
          instance.setFilter(PLACE_SELECTED_LAYER, ["==", ["get", "pin_id"], selectedPlaceId ?? ""]);
          highlightedPlace = selectedPlaceId ?? null;
        }
        if (userLocation !== overlayUser) {
          (instance.getSource(USER_LOCATION_SOURCE) as GeoJSONSource).setData(userLocationOverlay(userLocation));
          overlayUser = userLocation;
        }
        // Recenter once per locate tap, as soon as a fix is available.
        if (userLocation && recenterRequest !== handledRecenter) {
          handledRecenter = recenterRequest;
          appliedKey = "";
          latest.current.onInvalidated(); // The camera no longer shows the terminal's building frame.
          instance.easeTo({ center: userLocation.coordinate, zoom: LOCATE_ZOOM, bearing: 0, pitch: 0, duration: 500 });
        }
        if (!active) { fittedKey = ""; appliedKey = ""; fittedRoute = null; return; }
        const { width, height } = instance.getContainer().getBoundingClientRect();
        if (route) {
          fittedKey = "";
          appliedKey = "";
          if (fittedRoute !== route) {
            const target = fitRouteCamera(
              [...route.geometry.coordinates, ...routeLabelCoordinates(latest.current.routeLabels)],
              { width, height },
            );
            if (target) {
              latest.current.onInvalidated();
              instance.resize();
              instance.jumpTo({ ...target, pitch: 0, bearing: 0 });
              fittedRoute = route;
            }
          }
          return;
        }
        fittedRoute = null;
        if (!selection || (!destinationFocus && !frame)) return;
        const sourceKey = destinationFocus ? "destination" : `${frame?.epoch}:${frame?.revision}`;
        const key = `${sourceKey}:${width}:${height}`;
        if (width > 0 && height > 0 && (fittedKey !== key || fittedSelection !== selection)) {
          instance.resize();
          const doors = selection.entrances.features.map(({ geometry }) => geometry.coordinates as [number, number]);
          const targetCamera = fitBuildingCamera(selection.building.center, doors, { width, height },
            destinationFocus ? ARRIVAL_CAMERA_PADDING : CAMERA_PADDING,
            destinationFocus ? ARRIVAL_MAX_ZOOM : undefined);
          if (!targetCamera) return;
          fitFrame = frameCount;
          instance.jumpTo({ ...targetCamera, bearing: 0, pitch: 0,
            padding: { top: 0, right: 0, bottom: 0, left: 0 } });
          fittedKey = key;
          fittedSelection = selection;
          appliedKey = "";
        }
      };
      apply.current = update;
      instance.on("load", () => {
        void (async () => {
          for (const [id, url] of Object.entries(iconUrls)) {
            const loaded = await instance.loadImage(url);
            if (disposed) return;
            instance.addImage(id, loaded.data);
          }
          if (disposed) return;
          for (const id of ["campus-surface", "campus-approaches", "campus-illustrations", PLACE_SOURCE, "campus-entrances", "campus-route", USER_LOCATION_SOURCE]) {
            instance.addSource(id, { type: "geojson", data: EMPTY_LINES });
          }
          instance.addSource(ROUTE_LABEL_SOURCE, { type: "geojson", data: EMPTY_ROUTE_LABELS });
          instance.addLayer({ id: "campus-surface-lines", source: "campus-surface", type: "line",
            paint: { "line-color": "#ad398f", "line-width": 2, "line-opacity": 0.55 } });
          instance.addLayer({ id: "campus-approach-lines", source: "campus-approaches", type: "line",
            paint: { "line-color": "#ad398f", "line-width": 3 } });
          instance.addLayer({ id: "campus-illustration-lines", source: "campus-illustrations", type: "line",
            paint: { "line-color": "#0877bb", "line-width": 3, "line-dasharray": [2, 2] } });
          instance.addLayer({ id: PLACE_SELECTED_LAYER, source: PLACE_SOURCE, type: "circle",
            filter: ["==", ["get", "pin_id"], ""],
            paint: { "circle-radius": 12, "circle-color": "#ffffff", "circle-stroke-color": "#292D38", "circle-stroke-width": 2 } });
          instance.addLayer({ id: PLACE_LAYER, source: PLACE_SOURCE, type: "circle",
            paint: { "circle-radius": 7, "circle-color": ["get", "color"],
              "circle-stroke-color": "#ffffff", "circle-stroke-width": 2 } });
          instance.addLayer({ id: ARRIVAL_HIGHLIGHT_LAYER, source: "campus-entrances", type: "circle",
            filter: ["==", ["get", "entrance_id"], ""], paint: ARRIVAL_HIGHLIGHT_PAINT });
          instance.addLayer({ id: UNKNOWN_ENTRANCE_LAYER, source: "campus-entrances", type: "circle",
            filter: ["!", ["in", ["get", "approach_type"], ["literal", ["steps", "ramp"]]]],
            paint: { "circle-radius": 8, "circle-color": ["match", ["get", "approach_type"], "tunnel", TUNNEL_COLOR, "#6D7484"],
              "circle-stroke-color": "#ffffff", "circle-stroke-width": 2 } });
          instance.addLayer({ id: ENTRANCE_LAYER, source: "campus-entrances", type: "symbol",
            filter: ["in", ["get", "approach_type"], ["literal", ["steps", "ramp"]]], layout: {
            "icon-image": ["match", ["get", "approach_type"], "ramp", "entrance-ramp", "entrance-steps"],
            "icon-size": ICON_SIZE, "icon-allow-overlap": true, "icon-ignore-placement": true,
          } });
          instance.addLayer({ id: "campus-route-outline", source: "campus-route", type: "line",
            layout: { "line-cap": "round", "line-join": "round" },
            filter: ["!", indoorConnectorFilter()], paint: { "line-color": "#ffffff", "line-width": 9 } });
          instance.addLayer({ id: "campus-route-line", source: "campus-route", type: "line",
            layout: { "line-cap": "round", "line-join": "round" },
            filter: ["!", indoorConnectorFilter()], paint: { "line-color": routeLineColor(), "line-width": 5 } });
          instance.addLayer({ id: "campus-route-connector", source: "campus-route", type: "line",
            filter: indoorConnectorFilter(),
            paint: { "line-color": INDOOR_CONNECTOR_COLOR, "line-width": 5, "line-dasharray": [2, 2] } });
          instance.addLayer({ id: "campus-route-ends", source: "campus-route", type: "circle",
            filter: ["==", ["geometry-type"], "Point"],
            paint: { "circle-radius": 7, "circle-stroke-width": 2, "circle-stroke-color": "#ffffff",
              "circle-color": ["match", ["get", "endpoint"], "portal", TUNNEL_COLOR, ROUTE_FINISH_COLOR] } });
          instance.addLayer({
            id: ROUTE_LABEL_BLOCK_LAYER, source: ROUTE_LABEL_SOURCE, type: "symbol",
            filter: routeBlockFilter, layout: routeBlockLayout, paint: routeBlockPaint,
          });
          instance.addLayer({
            id: ROUTE_NAME_LAYER, source: ROUTE_LABEL_SOURCE, type: "symbol",
            filter: routeNameFilter, layout: routeNameLayout, paint: routeNamePaint,
          });
          instance.addLayer({
            id: ROUTE_DESTINATION_LAYER, source: ROUTE_LABEL_SOURCE, type: "symbol",
            filter: routeDestinationFilter, layout: routeDestinationLayout, paint: routeNamePaint,
          });
          instance.addLayer({ id: USER_ACCURACY_LAYER, source: USER_LOCATION_SOURCE, type: "circle",
            filter: ["has", "ring_z0"], paint: {
              "circle-radius": ["interpolate", ["exponential", 2], ["zoom"],
                0, ["get", "ring_z0"], 22, ["*", ["get", "ring_z0"], RING_SCALE_AT_ZOOM_22]],
              "circle-color": USER_LOCATION_COLOR, "circle-opacity": 0.15, "circle-pitch-alignment": "map",
              "circle-stroke-color": USER_LOCATION_COLOR, "circle-stroke-opacity": 0.35, "circle-stroke-width": 1 } });
          instance.addLayer({ id: USER_DOT_LAYER, source: USER_LOCATION_SOURCE, type: "circle",
            paint: { "circle-radius": 7, "circle-color": USER_LOCATION_COLOR,
              "circle-stroke-color": "#ffffff", "circle-stroke-width": 2.5 } });
          const entranceLayers = [ENTRANCE_LAYER, UNKNOWN_ENTRANCE_LAYER];
          const tappableLayers = [...entranceLayers, PLACE_LAYER];
          instance.on("mouseenter", tappableLayers, () => { instance.getCanvas().style.cursor = "pointer"; });
          instance.on("mouseleave", tappableLayers, () => { instance.getCanvas().style.cursor = ""; });
          instance.on("click", (event) => {
            const { destinationFocus, frame, onSelect } = latest.current;
            const { x, y } = event.point;
            const layers = { layers: entranceLayers };
            const hits = destinationFocus
              ? instance.queryRenderedFeatures([[x - 12, y - 12], [x + 12, y + 12]], layers)
              : instance.queryRenderedFeatures(event.point, layers);
            const entrance = closestEntrance(destinationFocus ?? frame?.selection, hits, [event.lngLat.lng, event.lngLat.lat]);
            if (entrance) { onSelect(entrance); return; }
            const [place] = instance.queryRenderedFeatures([[x - 6, y - 6], [x + 6, y + 6]], { layers: [PLACE_LAYER] });
            const pin = latest.current.places?.find((candidate) => candidate.id === place?.properties.pin_id);
            if (pin) latest.current.onSelectPlace?.(pin);
          });
          ready = true;
          latest.current.onError(null);
          update();
        })().catch(() => latest.current.onError("Entrance icons could not load."));
      });
      observer = new ResizeObserver(() => { fittedKey = ""; fittedRoute = null; update(); });
      observer.observe(container.current);
      timer = setInterval(() => {
        const { frame, route, destinationFocus, active, onApplied } = latest.current;
        if (route || destinationFocus || !ready || !active || !frame?.selection?.building.center || disposed || frameCount <= fitFrame) return;
        const { width, height } = instance.getContainer().getBoundingClientRect();
        const key = `${frame.epoch}:${frame.revision}:${width}:${height}`;
        if (key === appliedKey || key !== fittedKey || instance.isMoving()) return;
        const bounds = instance.getBounds().toArray().flat() as [number, number, number, number];
        const center = instance.getCenter();
        const centerPixel = instance.project(frame.selection.building.center);
        const ids = [...new Set(instance.queryRenderedFeatures({ layers: [ENTRANCE_LAYER, UNKNOWN_ENTRANCE_LAYER] }).map((feature) => String(feature.properties.entrance_id ?? feature.id)))];
        const points = frame.selection.entrances.features.map((feature) => instance.project(feature.geometry.coordinates as [number, number]));
        if (sameEntranceIds(ids, frame) && containsBounds(bounds, frame.selection.bounds) &&
          areMarkersInFrame(points.map(({ x, y }) => [x, y]), { width, height }) &&
          isBuildingCentered([centerPixel.x, centerPixel.y], { width, height })) {
          appliedKey = key;
          latest.current.onError(null);
          onApplied({ epoch: frame.epoch, revision: frame.revision, entrance_ids: ids, bounds,
            center: [center.lng, center.lat], center_pixel: [centerPixel.x, centerPixel.y],
            viewport: { width, height }, renderer: "web" });
        }
      }, 250);
    })().catch(() => latest.current.onError("MapLibre could not start in this browser."));
    return () => { disposed = true; clearInterval(timer); observer?.disconnect(); apply.current = null; map.current?.remove(); map.current = null; };
  }, []);
  return <div ref={container} data-testid="campus-map" aria-label="Interactive campus entrance map" style={{ width: "100%", height: "100%" }} />;
}

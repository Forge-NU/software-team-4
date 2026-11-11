import { Map as LibreMap, setWorkerUrl, type GeoJSONSource, type StyleSpecification } from "maplibre-gl";
import { Asset } from "expo-asset";
import { useEffect, useRef } from "react";
import "maplibre-gl/dist/maplibre-gl.css";
import { fitBuildingCamera, isBuildingCentered } from "@/map/building-camera";
import { fitRouteCamera, routeOverlay, ROUTE_COLOR, ROUTE_FINISH_COLOR, ROUTE_START_COLOR, type WalkingRoute } from "@/map/walking-route";
import {
  LOCATE_ZOOM, RING_SCALE_AT_ZOOM_22, USER_ACCURACY_LAYER, USER_DOT_LAYER, USER_LOCATION_COLOR,
  USER_LOCATION_SOURCE, userLocationOverlay, type UserPosition,
} from "@/map/user-location";

import {
  ARRIVAL_HIGHLIGHT_LAYER, ARRIVAL_HIGHLIGHT_PAINT, CAMERA_PADDING, CAMPUS_CENTER, CAMPUS_STYLE, closestEntrance, containsBounds,
  EMPTY_LINES, EMPTY_POINTS, ENTRANCE_LAYER, UNKNOWN_ENTRANCE_LAYER, ICON_SIZE, areMarkersInFrame, sameEntranceIds,
  type CampusMapProps, type MapSelection,
} from "@/map/types";

const iconUrls = {
  "entrance-steps": Asset.fromModule(require("../../assets/images/entrances/stair_enterance.png")).uri,
  "entrance-ramp": Asset.fromModule(require("../../assets/images/entrances/ramp_enterance.png")).uri,
};

const baseStyle = CAMPUS_STYLE as StyleSpecification;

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
      let handledRecenter = 0;
      let heldLocateKey = "";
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
        const { frame, route, destinationFocus, arrivalEntranceId, userLocation, recenterRequest, active } = latest.current;
        const selection = destinationFocus ?? frame?.selection;
        (instance.getSource("campus-entrances") as GeoJSONSource).setData(selection?.entrances ?? EMPTY_POINTS);
        if (arrivalEntranceId !== highlightedId) {
          instance.setFilter(ARRIVAL_HIGHLIGHT_LAYER, ["==", ["get", "entrance_id"], arrivalEntranceId]);
          highlightedId = arrivalEntranceId;
        }
        (instance.getSource("campus-approaches") as GeoJSONSource).setData(frame?.overlays.approaches ?? EMPTY_LINES);
        (instance.getSource("campus-illustrations") as GeoJSONSource).setData(frame?.overlays.illustrations ?? EMPTY_LINES);
        (instance.getSource("campus-places") as GeoJSONSource).setData(latest.current.places ?? EMPTY_POINTS);
        (instance.getSource("campus-surface") as GeoJSONSource).setData(frame?.overlays.surface_ways ?? EMPTY_LINES);
        if (route !== overlayRoute) {
          (instance.getSource("campus-route") as GeoJSONSource).setData(routeOverlay(route));
          overlayRoute = route;
        }
        if (userLocation !== overlayUser) {
          (instance.getSource(USER_LOCATION_SOURCE) as GeoJSONSource).setData(userLocationOverlay(userLocation));
          overlayUser = userLocation;
        }
        // Recenter once per locate tap, as soon as a fix is available.
        const frameKey = `${frame?.epoch ?? ""}:${frame?.revision ?? ""}`;
        if (userLocation && recenterRequest !== handledRecenter) {
          handledRecenter = recenterRequest;
          heldLocateKey = `${recenterRequest}:${frameKey}`;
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
            const target = fitRouteCamera(route.geometry.coordinates, { width, height });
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
        if (heldLocateKey === `${recenterRequest}:${frameKey}`) return;
        if (!selection || (!destinationFocus && !frame)) return;
        const sourceKey = destinationFocus ? "destination" : `${frame?.epoch}:${frame?.revision}`;
        const key = `${sourceKey}:${width}:${height}`;
        if (width > 0 && height > 0 && (fittedKey !== key || fittedSelection !== selection)) {
          instance.resize();
          const targetCamera = fitBuildingCamera(selection.building.center,
            selection.entrances.features.map((feature) => feature.geometry.coordinates as [number, number]),
            { width, height }, CAMERA_PADDING);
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
          for (const id of ["campus-places", "campus-surface", "campus-approaches", "campus-illustrations", "campus-entrances", "campus-route", USER_LOCATION_SOURCE]) {
            instance.addSource(id, { type: "geojson", data: EMPTY_LINES });
          }
          instance.addLayer({ id: "campus-place-dots", source: "campus-places", type: "circle", paint: {
            "circle-radius": 10,
            "circle-color": ["match", ["get", "kind"], "place", "#0067cf", "#C8102E"],
            "circle-stroke-color": "#ffffff", "circle-stroke-width": 2,
          } });
          instance.addLayer({ id: "campus-place-labels", source: "campus-places", type: "symbol", layout: {
            "text-field": ["get", "name"], "text-font": ["Noto Sans Regular"], "text-size": 12,
            "text-offset": [0, -1.15], "text-anchor": "bottom", "text-allow-overlap": true,
          }, paint: { "text-color": "#292D38", "text-halo-color": "#ffffff", "text-halo-width": 1.5 } });
          instance.addLayer({ id: "campus-surface-lines", source: "campus-surface", type: "line",
            filter: ["==", ["geometry-type"], "LineString"],
            paint: { "line-color": "#ad398f", "line-width": 2, "line-opacity": 0.55 } });
          instance.addLayer({ id: "campus-approach-lines", source: "campus-approaches", type: "line",
            filter: ["==", ["geometry-type"], "LineString"],
            paint: { "line-color": "#ad398f", "line-width": 3 } });
          instance.addLayer({ id: "campus-illustration-lines", source: "campus-illustrations", type: "line",
            filter: ["==", ["geometry-type"], "LineString"],
            paint: { "line-color": "#0877bb", "line-width": 3, "line-dasharray": [2, 2] } });
          instance.addLayer({ id: ARRIVAL_HIGHLIGHT_LAYER, source: "campus-entrances", type: "circle",
            filter: ["==", ["get", "entrance_id"], ""], paint: ARRIVAL_HIGHLIGHT_PAINT });
          instance.addLayer({ id: UNKNOWN_ENTRANCE_LAYER, source: "campus-entrances", type: "circle",
            filter: ["!", ["in", ["get", "approach_type"], ["literal", ["steps", "ramp"]]]],
            paint: { "circle-radius": 8, "circle-color": "#6D7484", "circle-stroke-color": "#ffffff", "circle-stroke-width": 2 } });
          instance.addLayer({ id: ENTRANCE_LAYER, source: "campus-entrances", type: "symbol",
            filter: ["in", ["get", "approach_type"], ["literal", ["steps", "ramp"]]], layout: {
            "icon-image": ["match", ["get", "approach_type"], "ramp", "entrance-ramp", "entrance-steps"],
            "icon-size": ICON_SIZE, "icon-allow-overlap": true, "icon-ignore-placement": true,
          } });
          instance.addLayer({ id: "campus-route-outline", source: "campus-route", type: "line",
            filter: ["==", ["geometry-type"], "LineString"],
            layout: { "line-cap": "round", "line-join": "round" },
            paint: { "line-color": "#ffffff", "line-width": 9 } });
          instance.addLayer({ id: "campus-route-line", source: "campus-route", type: "line",
            filter: ["==", ["geometry-type"], "LineString"],
            layout: { "line-cap": "round", "line-join": "round" },
            paint: { "line-color": ROUTE_COLOR, "line-width": 5 } });
          instance.addLayer({ id: "campus-route-ends", source: "campus-route", type: "circle",
            filter: ["==", ["geometry-type"], "Point"],
            paint: { "circle-radius": 7, "circle-stroke-width": 2, "circle-stroke-color": "#ffffff",
              "circle-color": ["match", ["get", "endpoint"], "start", ROUTE_START_COLOR, ROUTE_FINISH_COLOR] } });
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
          const placeLayers = ["campus-place-dots", "campus-place-labels"];
          instance.on("mouseenter", [...entranceLayers, ...placeLayers], () => { instance.getCanvas().style.cursor = "pointer"; });
          instance.on("mouseleave", [...entranceLayers, ...placeLayers], () => { instance.getCanvas().style.cursor = ""; });
          instance.on("click", (event) => {
            const placeHit = instance.queryRenderedFeatures(event.point, { layers: placeLayers })[0];
            const placeId = placeHit?.id ?? placeHit?.properties?.id;
            if (placeId && latest.current.onSelectPlace) {
              latest.current.onSelectPlace(String(placeId));
              return;
            }
            const { destinationFocus, frame, onSelect } = latest.current;
            const { x, y } = event.point;
            const layers = { layers: entranceLayers };
            const hits = destinationFocus
              ? instance.queryRenderedFeatures([[x - 12, y - 12], [x + 12, y + 12]], layers)
              : instance.queryRenderedFeatures(event.point, layers);
            const entrance = closestEntrance(destinationFocus ?? frame?.selection, hits, [event.lngLat.lng, event.lngLat.lat]);
            if (entrance) onSelect(entrance);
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

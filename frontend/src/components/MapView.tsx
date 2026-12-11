// Reconciles the native Map/Camera component introduced in Shashank's PR #12.
import { Camera, GeoJSONSource, Images, Layer, Map, ViewAnnotation, type CameraRef, type MapProps, type MapRef } from "@maplibre/maplibre-react-native";
import { useEffect, useMemo, useRef, useState } from "react";
import { Image, Pressable, StyleSheet, Text, View } from "react-native";
import { fitBuildingCamera, isBuildingCentered } from "@/map/building-camera";
import { fitRouteCamera, routeOverlay, routeLineColor, indoorConnectorFilter, INDOOR_CONNECTOR_COLOR,
  ROUTE_FINISH_COLOR, ROUTE_START_ICON, ROUTE_START_PIN_SIZE, TUNNEL_COLOR } from "@/map/walking-route";
import {
  LOCATE_ZOOM, RING_SCALE_AT_ZOOM_22, USER_ACCURACY_LAYER, USER_DOT_LAYER, USER_LOCATION_COLOR,
  USER_LOCATION_SOURCE, userLocationOverlay,
} from "@/map/user-location";
import { pinsToGeoJSON, PLACE_LAYER, PLACE_SELECTED_LAYER, PLACE_SOURCE } from "@/map/place-pins";
import { catalogLabelColor, diningLabelColor } from "@/map/map-filters";
import {
  EMPTY_ROUTE_LABELS, ROUTE_DESTINATION_LAYER, ROUTE_LABEL_BLOCK_LAYER, ROUTE_LABEL_SOURCE, ROUTE_NAME_LAYER,
  routeBlockFilter, routeBlockLayout, routeBlockPaint, routeDestinationFilter, routeDestinationLayout,
  routeLabelCoordinates, routeNameFilter, routeNameLayout, routeNameMinZoom, routeNamePaint,
} from "@/map/route-labels";

import {
  ARRIVAL_CAMERA_PADDING, ARRIVAL_MAX_ZOOM, ARRIVAL_HIGHLIGHT_LAYER, ARRIVAL_HIGHLIGHT_PAINT, CAMERA_PADDING, CAMPUS_CENTER, CAMPUS_STYLE, closestEntrance, containsBounds,
  EMPTY_LINES, EMPTY_POINTS, ENTRANCE_LAYER, UNKNOWN_ENTRANCE_LAYER, ICON_SIZE, GRAY_CAMPUS_STYLE, areMarkersInFrame, sameEntranceIds,
  type CampusMapProps,
} from "@/map/types";

const images = {
  "entrance-steps": require("../../assets/images/entrances/stair_enterance.png"),
  "entrance-ramp": require("../../assets/images/entrances/ramp_enterance.png"),
};

const baseStyle = CAMPUS_STYLE as Exclude<MapProps["mapStyle"], string>;
const grayStyle = GRAY_CAMPUS_STYLE as Exclude<MapProps["mapStyle"], string>;

export function MapView({
  frame, route, destinationFocus, arrivalEntranceId, userLocation, recenterRequest, active,
  routeStart, walkingPaths, showWalkingNetwork = true, routeStartDraggable, indoorRouting, places, selectedPlaceId, onSelectPlace,
  buildings, diningGroups, routeLabels, showBuildingNames, onSelectBuilding, onMoveRouteStart, onApplied, onInvalidated, onSelect, onError,
}: CampusMapProps) {
  const map = useRef<MapRef>(null);
  const camera = useRef<CameraRef>(null);
  const renderedFrames = useRef(0);
  const handledRecenter = useRef(0);
  const [loaded, setLoaded] = useState(false);
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  // Rebuilt only when the pins change, not on every location fix or session frame.
  const placesGeoJSON = useMemo(() => pinsToGeoJSON(places ?? []), [places]);
  const selection = destinationFocus ?? frame?.selection;
  const labelMinZoom = useMemo(() => {
    if (!route || viewport.width <= 0 || viewport.height <= 0) return routeNameMinZoom(route ? null : undefined);
    return routeNameMinZoom(fitRouteCamera(route.geometry.coordinates, viewport)?.zoom ?? null);
  }, [route, viewport]);

  // Recenter once per locate tap, as soon as both the map and a fix are ready.
  useEffect(() => {
    if (!loaded || !userLocation || recenterRequest === handledRecenter.current) return;
    handledRecenter.current = recenterRequest;
    onInvalidated(); // The camera no longer shows the terminal's building frame.
    camera.current?.easeTo({ center: userLocation.coordinate, zoom: LOCATE_ZOOM, bearing: 0, pitch: 0, duration: 500 });
  }, [loaded, onInvalidated, recenterRequest, userLocation]);

  useEffect(() => {
    if (!loaded || !active || !viewport.width || !viewport.height) return;
    if (route) {
      const target = fitRouteCamera([...route.geometry.coordinates, ...routeLabelCoordinates(routeLabels)], viewport);
      if (target) {
        onInvalidated();
        void camera.current?.setStop({ ...target, duration: 0, pitch: 0, bearing: 0 })
          .catch(() => onError("Could not adjust the map camera."));
      }
      return;
    }
    if (!selection) return;
    const targetCamera = fitBuildingCamera(selection.building.center,
      selection.entrances.features.map((feature) => feature.geometry.coordinates as [number, number]),
      viewport, destinationFocus ? ARRIVAL_CAMERA_PADDING : CAMERA_PADDING,
      destinationFocus ? ARRIVAL_MAX_ZOOM : undefined);
    if (!targetCamera) return;
    let disposed = false;
    let checking = false;
    let applied = false;
    let cameraApplied = false;
    const initialFrame = renderedFrames.current;
    void camera.current?.setStop({
      ...targetCamera, duration: 0, bearing: 0, pitch: 0,
      padding: { top: 0, right: 0, bottom: 0, left: 0 },
    }).then(() => { cameraApplied = true; }).catch(() => { onInvalidated(); onError("Could not adjust the map camera."); });
    if (destinationFocus || !frame) return;
    const verify = async () => {
      if (disposed || checking || applied || !cameraApplied || renderedFrames.current <= initialFrame || !map.current) return;
      checking = true;
      try {
        const [bounds, center, centerPixel, rendered] = await Promise.all([
          map.current.getBounds(), map.current.getCenter(), map.current.project(selection.building.center),
          map.current.queryRenderedFeatures({ layers: [ENTRANCE_LAYER, UNKNOWN_ENTRANCE_LAYER] }),
        ]);
        const ids = [...new Set(rendered.map((feature) => String(feature.properties?.entrance_id ?? feature.id)))];
        const positions = await Promise.all(selection.entrances.features.map((feature) =>
          map.current!.project(feature.geometry.coordinates as [number, number])));
        if (!disposed && containsBounds(bounds, selection.bounds) && sameEntranceIds(ids, frame) &&
          areMarkersInFrame(positions, viewport) && isBuildingCentered(centerPixel, viewport)) {
          applied = true;
          onError(null);
          onApplied({ epoch: frame.epoch, revision: frame.revision, entrance_ids: ids, bounds,
            center, center_pixel: centerPixel, viewport, renderer: "native" });
        }
      } catch { /* A frame or style image may still be loading; retry after rendering. */ }
      finally { checking = false; }
    };
    const timer = setInterval(() => void verify(), 250);
    return () => { disposed = true; clearInterval(timer); };
  }, [active, destinationFocus, frame, loaded, onApplied, onInvalidated, onError, route, selection, viewport]);

  return (
    <View style={styles.container} onLayout={(event) => {
      const { width, height } = event.nativeEvent.layout;
      setViewport((old) => old.width === width && old.height === height ? old : { width, height });
    }}>
      <Map
        ref={map} mapStyle={indoorRouting ? grayStyle : baseStyle} style={styles.map} testID="campus-map"
        attribution={false} logo={false}
        compass compassPosition={{ top: 6, right: 6 }} androidView="texture"
        onWillStartLoadingMap={() => { setLoaded(false); onInvalidated(); }}
        onDidFinishLoadingMap={() => { setLoaded(true); onError(null); }}
        onDidFailLoadingMap={() => { setLoaded(false); onInvalidated(); onError("Basemap could not load. Check the network connection."); }}
        onDidFinishRenderingFrameFully={() => { renderedFrames.current += 1; }}
      >
        <Camera ref={camera} initialViewState={{ center: CAMPUS_CENTER, zoom: 16 }} maxZoom={21} />
        <Images images={images} />
        <GeoJSONSource id="campus-surface" data={showWalkingNetwork ? (walkingPaths ?? frame?.overlays.surface_ways ?? EMPTY_LINES) : EMPTY_LINES}>
          <Layer id="campus-surface-lines" type="line" paint={{ "line-color": indoorRouting ? "#777777" : "#ad398f", "line-width": 2, "line-opacity": 0.55 }} />
        </GeoJSONSource>
        <GeoJSONSource id="campus-approaches" data={(!showWalkingNetwork || walkingPaths) ? EMPTY_LINES : (frame?.overlays.approaches ?? EMPTY_LINES)}>
          <Layer id="campus-approach-lines" type="line" paint={{ "line-color": indoorRouting ? "#777777" : "#ad398f", "line-width": 3 }} />
        </GeoJSONSource>
        <GeoJSONSource id="campus-illustrations" data={frame?.overlays.illustrations ?? EMPTY_LINES}>
          <Layer id="campus-illustration-lines" type="line" paint={{ "line-color": indoorRouting ? "#777777" : "#0877bb", "line-width": 3, "line-dasharray": [2, 2] }} />
        </GeoJSONSource>
        <GeoJSONSource id={PLACE_SOURCE} data={placesGeoJSON}
          onPress={(event) => {
            event.stopPropagation();
            const id = event.nativeEvent.features[0]?.properties?.pin_id;
            const pin = places?.find((place) => place.id === id);
            if (pin) onSelectPlace?.(pin);
          }}>
          <Layer id={PLACE_SELECTED_LAYER} type="circle" filter={["==", ["get", "pin_id"], selectedPlaceId ?? ""]}
            paint={{ "circle-radius": 12, "circle-color": "#ffffff", "circle-stroke-color": "#292D38", "circle-stroke-width": 2 }} />
          <Layer id={PLACE_LAYER} type="circle" paint={{ "circle-radius": 7, "circle-color": ["get", "color"],
            "circle-stroke-color": "#ffffff", "circle-stroke-width": 2 }} />
        </GeoJSONSource>
        <GeoJSONSource id="campus-entrances" data={selection?.entrances ?? EMPTY_POINTS}
          onPress={(event) => {
            event.stopPropagation();
            const { features, lngLat } = event.nativeEvent;
            const entrance = closestEntrance(selection, features, lngLat);
            if (entrance) onSelect(entrance);
          }}>
          <Layer id={ARRIVAL_HIGHLIGHT_LAYER} type="circle"
            filter={["==", ["get", "entrance_id"], arrivalEntranceId]}
            paint={ARRIVAL_HIGHLIGHT_PAINT} />
          <Layer id={UNKNOWN_ENTRANCE_LAYER} type="circle"
            filter={["!", ["in", ["get", "approach_type"], ["literal", ["steps", "ramp"]]]]}
            paint={{ "circle-radius": 8, "circle-color": ["match", ["get", "approach_type"], "tunnel", TUNNEL_COLOR, "#6D7484"],
              "circle-stroke-color": "#ffffff", "circle-stroke-width": 2 }} />
          <Layer id={ENTRANCE_LAYER} type="symbol"
            filter={["in", ["get", "approach_type"], ["literal", ["steps", "ramp"]]]} layout={{
            "icon-image": ["match", ["get", "approach_type"], "ramp", "entrance-ramp", "entrance-steps"],
            "icon-size": ICON_SIZE, "icon-allow-overlap": true, "icon-ignore-placement": true,
          }} />
        </GeoJSONSource>
        <GeoJSONSource id="campus-route" data={routeOverlay(route)}>
          <Layer id="campus-route-outline" type="line" layout={{ "line-cap": "round", "line-join": "round" }}
            filter={["!", indoorConnectorFilter()]} paint={{ "line-color": "#ffffff", "line-width": 9 }} />
          <Layer id="campus-route-line" type="line" layout={{ "line-cap": "round", "line-join": "round" }}
            filter={["!", indoorConnectorFilter()]} paint={{ "line-color": routeLineColor(), "line-width": 5 }} />
          <Layer id="campus-route-connector" type="line" filter={indoorConnectorFilter()}
            paint={{ "line-color": INDOOR_CONNECTOR_COLOR, "line-width": 5, "line-dasharray": [2, 2] }} />
          <Layer id="campus-route-ends" type="circle" filter={["==", ["geometry-type"], "Point"]} paint={{ "circle-radius": 7, "circle-stroke-width": 2,
            "circle-stroke-color": "#ffffff",
            "circle-color": ["match", ["get", "endpoint"], "portal", TUNNEL_COLOR, ROUTE_FINISH_COLOR] }} />
        </GeoJSONSource>
        <GeoJSONSource id={ROUTE_LABEL_SOURCE} data={routeLabels ?? EMPTY_ROUTE_LABELS}>
          <Layer id={ROUTE_LABEL_BLOCK_LAYER} type="symbol" minzoom={labelMinZoom}
            filter={routeBlockFilter} layout={routeBlockLayout} paint={routeBlockPaint} />
          <Layer id={ROUTE_NAME_LAYER} type="symbol" minzoom={labelMinZoom}
            filter={routeNameFilter} layout={routeNameLayout} paint={routeNamePaint} />
          <Layer id={ROUTE_DESTINATION_LAYER} type="symbol" minzoom={labelMinZoom}
            filter={routeDestinationFilter} layout={routeDestinationLayout} paint={routeNamePaint} />
        </GeoJSONSource>
        {buildings?.map((building) => <ViewAnnotation key={building.building_id}
          id={building.building_id} lngLat={[building.longitude, building.latitude]}>
          <Pressable accessibilityRole="button" accessibilityLabel={building.name}
            onPress={() => onSelectBuilding?.(building)} style={{backgroundColor: "#fff", padding: 5, borderRadius: 20}}>
            <Text style={{color: catalogLabelColor(building)}}>{showBuildingNames === false ? "▦" : building.name}</Text>
          </Pressable>
        </ViewAnnotation>)}
        {diningGroups?.map((group) => <ViewAnnotation key={`${group.building.building_id}-dining`}
          id={`${group.building.building_id}-dining`} lngLat={[group.building.longitude, group.building.latitude]} anchor="top">
          <View style={{ marginTop: 18, gap: 4, alignItems: "center" }}>
            {(showBuildingNames === false ? ["▦"] : group.names).map((name, index) =>
              <Pressable key={`${name}-${index}`} accessibilityRole="button" accessibilityLabel={name === "▦" ? group.building.name : name}
                onPress={() => onSelectBuilding?.(group.building)} style={{backgroundColor: "#fff", padding: 5, borderRadius: 20}}>
                <Text style={{color: diningLabelColor()}}>{name}</Text>
              </Pressable>)}
          </View>
        </ViewAnnotation>)}
        {routeStart ? <ViewAnnotation id="walking-start-pin" lngLat={routeStart} anchor="bottom" draggable={routeStartDraggable}
          onDragEnd={(event) => onMoveRouteStart(event.nativeEvent.lngLat)}>
          <Image source={ROUTE_START_ICON} resizeMode="contain" accessible accessibilityLabel="Walking start pin"
            testID="walking-start-pin" style={ROUTE_START_PIN_SIZE} />
        </ViewAnnotation> : null}
        <GeoJSONSource id={USER_LOCATION_SOURCE} data={userLocationOverlay(userLocation)}>
          <Layer id={USER_ACCURACY_LAYER} type="circle" filter={["has", "ring_z0"]} paint={{
            "circle-radius": ["interpolate", ["exponential", 2], ["zoom"],
              0, ["get", "ring_z0"], 22, ["*", ["get", "ring_z0"], RING_SCALE_AT_ZOOM_22]],
            "circle-color": USER_LOCATION_COLOR, "circle-opacity": 0.15, "circle-pitch-alignment": "map",
            "circle-stroke-color": USER_LOCATION_COLOR, "circle-stroke-opacity": 0.35, "circle-stroke-width": 1 }} />
          <Layer id={USER_DOT_LAYER} type="circle" paint={{ "circle-radius": 7, "circle-color": USER_LOCATION_COLOR,
            "circle-stroke-color": "#ffffff", "circle-stroke-width": 2.5 }} />
        </GeoJSONSource>
      </Map>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 }, map: { flex: 1 },
});

import type { FeatureCollection, LineString, Point } from "geojson";

import { fitBuildingCamera, type MapCoordinate, type MapViewport } from "./building-camera";

export type WalkingRoute = {
  distance_m: number;
  geometry: LineString & { coordinates: [number, number][] };
};

export const ROUTE_COLOR = "#0067cf";
export const ROUTE_START_COLOR = "#00784f";
export const ROUTE_FINISH_COLOR = "#c63835";

export function routeOverlay(route: WalkingRoute | null): FeatureCollection<LineString | Point> {
  if (!route) return { type: "FeatureCollection", features: [] };
  const coordinates = route.geometry.coordinates;
  return {
    type: "FeatureCollection",
    features: [
      { type: "Feature", geometry: route.geometry, properties: {} },
      { type: "Feature", geometry: { type: "Point", coordinates: coordinates[0] }, properties: { endpoint: "start" } },
      { type: "Feature", geometry: { type: "Point", coordinates: coordinates[coordinates.length - 1] }, properties: { endpoint: "finish" } },
    ],
  };
}

export function fitRouteCamera(coordinates: readonly MapCoordinate[], viewport: MapViewport) {
  const longitudes = coordinates.map(([longitude]) => longitude);
  const latitudes = coordinates.map(([, latitude]) => latitude);
  return fitBuildingCamera([
    (Math.min(...longitudes) + Math.max(...longitudes)) / 2,
    (Math.min(...latitudes) + Math.max(...latitudes)) / 2,
  ], coordinates, viewport, 36);
}

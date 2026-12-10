import type { FeatureCollection, LineString, Point } from "geojson";

import { fitBuildingCamera, type MapCoordinate, type MapViewport } from "./building-camera";

export type RouteLine = LineString & { coordinates: [number, number][] };
type RouteSegment = { kind: "surface" | "indoor" | "tunnel"; geometry: RouteLine };

export type WalkingRoute = {
  distance_m: number;
  weighted_cost?: number;
  step_paths?: string[];
  uses_elevator?: boolean;
  geometry: RouteLine;
  segments?: RouteSegment[];
  to_entrance?: { entrance_id: string };
  from_tunnel_entrance?: { id: string; name: string };
  to_tunnel_entrance?: { id: string; name: string };
};

export function entranceLabel(name: string) {
  return name.replaceAll("_", " ").replace(/enterance/gi, "Entrance");
}

export const ROUTE_COLOR = "#0067cf";
export const ROUTE_START_ICON = require("../../assets/images/walking-start-pin.png");
export const ROUTE_START_PIN_SIZE = { width: 25, height: 36 };
export const ROUTE_FINISH_COLOR = "#c63835";
export const TUNNEL_COLOR = "#0e7490";
export const INDOOR_CONNECTOR_COLOR = "#a65d00";
export const SURFACE_APPROACH_COLOR = "#58616b";
export const routeLineColor = (): ["match", ["get", "kind"], string, string, string, string, string] => [
  "match", ["get", "kind"], "tunnel", TUNNEL_COLOR, "approach", SURFACE_APPROACH_COLOR, ROUTE_COLOR,
];
export const indoorConnectorFilter = (): ["==", ["get", "kind"], "indoor"] => [
  "==", ["get", "kind"], "indoor",
];

export function routeOverlay(route: WalkingRoute | null): FeatureCollection<LineString | Point> {
  if (!route) return { type: "FeatureCollection", features: [] };
  const segments = route.segments ?? [{ kind: "surface", geometry: route.geometry }];
  const finish = route.geometry.coordinates.at(-1);
  return {
    type: "FeatureCollection",
    features: [
      ...segments.map(({ kind, geometry }) => ({
        type: "Feature" as const, geometry,
        properties: { kind: kind === "surface" && route.from_tunnel_entrance ? "approach" : kind },
      })),
      ...segments.filter(({ kind }) => kind === "tunnel").map(({ geometry }) => ({
        type: "Feature" as const,
        geometry: { type: "Point" as const, coordinates: geometry.coordinates[0] },
        properties: { endpoint: "portal" },
      })),
      ...(finish ? [{ type: "Feature" as const, geometry: { type: "Point" as const, coordinates: finish },
        properties: { endpoint: route.to_tunnel_entrance ? "portal" : "finish" } }] : []),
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

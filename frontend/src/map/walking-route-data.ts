import type { FeatureCollection, LineString, Point } from "geojson";

import type { MapSelection } from "./types";

export type StartPoint = [longitude: number, latitude: number];
export type RouteStartState = {
  start: StartPoint | null;
  walkingPaths: FeatureCollection<LineString> | null;
  snapping: boolean;
};
export type Destination = { id: string; name: string; building_id: string } &
  ({ kind: "building"; center: StartPoint } | { kind: "place" });
type TunnelEntrance = {
  id: string;
  name: string;
  building_id: string;
  point: Point & { coordinates: StartPoint };
};
export type RouteOptions = {
  destinations: Destination[];
  building_maps: Record<string, MapSelection>;
  start: StartPoint | null;
  tunnel_entrances: TunnelEntrance[];
  walking_paths: FeatureCollection<LineString>;
};

export const ROUTING_UNAVAILABLE = "Walking routes are unavailable right now.";

export async function getRouteData<T>(url: string, controller: AbortController): Promise<T> {
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      throw new Error(typeof body?.detail === "string" ? body.detail : ROUTING_UNAVAILABLE);
    }
    return await response.json();
  } finally {
    clearTimeout(timeout);
  }
}

export function pointParams([longitude, latitude]: StartPoint) {
  return { longitude: String(longitude), latitude: String(latitude) };
}

export function arrivalMap(options: RouteOptions, destination: Destination, indoor: boolean): MapSelection | null {
  const building = options.destinations.find(({ id }) => id === destination.building_id);
  if (building?.kind !== "building") return null;
  const { id, name, center } = building;
  if (!indoor && options.building_maps[id]) return options.building_maps[id];
  const portals = indoor ? options.tunnel_entrances.filter(({ building_id }) => building_id === id) : [];
  const longitude = portals.map(({ point }) => point.coordinates[0]);
  const latitude = portals.map(({ point }) => point.coordinates[1]);
  return {
    building: { id, name, center },
    bounds: portals.length
      ? [Math.min(...longitude), Math.min(...latitude), Math.max(...longitude), Math.max(...latitude)]
      : [center[0], center[1], center[0], center[1]],
    entrances: {
      type: "FeatureCollection",
      features: portals.map(({ id: entranceId, name: label, point }) => ({
        type: "Feature",
        id: entranceId,
        geometry: point,
        properties: {
          entrance_id: entranceId, name: label, approach_type: "tunnel", building_ids: [id],
          building_names: [name], step_free_status: null, verification_status: null,
        },
      })),
    },
    source: {},
  };
}

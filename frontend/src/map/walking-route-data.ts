import type { FeatureCollection, LineString, Point } from "geojson";

import type { MapSelection } from "./types";

export type StartPoint = [longitude: number, latitude: number];
export type Destination = { id: string; name: string; building_id: string } &
  ({ kind: "building"; center: StartPoint } | { kind: "place" });
type TunnelEntrance = {
  id: string;
  name: string;
  building_id: string;
  approach_type?: string | null;
  point: Point & { coordinates: StartPoint };
};
export type CampusBuilding = {
  building_id: string; name: string; longitude: number; latitude: number;
  address?: string; has_bathrooms?: string;
  official_address?: string; description?: string; building_use?: string; directory_source?: string;
  places: { place_id: string; name: string; category?: string; floor?: string; room?: string; hours?: string; detail?: string }[];
};
export type RouteOptions = {
  catalog?: CampusBuilding[];
  destinations: Destination[];
  building_maps: Record<string, MapSelection>;
  start: StartPoint | null;
  tunnel_entrances: TunnelEntrance[];
  walking_paths: FeatureCollection<LineString>;
};

export const ROUTING_UNAVAILABLE = "Walking routes are unavailable right now.";

export function routeUrl(
  base: string, action: "options" | "snap" | "closest-entrance" | "from-point",
  avoidSteps: boolean, params: Record<string, string> = {},
) {
  const query = new URLSearchParams(params);
  if (avoidSteps) query.set("avoid_steps", "true");
  const suffix = query.toString();
  return `${base}/map/pilot-route/${action}${suffix ? "?" + suffix : ""}`;
}

export async function snapStart(base: string, point: StartPoint, avoidSteps: boolean, controller: AbortController) {
  const result = await getRouteData<{ coordinates: StartPoint }>(
    routeUrl(base, "snap", avoidSteps, pointParams(point)), controller,
  );
  return result.coordinates;
}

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

/** Match a "Get directions" name to a route destination. Exact names win, then a name contained in the request or the other way around. */
export function destinationForName(destinations: Destination[], query: string) {
  const wanted = query.trim().toLowerCase();
  if (!wanted) return undefined;
  return destinations.find((item) => item.name.toLowerCase() === wanted)
    ?? destinations.find((item) => {
      const name = item.name.toLowerCase();
      return name.includes(wanted) || wanted.includes(name);
    });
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
      features: portals.map(({ id: entranceId, name: label, point, approach_type }) => ({
        type: "Feature",
        id: entranceId,
        geometry: point,
        properties: {
          entrance_id: entranceId, name: label, approach_type: "tunnel", portal_access: approach_type, building_ids: [id],
          building_names: [name], step_free_status: null, verification_status: null,
        },
      })),
    },
    source: {},
  };
}

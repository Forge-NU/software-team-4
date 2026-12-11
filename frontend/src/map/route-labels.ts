import type { FilterSpecification, SymbolLayerSpecification } from "@maplibre/maplibre-gl-style-spec";
import type { FeatureCollection, Point } from "geojson";

/** Buildings farther than this from the walking line are left unlabeled. */
const NEAR_ROUTE_M = 40;
/** Invisible collision points along the line, spaced to cover the stroke when names appear. */
const BLOCK_SPACING_M = 8;
/** Keep the collision points off each building so its name can sit on the footprint. */
const BLOCK_CLEARANCE_M = 18;
const METERS_PER_DEGREE = 111_320;

export const ROUTE_LABEL_SOURCE = "campus-route-labels";
export const ROUTE_NAME_LAYER = "campus-route-names";
export const ROUTE_LABEL_BLOCK_LAYER = "campus-route-label-blocks";

type LabelPoint = { id: string; name: string; longitude: number; latitude: number };
type RouteLine = { geometry: { coordinates: [number, number][] } };
type LabelProperties = { kind: "name" | "obstacle"; name: string; role: string };

export const EMPTY_ROUTE_LABELS: FeatureCollection<Point, LabelProperties> = {
  type: "FeatureCollection",
  features: [],
};

const NAME_FILTER = ["all", ["==", ["get", "kind"], "name"], ["!=", ["get", "role"], "destination"]] as FilterSpecification;
const DESTINATION_FILTER = ["all", ["==", ["get", "kind"], "name"], ["==", ["get", "role"], "destination"]] as FilterSpecification;
const BLOCK_FILTER = ["==", ["get", "kind"], "obstacle"] as ["==", ["get", string], string];

const nameLayout = {
  "text-field": ["get", "name"],
  "text-font": ["Noto Sans Regular"],
  "text-size": ["interpolate", ["linear"], ["zoom"], 14, 12, 18, 14],
  "text-max-width": 8,
  "text-variable-anchor": ["bottom", "top", "left", "right", "bottom-left", "bottom-right", "top-left", "top-right"],
  "text-radial-offset": 1.1,
  "text-justify": "auto",
  "text-padding": 1,
};

export const routeNameLayout = {
  ...nameLayout,
  "text-allow-overlap": true,
  "text-ignore-placement": true,
} as SymbolLayerSpecification["layout"];

/** Same treatment as the other route names: visible on the fitted walk, offset from the building. */
export const routeDestinationLayout = routeNameLayout;

export const routeNamePaint = {
  "text-color": "#243044",
  "text-halo-color": "#ffffff",
  "text-halo-width": 1.25,
  "text-halo-blur": 0.2,
} as SymbolLayerSpecification["paint"];

export const routeBlockLayout = {
  "text-field": "●",
  "text-font": ["Noto Sans Regular"],
  "text-size": 11,
  "text-allow-overlap": true,
  "text-ignore-placement": false,
  "text-padding": 3,
} as SymbolLayerSpecification["layout"];

export const routeBlockPaint = { "text-opacity": 0 } as SymbolLayerSpecification["paint"];

export { NAME_FILTER as routeNameFilter, DESTINATION_FILTER as routeDestinationFilter, BLOCK_FILTER as routeBlockFilter };

export const ROUTE_DESTINATION_LAYER = "campus-route-destination-name";

/**
 * Zoom below which these names stay hidden.
 * The cutoff sits under the camera that fits the whole walk, so the names are on screen
 * without a second pinch. Before a walk exists, the destination name shows at the campus camera.
 */
/** Building points to keep inside the route camera, so a name is not left past the edge of the walk. */
export function routeLabelCoordinates(labels: { features?: { geometry?: { type?: string; coordinates?: number[] }; properties?: { kind?: string } | null }[] } | null | undefined) {
  const points: [number, number][] = [];
  for (const feature of labels?.features ?? []) {
    if (feature.properties?.kind !== "name" || feature.geometry?.type !== "Point") continue;
    const [longitude, latitude] = feature.geometry.coordinates ?? [];
    if (Number.isFinite(longitude) && Number.isFinite(latitude)) points.push([longitude, latitude]);
  }
  return points;
}

export function routeNameMinZoom(fittedWalkZoom?: number | null) {
  if (fittedWalkZoom == null) return 14;
  return Math.max(0, fittedWalkZoom - 0.5);
}

function metersBetween(longitudeA: number, latitudeA: number, longitudeB: number, latitudeB: number) {
  const latitudeScale = METERS_PER_DEGREE;
  const longitudeScale = METERS_PER_DEGREE * Math.cos(((latitudeA + latitudeB) / 2) * Math.PI / 180);
  return Math.hypot((longitudeB - longitudeA) * longitudeScale, (latitudeB - latitudeA) * latitudeScale);
}

function distanceToLine(longitude: number, latitude: number, line: [number, number][]) {
  if (line.length < 2) return Infinity;
  const latitudeScale = METERS_PER_DEGREE;
  const longitudeScale = METERS_PER_DEGREE * Math.cos(latitude * Math.PI / 180);
  const x = longitude * longitudeScale;
  const y = latitude * latitudeScale;
  let nearest = Infinity;
  for (let index = 1; index < line.length; index += 1) {
    const startX = line[index - 1][0] * longitudeScale;
    const startY = line[index - 1][1] * latitudeScale;
    const endX = line[index][0] * longitudeScale;
    const endY = line[index][1] * latitudeScale;
    const dx = endX - startX;
    const dy = endY - startY;
    const lengthSquared = dx * dx + dy * dy;
    const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1,
      ((x - startX) * dx + (y - startY) * dy) / lengthSquared));
    nearest = Math.min(nearest, Math.hypot(x - (startX + t * dx), y - (startY + t * dy)));
  }
  return nearest;
}

function sampleLine(coordinates: [number, number][], spacing: number) {
  if (coordinates.length === 0) return [];
  const points: [number, number][] = [[coordinates[0][0], coordinates[0][1]]];
  let since = 0;
  for (let index = 1; index < coordinates.length; index += 1) {
    const start = coordinates[index - 1];
    const end = coordinates[index];
    const length = metersBetween(start[0], start[1], end[0], end[1]);
    if (length === 0) continue;
    let distance = spacing - since;
    while (distance <= length) {
      const t = distance / length;
      points.push([start[0] + (end[0] - start[0]) * t, start[1] + (end[1] - start[1]) * t]);
      distance += spacing;
    }
    since = length - (distance - spacing);
  }
  const last = coordinates[coordinates.length - 1];
  const previous = points[points.length - 1];
  if (metersBetween(previous[0], previous[1], last[0], last[1]) > spacing / 2) points.push([last[0], last[1]]);
  return points;
}

/**
 * Names for a route map. Before a line exists, only the destination is labeled.
 * Afterward, buildings within 40 m of the line are labeled too, and the destination is always kept.
 * Invisible points along the line give MapLibre something to keep those names off the path.
 */
export function routeLabelData(
  catalog: { building_id: string; name: string; longitude: number; latitude: number }[],
  destination: LabelPoint | null,
  route: RouteLine | null,
): FeatureCollection<Point, LabelProperties> {
  const labels: (LabelPoint & { role: string })[] = [];
  const seen = new Set<string>();
  const add = (point: LabelPoint, role: string) => {
    if (!point.name.trim() || seen.has(point.id)) return;
    if (!Number.isFinite(point.longitude) || !Number.isFinite(point.latitude)) return;
    seen.add(point.id);
    labels.push({ ...point, role });
  };
  const line = route?.geometry.coordinates ?? [];
  if (line.length >= 2) {
    for (const building of catalog) {
      if (distanceToLine(building.longitude, building.latitude, line) <= NEAR_ROUTE_M) {
        add({
          id: building.building_id, name: building.name,
          longitude: building.longitude, latitude: building.latitude,
        }, building.building_id === destination?.id ? "destination" : "nearby");
      }
    }
  }
  if (destination) add(destination, "destination");
  return {
    type: "FeatureCollection",
    features: [
      ...labels.map((label) => ({
        type: "Feature" as const,
        geometry: { type: "Point" as const, coordinates: [label.longitude, label.latitude] as [number, number] },
        properties: { kind: "name" as const, name: label.name, role: label.role },
      })),
      ...sampleLine(line, BLOCK_SPACING_M).filter((coordinates) => labels.every((label) =>
        metersBetween(coordinates[0], coordinates[1], label.longitude, label.latitude) > BLOCK_CLEARANCE_M,
      )).map((coordinates) => ({
        type: "Feature" as const,
        geometry: { type: "Point" as const, coordinates },
        properties: { kind: "obstacle" as const, name: "", role: "obstacle" },
      })),
    ],
  };
}

import type { Feature, FeatureCollection, Geometry, Point } from "geojson";
import campusBaseStyle from "./campus-base-style.json";

export type Bounds = [west: number, south: number, east: number, north: number];
export type EntranceProperties = {
  entrance_id: string;
  name: string;
  approach_type: string | null;
  step_free_status: string | null;
  verification_status: string | null;
  building_ids: string[];
  building_names: string[];
  [key: string]: unknown;
};
export type Entrance = Feature<Point, EntranceProperties>;
export type MapFrame = {
  epoch: string;
  revision: number;
  selection: null | {
    building: { id: string; name: string };
    entrances: FeatureCollection<Point, EntranceProperties>;
    bounds: Bounds;
    source: Record<string, unknown>;
  };
  overlays: {
    approaches: FeatureCollection<Geometry>;
    illustrations: FeatureCollection<Geometry>;
    surface_ways?: FeatureCollection<Geometry>;
  };
};
export type RenderProof = {
  epoch: string;
  revision: number;
  entrance_ids: string[];
  bounds: Bounds;
  viewport: { width: number; height: number };
  renderer: "web" | "native";
};
export type CampusMapProps = {
  frame: MapFrame | null;
  active: boolean;
  onApplied: (proof: RenderProof) => void;
  onInvalidated: () => void;
  onSelect: (entrance: Entrance) => void;
  onError: (message: string | null) => void;
};

// Pinned Liberty geometry with external symbols and building shading removed.
// App-owned layers are added separately from the reviewed inventory snapshot.
export const CAMPUS_STYLE = campusBaseStyle;
export const CAMPUS_CENTER: [number, number] = [-71.0903, 42.3389];
export const EMPTY_POINTS: FeatureCollection<Point, EntranceProperties> = {
  type: "FeatureCollection", features: [],
};
export const EMPTY_LINES: FeatureCollection = { type: "FeatureCollection", features: [] };
export const ENTRANCE_LAYER = "campus-entrance-icons";
export const UNKNOWN_ENTRANCE_LAYER = "campus-entrance-unknown";
export const CAMERA_PADDING = 28;
export const ICON_SIZE = 36 / 1346; // Original supplied PNG width; preserve the artwork.

export function containsBounds(outer: Bounds, inner: Bounds) {
  const epsilon = 1e-7;
  return outer.every(Number.isFinite) && outer[0] <= inner[0] + epsilon &&
    outer[1] <= inner[1] + epsilon && outer[2] >= inner[2] - epsilon &&
    outer[3] >= inner[3] - epsilon;
}

export function sameEntranceIds(actual: string[], frame: MapFrame) {
  const expected = frame.selection?.entrances.features.map((f) => String(f.id)).sort() ?? [];
  const unique = [...new Set(actual)].sort();
  return expected.length > 0 && unique.length === expected.length &&
    expected.every((id, index) => id === unique[index]);
}

export function isCompactFrame(points: [number, number][], viewport: { width: number; height: number }) {
  if (!points.length || !points.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y) &&
    x >= 18 && y >= 18 && x <= viewport.width - 18 && y <= viewport.height - 18)) return false;
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  // At least one dimension should fill the fitted region; mere containment at
  // a campus-wide zoom does not prove that the compact camera was fitted.
  return Math.max((Math.max(...xs) - Math.min(...xs)) / (viewport.width - 2 * CAMERA_PADDING),
    (Math.max(...ys) - Math.min(...ys)) / (viewport.height - 2 * CAMERA_PADDING)) >= 0.8;
}

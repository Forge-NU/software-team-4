import type { Feature, FeatureCollection, Geometry, LineString, Point } from "geojson";
import type { PlacePin } from "./place-pins";
import type { UserPosition } from "./user-location";
import type { WalkingRoute } from "./walking-route";
import campusBaseStyle from "./campus-base-style.json";
import { desaturate } from "./basemap-colors";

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
export type MapSelection = {
  building: { id: string; name: string; center: [longitude: number, latitude: number] };
  entrances: FeatureCollection<Point, EntranceProperties>;
  bounds: Bounds;
  source: Record<string, unknown>;
};
export type MapFrame = {
  epoch: string;
  revision: number;
  selection: MapSelection | null;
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
  center: [longitude: number, latitude: number];
  center_pixel: [x: number, y: number];
  viewport: { width: number; height: number };
  renderer: "web" | "native";
};
export type CampusMapProps = {
  showBuildingNames?: boolean;
  buildings?: import("./walking-route-data").CampusBuilding[];
  /** Food places drawn as name labels, one group per building. */
  diningGroups?: { building: import("./walking-route-data").CampusBuilding; names: string[] }[];
  /** Quiet building names for a walking route. Explore keeps the chip labels instead. */
  routeLabels?: FeatureCollection<Point>;
  onSelectBuilding?: (building: import("./walking-route-data").CampusBuilding) => void;
  frame: MapFrame | null;
  route: WalkingRoute | null;
  destinationFocus: MapSelection | null;
  arrivalEntranceId: string;
  routeStart: [number, number] | null;
  walkingPaths: FeatureCollection<LineString> | null;
  /** Map tab leaves this off. Walking geometry belongs on the Route screen. */
  showWalkingNetwork?: boolean;
  routeStartDraggable: boolean;
  indoorRouting: boolean;
  onMoveRouteStart: (coordinate: [number, number]) => void;
  userLocation: UserPosition | null;
  /** Incremented by the locate button; the map recenters once a fix is available. */
  recenterRequest: number;
  /** Building pins from the backend. Dining uses name labels. */
  places?: PlacePin[];
  selectedPlaceId?: string | null;
  onSelectPlace?: (pin: PlacePin) => void;
  active: boolean;
  onApplied: (proof: RenderProof) => void;
  onInvalidated: () => void;
  onSelect: (entrance: Entrance) => void;
  onError: (message: string | null) => void;
};

// Pinned Liberty geometry with external symbols and building shading removed.
// App-owned layers are added separately from the reviewed inventory snapshot.
export const CAMPUS_STYLE = campusBaseStyle;
export const GRAY_CAMPUS_STYLE = {
  ...campusBaseStyle,
  layers: campusBaseStyle.layers.map((layer) => layer.paint ? {
    ...layer,
    paint: Object.fromEntries(Object.entries(layer.paint).map(([property, value]) => [
      property, property.endsWith("-color") ? desaturate(value) : value,
    ])),
  } : layer),
};
export const CAMPUS_CENTER: [number, number] = [-71.0903, 42.3389];
export const EMPTY_POINTS: FeatureCollection<Point, EntranceProperties> = {
  type: "FeatureCollection", features: [],
};
export const EMPTY_LINES: FeatureCollection = { type: "FeatureCollection", features: [] };
export const ENTRANCE_LAYER = "campus-entrance-icons";
export const UNKNOWN_ENTRANCE_LAYER = "campus-entrance-unknown";
export const ARRIVAL_HIGHLIGHT_LAYER = "campus-arrival-highlight";
export const ARRIVAL_HIGHLIGHT_PAINT = {
  "circle-radius": 18,
  "circle-color": "#EAF3FF",
  "circle-stroke-color": "#0067cf",
  "circle-stroke-width": 2.5,
};
export const CAMERA_PADDING = 28;
export const ARRIVAL_CAMERA_PADDING = 48;
export const ARRIVAL_MAX_ZOOM = 18.5;
export const ICON_SIZE = 36 / 1346; // Original supplied PNG width; preserve the artwork.

export function closestEntrance(
  selection: MapSelection | null | undefined,
  hits: readonly Feature[],
  [longitude, latitude]: [number, number],
) {
  const ids = new Set(hits.map((feature) => feature.properties?.entrance_id ?? feature.id));
  const longitudeScale = Math.cos(latitude * Math.PI / 180);
  let nearest: Entrance | undefined;
  let nearestDistance = Infinity;
  for (const entrance of selection?.entrances.features ?? []) {
    if (!ids.has(entrance.properties.entrance_id)) continue;
    const [x, y] = entrance.geometry.coordinates;
    const distance = Math.hypot((x - longitude) * longitudeScale, y - latitude);
    if (distance < nearestDistance) {
      nearest = entrance;
      nearestDistance = distance;
    }
  }
  return nearest;
}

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

export function areMarkersInFrame(points: [number, number][], viewport: { width: number; height: number }) {
  return points.length > 0 && points.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y) &&
    x >= 18 && y >= 18 && x <= viewport.width - 18 && y <= viewport.height - 18);
}

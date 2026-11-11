import type { FeatureCollection, Point } from "geojson";

export type UserPosition = {
  coordinate: [longitude: number, latitude: number];
  /** Horizontal accuracy radius in meters, when the platform reports one. */
  accuracy: number | null;
  timestamp: number;
};

export const USER_LOCATION_SOURCE = "user-location";
export const USER_LOCATION_COLOR = "#1A73E8";
/** Street-level zoom used when the locate button recenters the camera. */
export const LOCATE_ZOOM = 17.5;

const EARTH_CIRCUMFERENCE_M = 40_075_016.686;
const WORLD_SIZE_AT_ZOOM_ZERO = 512;
/** Hide the accuracy ring when the fix is too coarse to be useful on campus. */
const MAX_ACCURACY_RING_M = 150;

/**
 * Point feature for the location dot. `ring_z0` is the accuracy radius in
 * pixels at zoom 0, so the ring layer can scale it by 2^zoom to stay in meters.
 */
export function userLocationOverlay(position: UserPosition | null): FeatureCollection<Point> {
  if (!position) return { type: "FeatureCollection", features: [] };
  const [longitude, latitude] = position.coordinate;
  const { accuracy } = position;
  const properties: Record<string, number> = {};
  if (accuracy !== null && Number.isFinite(accuracy) && accuracy > 0 && accuracy <= MAX_ACCURACY_RING_M) {
    const metersPerPixelAtZoomZero = EARTH_CIRCUMFERENCE_M * Math.cos(latitude * Math.PI / 180) / WORLD_SIZE_AT_ZOOM_ZERO;
    properties.ring_z0 = accuracy / metersPerPixelAtZoomZero;
  }
  return {
    type: "FeatureCollection",
    features: [{ type: "Feature", geometry: { type: "Point", coordinates: [longitude, latitude] }, properties }],
  };
}

// Layer specs are written inline in MapView.tsx and MapView.web.tsx (like the
// route layers) so each renderer's own style-spec types check them. The ring
// radius is ring_z0 * 2^zoom: ["interpolate", ["exponential", 2], ["zoom"],
// 0, ring_z0, 22, ring_z0 * 2^22].
export const USER_ACCURACY_LAYER = "user-location-accuracy";
export const USER_DOT_LAYER = "user-location-dot";
export const RING_SCALE_AT_ZOOM_22 = 2 ** 22;

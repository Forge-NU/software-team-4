export type MapCoordinate = readonly [longitude: number, latitude: number];
export type MapViewport = Readonly<{ width: number; height: number }>;
export type BuildingCamera = { center: [number, number]; zoom: number };

const WORLD_SIZE_AT_ZOOM_ZERO = 512;
const MERCATOR_MAX_LATITUDE = 85.05112878;

function validateCoordinate(coordinate: MapCoordinate, label: string) {
  if (!Array.isArray(coordinate) || coordinate.length !== 2 ||
    !coordinate.every(Number.isFinite) || Math.abs(coordinate[0]) > 180 || Math.abs(coordinate[1]) > 90) {
    throw new RangeError(`${label} must be finite WGS84 [longitude, latitude].`);
  }
}

function mercatorY(latitude: number) {
  const clamped = Math.max(-MERCATOR_MAX_LATITUDE, Math.min(MERCATOR_MAX_LATITUDE, latitude));
  return (1 - Math.log(Math.tan(Math.PI / 4 + clamped * Math.PI / 360)) / Math.PI) / 2;
}

/**
 * Fit entrance geometry around a fixed database building center at zero pitch
 * and bearing. Padding reserves marker room symmetrically; it is not camera
 * padding, so the building projects to the physical viewport's exact midpoint.
 *
 * Invalid coordinates/options throw. Hidden/tiny viewports, unprojectable polar
 * centers, and geometry that cannot fit at minimum zoom zero return null.
 * Both MapLibre renderers use a 512-logical-pixel world at zoom zero.
 */
export function fitBuildingCamera(
  center: MapCoordinate,
  coordinates: readonly MapCoordinate[],
  viewport: MapViewport,
  padding = 28,
  maxZoom = 20,
): BuildingCamera | null {
  validateCoordinate(center, "Building center");
  if (!Number.isFinite(padding) || padding < 0 || !Number.isFinite(maxZoom) || maxZoom < 0) {
    throw new RangeError("Camera padding and maximum zoom must be finite and nonnegative.");
  }
  for (const coordinate of coordinates) validateCoordinate(coordinate, "Entrance coordinate");
  if (!Number.isFinite(viewport.width) || !Number.isFinite(viewport.height) ||
    viewport.width <= 2 * padding || viewport.height <= 2 * padding ||
    Math.abs(center[1]) > MERCATOR_MAX_LATITUDE) return null;

  let radiusX = 0;
  let radiusY = 0;
  const centerY = mercatorY(center[1]);
  for (const coordinate of coordinates) {
    // Use the nearest wrapped world for doors across the antimeridian.
    const offsetX = (coordinate[0] - center[0]) / 360;
    radiusX = Math.max(radiusX, Math.abs(offsetX - Math.round(offsetX)));
    radiusY = Math.max(radiusY, Math.abs(mercatorY(coordinate[1]) - centerY));
  }
  const scaleX = radiusX === 0 ? Infinity : (viewport.width / 2 - padding) / radiusX;
  const scaleY = radiusY === 0 ? Infinity : (viewport.height / 2 - padding) / radiusY;
  const fitZoom = Math.log2(Math.min(scaleX, scaleY) / WORLD_SIZE_AT_ZOOM_ZERO);
  if (fitZoom < -1e-9) return null;
  return {
    center: [center[0], center[1]],
    zoom: Math.max(0, Math.min(maxZoom, fitZoom)),
  };
}

/** Compare a projected building point to the physical map center in logical px. */
export function isBuildingCentered(pixel: readonly [number, number], viewport: MapViewport, tolerance = 1) {
  return Number.isFinite(viewport.width) && viewport.width > 0 &&
    Number.isFinite(viewport.height) && viewport.height > 0 &&
    Number.isFinite(tolerance) && tolerance >= 0 &&
    pixel.every(Number.isFinite) &&
    Math.abs(pixel[0] - viewport.width / 2) <= tolerance &&
    Math.abs(pixel[1] - viewport.height / 2) <= tolerance;
}

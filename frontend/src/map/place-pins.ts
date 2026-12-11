// The only place that turns backend responses into map pins. Screens and map
// renderers use PlacePin and never parse endpoint responses themselves.
import type { FeatureCollection, Point } from "geojson";

import type { ApiBuilding } from "@/api/places";
import { pinColor } from "./map-filters";

export type PinCategory = "building";

export type PlacePin = {
  /** Unique across categories, for example "dining-3". */
  id: string;
  category: PinCategory;
  /** building: "residential", "academic", "study_space" or null when its type isn't known. */
  subtype: string | null;
  name: string;
  latitude: number;
  longitude: number;
  building_id: number | null;
  /** Name filled into the Route screen. A building name when the place has one. */
  routeTo: string;
  /** Short lines shown when the pin is tapped. Empty values are left out. */
  details: string[];
};

export const PLACE_SOURCE = "campus-places";
export const PLACE_LAYER = "campus-place-pins";
export const PLACE_SELECTED_LAYER = "campus-place-selected";

type Coordinates = { latitude: number; longitude: number };

function validPoint(latitude: number | null, longitude: number | null): Coordinates | null {
  return latitude !== null && longitude !== null && Number.isFinite(latitude) && Number.isFinite(longitude)
    ? { latitude, longitude } : null;
}

function compact(lines: (string | null | undefined | false)[]) {
  return lines.filter((line): line is string => typeof line === "string" && line.trim() !== "");
}

// Building categories from /buildings, most specific first. A building shows under its first match.
const BUILDING_TYPES: [externalId: string, subtype: string][] = [
  ["CAT_BUILDING_RESIDENTIAL", "residential"],
  ["CAT_BUILDING_ACADEMIC", "academic"],
  ["CAT_STUDY_SPACE", "study_space"],
];

function buildingType(building: ApiBuilding) {
  const categories = building.categories ?? [];
  return BUILDING_TYPES.find(([externalId]) => categories.includes(externalId))?.[1] ?? null;
}

export function buildingPins(buildings: ApiBuilding[]): PlacePin[] {
  return buildings.flatMap((building) => {
    const point = validPoint(building.latitude, building.longitude);
    if (!point) return [];
    return [{
      id: `building-${building.building_id}`, category: "building", subtype: buildingType(building), name: building.name,
      ...point, building_id: building.building_id, routeTo: building.name,
      details: compact([building.abbreviation, building.address,
        building.number_of_floors ? `${building.number_of_floors} floors` : null]),
    }];
  });
}

/** How far apart pins that share one point are drawn. */
const STACK_RADIUS_M = 12;
const METERS_PER_DEGREE_LATITUDE = 111_320;

/**
 * Map features for the pins. Pins at exactly the same point are drawn in a
 * small ring around it so each one can be seen and tapped; the pin's own
 * latitude/longitude stay as the endpoint returned them.
 */
export function pinsToGeoJSON(pins: PlacePin[]): FeatureCollection<Point, { pin_id: string; color: string }> {
  const stacks = new Map<string, PlacePin[]>();
  for (const pin of pins) {
    const key = `${pin.longitude.toFixed(6)},${pin.latitude.toFixed(6)}`;
    stacks.set(key, [...(stacks.get(key) ?? []), pin]);
  }
  return {
    type: "FeatureCollection",
    features: [...stacks.values()].flatMap((stack) => stack.map((pin, index) => {
      const angle = 2 * Math.PI * index / stack.length;
      const radius = stack.length > 1 ? STACK_RADIUS_M : 0;
      const latitudeOffset = radius * Math.cos(angle) / METERS_PER_DEGREE_LATITUDE;
      const longitudeOffset = radius * Math.sin(angle) /
        (METERS_PER_DEGREE_LATITUDE * Math.cos(pin.latitude * Math.PI / 180));
      return {
        type: "Feature" as const, id: pin.id,
        geometry: { type: "Point" as const, coordinates: [pin.longitude + longitudeOffset, pin.latitude + latitudeOffset] },
        properties: { pin_id: pin.id, color: pinColor(pin) },
      };
    })),
  };
}

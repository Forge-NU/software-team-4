// The only place that turns backend responses into map pins. Screens and map
// renderers use PlacePin and never parse endpoint responses themselves.
import type { FeatureCollection, Point } from "geojson";

import type { CampusEvent } from "@/api/events";
import type { ApiBathroom, ApiBuilding, ApiDiningLocation, OpeningWindow } from "@/api/places";
import { pinColor } from "./map-filters";

export type PinCategory = "building" | "dining" | "resource" | "event";

export type PlacePin = {
  /** Unique across categories, for example "dining-3". */
  id: string;
  category: PinCategory;
  /**
   * building: "residential", "academic", "study_space" or null when its type isn't known;
   * dining: "dining_dollars" or "dining"; resource: "restroom"; event: the event category.
   */
  subtype: string | null;
  name: string;
  latitude: number;
  longitude: number;
  building_id: number | null;
  /** Short lines shown when the pin is tapped. Empty values are left out. */
  details: string[];
  /** Building or place name the Route screen should fill in as the destination. */
  routeTo: string;
};

export const PLACE_SOURCE = "campus-places";
export const PLACE_LAYER = "campus-place-pins";
export const PLACE_SELECTED_LAYER = "campus-place-selected";

type Coordinates = { latitude: number; longitude: number };
type BuildingIndex = Map<number, ApiBuilding>;

function validPoint(latitude: number | null, longitude: number | null): Coordinates | null {
  return latitude !== null && longitude !== null && Number.isFinite(latitude) && Number.isFinite(longitude)
    ? { latitude, longitude } : null;
}

function buildingPoint(buildings: BuildingIndex, buildingId: number | null) {
  const building = buildingId === null ? undefined : buildings.get(buildingId);
  return building ? validPoint(building.latitude, building.longitude) : null;
}

function compact(lines: (string | null | undefined | false)[]) {
  return lines.filter((line): line is string => typeof line === "string" && line.trim() !== "");
}

function floorLabel(floor: number | null) {
  if (floor === null) return null;
  return floor < 0 ? `Basement ${-floor}` : floor === 0 ? "Ground floor" : `Floor ${floor}`;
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

export function indexBuildings(buildings: ApiBuilding[]): BuildingIndex {
  return new Map(buildings.map((building) => [building.building_id, building]));
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const SECONDS_PER_DAY = 86_400;

function clockTime(seconds: number) {
  const hours = Math.floor(seconds / 3600) % 24;
  const minutes = Math.floor(seconds / 60) % 60;
  return `${hours % 12 || 12}:${String(minutes).padStart(2, "0")} ${hours < 12 ? "AM" : "PM"}`;
}

function hoursRows(windows?: OpeningWindow[] | null) {
  if (!windows?.length) return [];
  return ["Hours (Boston time)", ...windows.map(({ day_of_week, opens_at, closes_at }) => {
    const day = WEEKDAYS[day_of_week];
    if (opens_at === 0 && closes_at === SECONDS_PER_DAY) return `${day}: Open 24 hours`;
    const nextDay = closes_at >= SECONDS_PER_DAY ? " (next day)" : "";
    return `${day}: ${clockTime(opens_at)} to ${clockTime(closes_at)}${nextDay}`;
  })];
}

// Detail rows use the loaded records, ordered by place category.
const PIN_DETAIL_ROWS = {
  building: (building: ApiBuilding) => compact([
    building.abbreviation,
    building.address,
    building.number_of_floors == null ? null
      : building.number_of_floors === 1 ? "1 floor" : `${building.number_of_floors} floors`,
    building.description,
    ...hoursRows(building.opening_hours),
  ]),
  dining: (place: ApiDiningLocation) => compact([
    place.building_name,
    place.address,
    place.accepts_dining_dollars && "Accepts Dining Dollars",
    place.accepts_husky_dollars && "Accepts Husky Dollars",
    ...hoursRows(place.opening_hours),
  ]),
  resource: (bathroom: ApiBathroom, building?: ApiBuilding) => compact([
    building?.name,
    "Restroom",
    floorLabel(bathroom.floor),
    bathroom.room_number && `Room ${bathroom.room_number}`,
    bathroom.description,
    bathroom.is_gender_neutral && "Gender-neutral",
    bathroom.is_accessible === true && "Accessible",
    bathroom.availability_note,
  ]),
  event: (event: CampusEvent, building?: ApiBuilding) => compact([
    building?.name,
    eventTime(event.start_time),
    event.location_name === building?.name ? null : event.location_name,
  ]),
};

export function buildingPins(buildings: ApiBuilding[]): PlacePin[] {
  return buildings.flatMap((building) => {
    const point = validPoint(building.latitude, building.longitude);
    if (!point) return [];
    return [{
      id: `building-${building.building_id}`, category: "building", subtype: buildingType(building), name: building.name,
      ...point, building_id: building.building_id,
      details: PIN_DETAIL_ROWS.building(building),
      routeTo: building.name,
    }];
  });
}

export function diningPins(dining: ApiDiningLocation[]): PlacePin[] {
  return dining.flatMap((place) => {
    const point = validPoint(place.latitude, place.longitude);
    if (!point) return [];
    return [{
      id: `dining-${place.dining_id}`, category: "dining",
      subtype: place.accepts_dining_dollars ? "dining_dollars" : "dining", name: place.name,
      ...point, building_id: place.building_id ?? null,
      details: PIN_DETAIL_ROWS.dining(place),
      routeTo: place.building_name?.trim() || place.name,
    }];
  });
}

/**
 * /bathrooms already falls back to the building's point, so a restroom without
 * one has no building and is skipped. `buildings` only adds the building name.
 */
export function bathroomPins(bathrooms: ApiBathroom[], buildings: BuildingIndex): PlacePin[] {
  return bathrooms.flatMap((bathroom) => {
    const point = validPoint(bathroom.latitude, bathroom.longitude);
    if (!point) return [];
    const building = bathroom.building_id === null ? undefined : buildings.get(bathroom.building_id);
    return [{
      id: `resource-${bathroom.id}`, category: "resource", subtype: "restroom", name: bathroom.name,
      ...point, building_id: bathroom.building_id,
      details: PIN_DETAIL_ROWS.resource(bathroom, building),
      routeTo: building?.name ?? bathroom.name,
    }];
  });
}

function eventTime(start: string) {
  const date = new Date(start);
  return Number.isNaN(date.getTime()) ? null
    : date.toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

/** Events have no coordinates of their own, so they sit on their building; events without one are skipped. */
export function eventPins(events: CampusEvent[], buildings: BuildingIndex): PlacePin[] {
  return events.flatMap((event) => {
    const point = buildingPoint(buildings, event.building_id);
    if (!point) return [];
    const building = event.building_id === null ? undefined : buildings.get(event.building_id);
    return [{
      id: `event-${event.id}`, category: "event", subtype: event.category, name: event.title,
      ...point, building_id: event.building_id,
      details: PIN_DETAIL_ROWS.event(event, building),
      routeTo: building?.name ?? event.location_name ?? event.title,
    }];
  });
}

/** How far apart pins that share one point (a building's events, restrooms and the building itself) are drawn. */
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

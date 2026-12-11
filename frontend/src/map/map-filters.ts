// The Explore campus filters: which pins each one shows, and its pin color.
// The filter list, the legend and the map all read this one config.
import type { PlacePin } from "./place-pins";

export type FilterKey = "dorms" | "academic" | "dining" | "study" | "other";

export type MapFilterState = {
  categories: Record<FilterKey, boolean>;
};

// Distinct hues, all dark enough for the white pin outline. They avoid the
// map's own colors: the blue location dot and route, the teal tunnel entrances, the gray
// unknown entrances and the magenta walking paths. Restrooms and events are listed
// inside a building, so they are not map filters.
export const MAP_FILTERS: { key: FilterKey; label: string; color: string; matches: (pin: PlacePin) => boolean }[] = [
  { key: "dorms", label: "Dormitories", color: "#7B4FC9",
    matches: (pin) => pin.category === "building" && pin.subtype === "residential" },
  { key: "academic", label: "Academic buildings", color: "#3E5C99",
    matches: (pin) => pin.category === "building" && pin.subtype === "academic" },
  // Dining is a name label from the campus directory, not a circle pin.
  { key: "dining", label: "Dining", color: "#E8780C", matches: () => false },
  { key: "study", label: "Study spaces", color: "#2E8B57",
    matches: (pin) => pin.category === "building" && pin.subtype === "study_space" },
  // Recreation, parking, service, and anything else the directory does not group above.
  { key: "other", label: "Other", color: "#971628", matches: () => false },
];

export const DEFAULT_FILTERS: MapFilterState = {
  categories: { dorms: true, academic: true, dining: true, study: true, other: true },
};

/** The filter a pin belongs to, or null when no filter covers it (for example a building with no known type). */
export function filterFor(pin: PlacePin) {
  return MAP_FILTERS.find((filter) => filter.matches(pin)) ?? null;
}

export function pinColor(pin: PlacePin) {
  return filterFor(pin)?.color ?? "#5B6475";
}

// The new campus directory uses building_use instead of the seed category ids.
// These are the same groups as the toggles above.
export function catalogFilterKey(building: { name: string; building_use?: string }): FilterKey {
  if (/library/i.test(building.name)) return "study";
  const use = building.building_use ?? "";
  if (/resid/i.test(use)) return "dorms";
  if (/academic|law/i.test(use)) return "academic";
  return "other";
}

export function isCatalogBuildingShown(
  building: { name: string; building_use?: string },
  state: MapFilterState,
) {
  return state.categories[catalogFilterKey(building)] !== false;
}

export function catalogLabelColor(building: { name: string; building_use?: string }) {
  const key = catalogFilterKey(building);
  return MAP_FILTERS.find((filter) => filter.key === key)?.color ?? "#971628";
}

export function diningLabelColor() {
  return MAP_FILTERS.find((filter) => filter.key === "dining")?.color ?? "#E8780C";
}

export function foodPlaces<T extends { category?: string }>(building: { places?: T[] }) {
  return (building.places ?? []).filter((place) => place.category === "food");
}

export function isPinShown(pin: PlacePin, state: MapFilterState) {
  const filter = filterFor(pin);
  return Boolean(filter && state.categories[filter.key]);
}

export function shownPins(pins: PlacePin[], state: MapFilterState) {
  return pins.filter((pin) => isPinShown(pin, state));
}

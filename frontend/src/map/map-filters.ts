// The Explore campus filters: which pins each one shows, and its pin color.
// The filter list, the legend and the map all read this one config.
import type { PlacePin } from "./place-pins";

export type FilterKey = "dorms" | "academic" | "events" | "dining" | "study" | "restrooms";
export type DiningFilterKey = "diningHalls" | "diningDollars" | "allDining";

export type MapFilterState = {
  categories: Record<FilterKey, boolean>;
  dining: Record<DiningFilterKey, boolean>;
};

// Six clearly different hues, all dark enough for the white pin outline. They avoid the
// map's own colors: the blue location dot and route, the teal tunnel entrances, the gray
// unknown entrances and the magenta walking paths. Events use Northeastern red, like the Events tab.
export const MAP_FILTERS: { key: FilterKey; label: string; color: string; matches: (pin: PlacePin) => boolean }[] = [
  { key: "dorms", label: "Dormitories", color: "#7B4FC9",
    matches: (pin) => pin.category === "building" && pin.subtype === "residential" },
  { key: "academic", label: "Academic buildings", color: "#3E5C99",
    matches: (pin) => pin.category === "building" && pin.subtype === "academic" },
  { key: "events", label: "Events", color: "#C8102E", matches: (pin) => pin.category === "event" },
  { key: "dining", label: "Dining", color: "#E8780C", matches: (pin) => pin.category === "dining" },
  { key: "study", label: "Study spaces", color: "#2E8B57",
    matches: (pin) => pin.category === "building" && pin.subtype === "study_space" },
  { key: "restrooms", label: "Restrooms", color: "#30343B", matches: (pin) => pin.category === "resource" },
];

export const DINING_FILTERS: { key: DiningFilterKey; label: string; matches: (pin: PlacePin) => boolean }[] = [
  // /dining doesn't say which places are dining halls yet, so this matches nothing until it does.
  { key: "diningHalls", label: "Dining halls", matches: (pin) => pin.subtype === "dining_hall" },
  { key: "diningDollars", label: "Accepts Dining Dollars", matches: (pin) => pin.subtype === "dining_dollars" },
  { key: "allDining", label: "All food & dining", matches: () => true },
];

export const DEFAULT_FILTERS: MapFilterState = {
  categories: { dorms: true, academic: true, events: true, dining: true, study: true, restrooms: true },
  dining: { diningHalls: false, diningDollars: false, allDining: true },
};

/** The filter a pin belongs to, or null when no filter covers it (for example a building with no known type). */
export function filterFor(pin: PlacePin) {
  return MAP_FILTERS.find((filter) => filter.matches(pin)) ?? null;
}

export function pinColor(pin: PlacePin) {
  return filterFor(pin)?.color ?? "#5B6475";
}

export function isPinShown(pin: PlacePin, state: MapFilterState) {
  const filter = filterFor(pin);
  if (!filter || !state.categories[filter.key]) return false;
  // Checked dining sub-filters each add their places; none checked shows no dining pins.
  if (filter.key === "dining") return DINING_FILTERS.some(({ key, matches }) => state.dining[key] && matches(pin));
  return true;
}

export function shownPins(pins: PlacePin[], state: MapFilterState) {
  return pins.filter((pin) => isPinShown(pin, state));
}

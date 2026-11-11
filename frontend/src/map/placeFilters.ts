import type { Feature, FeatureCollection, Point } from "geojson";

export type ResourceCategory = "dining" | "dorms" | "study" | "bathrooms" | "printers";

export type DiningFilterKey = "diningHalls" | "diningDollars" | "allDining";

export type PlaceProperties = {
  id?: string;
  name: string;
  kind: string;
  building_id: string;
  category?: ResourceCategory | null;
  dining_hall?: boolean;
  accepts_dining_dollars?: boolean;
};

type CategoryFilters = Record<ResourceCategory, boolean>;
type DiningFilters = Record<DiningFilterKey, boolean>;

function diningMatch(properties: PlaceProperties, dining: DiningFilters) {
  if (dining.allDining) return true;
  if (dining.diningHalls && properties.dining_hall) return true;
  if (dining.diningDollars && properties.accepts_dining_dollars) return true;
  return false;
}

export function placeIsVisible(
  properties: PlaceProperties,
  filters: CategoryFilters,
  dining: DiningFilters,
) {
  if (properties.kind === "building") return true;
  const category = properties.category;
  if (!category || !filters[category]) return false;
  if (category !== "dining") return true;
  return diningMatch(properties, dining);
}

export function visiblePlaces(
  places: FeatureCollection<Point, PlaceProperties> | null | undefined,
  filters: CategoryFilters,
  dining: DiningFilters,
): FeatureCollection<Point, PlaceProperties> | undefined {
  if (!places) return undefined;
  return {
    type: "FeatureCollection",
    features: places.features.filter((feature: Feature<Point, PlaceProperties>) =>
      placeIsVisible(feature.properties ?? { name: "", kind: "", building_id: "" }, filters, dining),
    ),
  };
}

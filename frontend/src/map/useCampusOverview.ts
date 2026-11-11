import { useEffect, useState } from "react";
import type { FeatureCollection, Point } from "geojson";

import type { PlaceProperties } from "./placeFilters";
import type { MapFrame, MapSelection } from "./types";

export type CampusDestination = {
  id: string;
  name: string;
  kind: "building" | "place";
  building_id: string;
  category?: PlaceProperties["category"];
};

export type CampusOverview = {
  source: Record<string, unknown>;
  destinations: CampusDestination[];
  places: FeatureCollection<Point, PlaceProperties>;
  selection: MapSelection;
  overlays: MapFrame["overlays"];
};

export function campusFrame(overview: CampusOverview): MapFrame {
  return {
    epoch: "campus-places",
    revision: 1,
    selection: overview.selection,
    overlays: overview.overlays,
  };
}

export function useCampusOverview(apiBase: string | null) {
  const [overview, setOverview] = useState<CampusOverview | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!apiBase) {
      setOverview(null);
      return;
    }
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch(`${apiBase}/map/campus`, { signal: controller.signal });
        if (!response.ok) throw new Error(`Campus places HTTP ${response.status}`);
        setOverview(await response.json());
        setError(null);
      } catch (err) {
        if (controller.signal.aborted) return;
        setOverview(null);
        setError(err instanceof Error ? err.message : "Campus places could not load.");
      }
    })();
    return () => controller.abort();
  }, [apiBase]);

  return { overview, error };
}

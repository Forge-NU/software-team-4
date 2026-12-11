import { useCallback, useEffect, useState } from "react";

import { fetchBuildings } from "@/api/places";
import { buildingPins, type PinCategory, type PlacePin } from "./place-pins";

export type PlacePinsState = {
  pins: PlacePin[];
  loading: boolean;
  /** Categories whose data could not be loaded. The other categories still show. */
  failed: PinCategory[];
  retry: () => void;
};

/**
 * Loads building pins once. Dining is drawn as name labels from the campus
 * directory, the same way the other buildings are. Restrooms and events stay
 * inside a building.
 */
export function usePlacePins(): PlacePinsState {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ attempt: number; pins: PlacePin[]; failed: PinCategory[] } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void Promise.allSettled([
      fetchBuildings(signal),
    ]).then(([buildings]) => {
      if (signal.aborted) return;
      const pins: PlacePin[] = [];
      const failed: PinCategory[] = [];
      if (buildings.status === "fulfilled") pins.push(...buildingPins(buildings.value));
      else failed.push("building");
      setResult({ attempt, pins, failed });
    });
    return () => controller.abort();
  }, [attempt]);

  const retry = useCallback(() => setAttempt((count) => count + 1), []);
  return {
    pins: result?.pins ?? [],
    loading: result?.attempt !== attempt,
    failed: result?.failed ?? [],
    retry,
  };
}

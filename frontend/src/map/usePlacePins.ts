import { useCallback, useEffect, useState } from "react";

import { fetchEvents } from "@/api/events";
import { fetchBathrooms, fetchBuildings, fetchDining } from "@/api/places";
import {
  bathroomPins, buildingPins, diningPins, eventPins, indexBuildings, type PinCategory, type PlacePin,
} from "./place-pins";

export type PlacePinsState = {
  pins: PlacePin[];
  loading: boolean;
  /** Categories whose data could not be loaded. The other categories still show. */
  failed: PinCategory[];
  retry: () => void;
};

/**
 * Loads every map category from the backend once, each request on its own, so
 * one failing endpoint never hides the others. Events are placed on their
 * building, so they also count as failed when buildings fail to load.
 */
export function usePlacePins(): PlacePinsState {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ attempt: number; pins: PlacePin[]; failed: PinCategory[] } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void Promise.allSettled([
      fetchBuildings(signal), fetchDining(signal), fetchBathrooms(signal), fetchEvents(signal),
    ]).then(([buildings, dining, bathrooms, events]) => {
      if (signal.aborted) return;
      const index = indexBuildings(buildings.status === "fulfilled" ? buildings.value : []);
      const pins: PlacePin[] = [];
      const failed: PinCategory[] = [];
      if (buildings.status === "fulfilled") pins.push(...buildingPins(buildings.value));
      else failed.push("building");
      if (dining.status === "fulfilled") pins.push(...diningPins(dining.value));
      else failed.push("dining");
      // /bathrooms returns its own coordinates; without buildings the pins just lack the building name.
      if (bathrooms.status === "fulfilled") pins.push(...bathroomPins(bathrooms.value, index));
      else failed.push("resource");
      if (events.status === "fulfilled" && buildings.status === "fulfilled") pins.push(...eventPins(events.value, index));
      else failed.push("event");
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

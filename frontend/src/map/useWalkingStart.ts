import { useEffect, useMemo, useRef, useState } from "react";

import { getRouteData, routeUrl, snapStart, type RouteOptions, type StartPoint } from "./walking-route-data";

type Planner = {
  options: RouteOptions;
  start: StartPoint;
  snapping: boolean;
  error?: string;
};

export function useWalkingStart(base: string | null, avoidSteps: boolean, initialStart?: StartPoint | null) {
  const [attempt, setAttempt] = useState(0);
  const request = useMemo(() => ({ base, avoidSteps, attempt }), [base, avoidSteps, attempt]);
  const seedKey = initialStart ? `${initialStart[0].toFixed(6)},${initialStart[1].toFixed(6)}` : "";
  const seeded = useRef("");
  const initialRef = useRef(initialStart);
  initialRef.current = initialStart;
  const [loaded, setLoaded] = useState<{ request: typeof request; data: Planner | null } | null>(null);
  const pin = useRef<StartPoint | null>(null);
  const drag = useRef<AbortController | null>(null);
  // Never let the previous profile's paths or start enable the next screen.
  const current = loaded?.request === request ? loaded : null;
  const planner = current?.data ?? null;
  const failed = current?.data === null;

  useEffect(() => {
    if (base === null) return;
    if (seedKey && seeded.current !== seedKey) {
      seeded.current = seedKey;
      const start = initialRef.current;
      if (start) pin.current = [...start];
    }
    const controller = new AbortController();
    let disposed = false;
    async function load(url: string) {
      const options = await getRouteData<RouteOptions>(routeUrl(url, "options", avoidSteps), controller);
      if (disposed) return;
      if (!options.start) {
        setLoaded({ request, data: null });
        return;
      }
      const previous = pin.current;
      const next = { options, start: previous ?? options.start, snapping: false };
      if (previous) {
        try {
          next.start = await snapStart(url, previous, avoidSteps, controller);
        } catch {
          if (!disposed) setLoaded({ request, data: { ...next, error: "Move the pin onto a path that matches this setting." } });
          return;
        }
      }
      if (disposed) return;
      pin.current = next.start;
      setLoaded({ request, data: next });
    }
    void load(base).catch(() => { if (!disposed) setLoaded({ request, data: null }); });
    return () => {
      disposed = true;
      controller.abort();
      drag.current?.abort();
      drag.current = null;
    };
  }, [base, avoidSteps, request, seedKey]);

  async function moveStart(point: StartPoint) {
    if (base === null || !planner || drag.current) return;
    const controller = new AbortController();
    drag.current = controller;
    pin.current = point;
    setLoaded({ request, data: { ...planner, start: point, snapping: true, error: undefined } });
    try {
      const start = await snapStart(base, point, avoidSteps, controller);
      if (drag.current !== controller) return;
      pin.current = start;
      setLoaded({ request, data: { ...planner, start, error: undefined } });
    } catch (failure) {
      if (drag.current !== controller) return;
      pin.current = planner.start;
      const error = failure instanceof Error && !controller.signal.aborted
        ? failure.message : "Could not place the start pin. Drag it to try again.";
      setLoaded({ request, data: { ...planner, start: [...planner.start], error } });
    } finally {
      if (drag.current === controller) drag.current = null;
    }
  }

  return { planner, moveStart, failed, retry: () => setAttempt((value) => value + 1) };
}

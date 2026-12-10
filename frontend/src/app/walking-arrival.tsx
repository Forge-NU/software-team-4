import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo } from "react";

import WalkingArrivalScreen from "@/components/WalkingArrivalScreen";
import type { StartPoint } from "@/map/walking-route-data";
import { useAvoidSteps } from "@/state/walking";

export default function WalkingArrivalRoute() {
  const { destination, longitude, latitude, mode, avoid_steps } = useLocalSearchParams<{
    destination?: string;
    longitude?: string;
    latitude?: string;
    mode?: string;
    avoid_steps?: string;
  }>();
  const [preference, setPreference] = useAvoidSteps();
  const avoidSteps = avoid_steps === undefined ? preference : avoid_steps === "true";
  useEffect(() => { setPreference(avoidSteps); }, [avoidSteps, setPreference]);
  const start = useMemo<StartPoint | null>(() => {
    if (typeof longitude !== "string" || !longitude.trim() || typeof latitude !== "string" || !latitude.trim()) return null;
    const lng = Number(longitude);
    const lat = Number(latitude);
    return Number.isFinite(lng) && Number.isFinite(lat) && Math.abs(lng) <= 180 && Math.abs(lat) <= 90 ? [lng, lat] : null;
  }, [longitude, latitude]);

  return (
    <WalkingArrivalScreen key={JSON.stringify([destination, longitude, latitude, mode, avoidSteps])}
      avoidSteps={avoidSteps} onChangeAvoidSteps={(value) => router.setParams({ avoid_steps: String(value) })}
      destinationId={typeof destination === "string" ? destination : undefined} start={start} indoor={mode === "indoor"}
      onBack={() => { if (router.canGoBack()) router.back(); else router.replace("/route"); }} />
  );
}

import { router, useLocalSearchParams } from "expo-router";
import { useMemo } from "react";

import WalkingArrivalScreen from "@/components/WalkingArrivalScreen";
import type { StartPoint } from "@/map/walking-route-data";

export default function WalkingArrivalRoute() {
  const { destination, longitude, latitude, mode } = useLocalSearchParams<{
    destination?: string;
    longitude?: string;
    latitude?: string;
    mode?: string;
  }>();
  const start = useMemo<StartPoint | null>(() => {
    if (typeof longitude !== "string" || !longitude.trim() || typeof latitude !== "string" || !latitude.trim()) return null;
    const lng = Number(longitude);
    const lat = Number(latitude);
    return Number.isFinite(lng) && Number.isFinite(lat) && Math.abs(lng) <= 180 && Math.abs(lat) <= 90 ? [lng, lat] : null;
  }, [longitude, latitude]);

  return (
    <WalkingArrivalScreen key={JSON.stringify([destination, longitude, latitude, mode])}
      destinationId={typeof destination === "string" ? destination : undefined} start={start} indoor={mode === "indoor"}
      onBack={() => { if (router.canGoBack()) router.back(); else router.replace("/"); }} />
  );
}

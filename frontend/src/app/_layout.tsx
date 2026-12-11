import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { useEffect } from "react";

import { MapFiltersProvider } from "@/state/map-filters";
import { SessionProvider, useSession } from "@/state/session";
import { WalkingProvider } from "@/state/walking";
import { MAP_PREVIEW } from "@/map/preview";

// Keep the splash screen up until we know if there's a saved session.
SplashScreen.preventAutoHideAsync();

function RootStack({ loading, showMap }: { loading: boolean; showMap: boolean }) {
  useEffect(() => {
    if (!loading) SplashScreen.hide();
  }, [loading]);

  // The navigator has to stay mounted while the saved session loads, or a deep link
  // opened during that time is dropped. The splash screen covers the wait.
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected guard={!loading && !showMap}>
        <Stack.Screen name="welcome" />
        <Stack.Screen name="sign-in" />
        <Stack.Screen name="create-account" />
        <Stack.Screen name="forgot-password" />
        <Stack.Screen name="reset-password" />
      </Stack.Protected>
      <Stack.Protected guard={!loading && showMap}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="walking-arrival" />
      </Stack.Protected>
    </Stack>
  );
}

function SessionStack() {
  const { session, loading } = useSession();
  return <RootStack loading={loading} showMap={!!session} />;
}

export default function RootLayout() {
  return (
    <MapFiltersProvider>
    <WalkingProvider>
      {MAP_PREVIEW ? <RootStack loading={false} showMap /> : (
        <SessionProvider>
          <SessionStack />
        </SessionProvider>
      )}
    </WalkingProvider>
    </MapFiltersProvider>
  );
}

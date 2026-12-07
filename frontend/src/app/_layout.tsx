import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { useEffect } from "react";

import { MapFiltersProvider } from "@/state/map-filters";
import { SessionProvider, useSession } from "@/state/session";

// Keep the splash screen up until we know if there's a saved session.
SplashScreen.preventAutoHideAsync();

function RootStack() {
  const { session, loading } = useSession();

  useEffect(() => {
    if (!loading) SplashScreen.hide();
  }, [loading]);

  // The navigator has to stay mounted while the saved session loads, or a deep link
  // opened during that time is dropped. The splash screen covers the wait.
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected guard={!loading && !session}>
        <Stack.Screen name="welcome" />
        <Stack.Screen name="sign-in" />
        <Stack.Screen name="create-account" />
      </Stack.Protected>
      <Stack.Protected guard={!loading && !!session}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="walking-arrival" />
      </Stack.Protected>
    </Stack>
  );
}

export default function RootLayout() {
  return (
    <SessionProvider>
      <MapFiltersProvider>
        <RootStack />
      </MapFiltersProvider>
    </SessionProvider>
  );
}

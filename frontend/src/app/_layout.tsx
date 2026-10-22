import { Stack } from "expo-router";

import { EntryProvider, useEntry } from "@/state/entry";

function RootStack() {
  const { entered } = useEntry();
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected guard={!entered}>
        <Stack.Screen name="welcome" />
        <Stack.Screen name="sign-in" />
        <Stack.Screen name="create-account" />
      </Stack.Protected>
      <Stack.Protected guard={entered}>
        <Stack.Screen name="(tabs)" />
      </Stack.Protected>
    </Stack>
  );
}

export default function RootLayout() {
  return (
    <EntryProvider>
      <RootStack />
    </EntryProvider>
  );
}

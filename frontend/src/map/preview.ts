import { Platform } from "react-native";

// Opt-in, read-only web build. The native app keeps its usual session flow.
export const MAP_PREVIEW = Platform.OS === "web" && process.env.EXPO_PUBLIC_MAP_PREVIEW === "1";

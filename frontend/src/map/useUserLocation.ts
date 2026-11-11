import * as Location from "expo-location";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { AppState, Platform } from "react-native";

import type { UserPosition } from "./user-location";

export type LocationStatus = "granted" | "denied" | "undetermined" | "unavailable";

// Battery: ~10 m accuracy is enough to tell which campus path you are on, and
// fixes are skipped until you move 5 m (and, on Android, at most every 4 s).
// Watching stops whenever the screen is unfocused or the app is backgrounded.
const WATCH_OPTIONS: Location.LocationOptions = {
  accuracy: Location.Accuracy.High,
  distanceInterval: 5,
  timeInterval: 4000,
};

type Permission = { status: LocationStatus; canAskAgain: boolean; servicesEnabled: boolean };

function toStatus(response: Location.LocationPermissionResponse): LocationStatus {
  if (response.status === Location.PermissionStatus.GRANTED) return "granted";
  if (response.status === Location.PermissionStatus.DENIED) return "denied";
  return "undetermined";
}

async function readPermission(ask: boolean): Promise<Permission> {
  try {
    let response = await Location.getForegroundPermissionsAsync();
    // "Ask again later" / a dismissed prompt leaves canAskAgain true, so the
    // next locate tap prompts again instead of sending the user to Settings.
    if (ask && !response.granted && response.canAskAgain) {
      response = await Location.requestForegroundPermissionsAsync();
    }
    const servicesEnabled = response.granted ? await Location.hasServicesEnabledAsync() : true;
    return { status: toStatus(response), canAskAgain: response.canAskAgain, servicesEnabled };
  } catch {
    // No location module or provider (for example a browser without geolocation).
    return { status: "unavailable", canAskAgain: false, servicesEnabled: false };
  }
}

/**
 * Foreground user location for the map. Reading the permission never prompts;
 * call `request()` from a user action (the locate button) to show the system
 * prompt. The status is re-read whenever the screen regains focus, so granting
 * access in Settings takes effect on return.
 */
export function useUserLocation() {
  const [permission, setPermission] = useState<Permission | null>(null);
  const [position, setPosition] = useState<UserPosition | null>(null);
  const [watchFailed, setWatchFailed] = useState(false);
  const [focused, setFocused] = useState(false);
  const [foreground, setForeground] = useState(AppState.currentState === "active");
  const active = focused && foreground;

  useFocusEffect(useCallback(() => {
    setFocused(true);
    return () => setFocused(false);
  }, []));
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => setForeground(state === "active"));
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (!active) return;
    let disposed = false;
    void readPermission(false).then((next) => {
      if (disposed) return;
      setPermission(next);
      setWatchFailed(false); // Give the watch a fresh start each time the map regains focus.
    });
    return () => { disposed = true; };
  }, [active]);

  const watching = active && permission?.status === "granted" && permission.servicesEnabled;
  useEffect(() => {
    if (!watching) return;
    let disposed = false;
    let subscription: Location.LocationSubscription | undefined;
    Location.watchPositionAsync(WATCH_OPTIONS, ({ coords, timestamp }) => {
      if (disposed) return;
      setWatchFailed(false);
      setPosition({ coordinate: [coords.longitude, coords.latitude], accuracy: coords.accuracy, timestamp });
    }, () => { if (!disposed) setWatchFailed(true); })
      .then((started) => { if (disposed) started.remove(); else subscription = started; })
      .catch(() => { if (!disposed) setWatchFailed(true); });
    return () => { disposed = true; subscription?.remove(); };
  }, [watching]);

  const request = useCallback(async () => {
    const next = await readPermission(true);
    setPermission(next);
    setWatchFailed(false);
    return next.status === "granted" && !next.servicesEnabled ? "unavailable" : next.status;
  }, []);

  const granted = permission?.status === "granted";
  const status: LocationStatus = !permission ? "undetermined"
    : granted && (!permission.servicesEnabled || (watchFailed && !position)) ? "unavailable"
      : permission.status;
  return {
    status,
    /**
     * False once the user must change the permission in Settings. Browsers
     * never re-prompt after a block, but expo-location's web module always
     * reports true, so a denial on web is treated as final.
     */
    canAskAgain: Platform.OS === "web" && status === "denied" ? false : permission?.canAskAgain ?? true,
    location: status === "granted" ? position : null,
    request,
  };
}

import { useIsFocused, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from "react-native";

import { API_URL } from "@/api/client";
import { fetchBuildings, fetchDining, type ApiBuilding, type ApiDiningLocation } from "@/api/places";
import { colors } from "@/constants/colors";
import { MapView } from "@/components/MapView";
import type { MapSelection } from "@/map/types";
import type { WalkingRoute } from "@/map/walking-route";
import {
  arrivalMap,
  getRouteData,
  pointParams,
  ROUTING_UNAVAILABLE,
  type RouteOptions,
  type StartPoint,
} from "@/map/walking-route-data";
import BuildingInput from "./BuildingInput";
import { COLORS } from "./MapPlaceholder";

const noop = () => {};

type CampusPoint = { name: string; center: StartPoint };

function matchName<T extends { name: string }>(items: T[], query: string) {
  const wanted = query.trim().toLowerCase();
  if (!wanted) return undefined;
  return items.find((item) => item.name.toLowerCase() === wanted)
    ?? items.find((item) => {
      const name = item.name.toLowerCase();
      return name.includes(wanted) || wanted.includes(name);
    });
}

function campusPoints(buildings: ApiBuilding[], dining: ApiDiningLocation[]): CampusPoint[] {
  return [
    ...buildings.flatMap((building) =>
      building.latitude == null || building.longitude == null ? []
        : [{ name: building.name, center: [building.longitude, building.latitude] as StartPoint }]),
    ...dining.map((place) => ({
      name: place.name,
      center: [place.longitude, place.latitude] as StartPoint,
    })),
  ];
}

function pointFocus(name: string, center: StartPoint): MapSelection {
  const [longitude, latitude] = center;
  return {
    building: { id: name, name, center },
    entrances: { type: "FeatureCollection", features: [] },
    bounds: [longitude, latitude, longitude, latitude],
    source: {},
  };
}

export default function RoutePlannerScreen() {
  const focused = useIsFocused();
  const params = useLocalSearchParams<{ to?: string | string[] }>();
  const requestedDestination = Array.isArray(params.to) ? params.to[0] : params.to;
  const [from, setFrom] = useState("");
  const [to, setTo] = useState(requestedDestination ?? "");
  const [indoorOnly, setIndoorOnly] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [options, setOptions] = useState<RouteOptions | null>(null);
  const [catalogReady, setCatalogReady] = useState(false);
  const [points, setPoints] = useState<CampusPoint[]>([]);
  const [route, setRoute] = useState<WalkingRoute | null>(null);
  const [routing, setRouting] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [mapError, setMapError] = useState<string | null>(null);

  useEffect(() => {
    if (requestedDestination) setTo(requestedDestination);
  }, [requestedDestination]);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.all([
      getRouteData<RouteOptions>(`${API_URL}/map/pilot-route/options`, controller).catch(() => null),
      fetchBuildings(controller.signal).catch(() => [] as ApiBuilding[]),
      fetchDining(controller.signal).catch(() => [] as ApiDiningLocation[]),
    ]).then(([available, buildings, dining]) => {
      if (controller.signal.aborted) return;
      setOptions(available);
      setPoints(campusPoints(buildings, dining));
      setCatalogReady(true);
    });
    return () => controller.abort();
  }, [attempt]);

  const destination = options ? matchName(options.destinations, to) : undefined;
  const place = matchName(points, to);
  const focus = useMemo(() => {
    if (options && destination) return arrivalMap(options, destination, indoorOnly);
    if (place) return pointFocus(place.name, place.center);
    return null;
  }, [options, destination, indoorOnly, place]);

  useEffect(() => {
    if (!to.trim()) {
      setRoute(null);
      setRouteError(null);
      setRouting(false);
      return;
    }
    const controller = new AbortController();
    let disposed = false;
    setRouting(true);
    setRouteError(null);

    async function load() {
      try {
        if (!catalogReady || disposed) return;
        const target = options ? matchName(options.destinations, to) : undefined;
        const buildingId = target?.building_id;
        if (!options || !buildingId) {
          setRoute(null);
          setRouteError(options ? `No walking route is mapped to ${to.trim()}.` : ROUTING_UNAVAILABLE);
          return;
        }
        const namedStart = from.trim()
          ? matchName(options.destinations.filter((item) => item.kind === "building"), from)
          : undefined;
        if (from.trim() && namedStart?.kind !== "building" && !matchName(points, from)) {
          setRoute(null);
          setRouteError(`No mapped start for ${from.trim()}.`);
          return;
        }
        const originCenter = namedStart?.kind === "building" ? namedStart.center : matchName(points, from)?.center;
        let start = options.start;
        if (originCenter) {
          try {
            const snapped = await getRouteData<{ coordinates: StartPoint }>(
              `${API_URL}/map/pilot-route/snap?${new URLSearchParams(pointParams(originCenter))}`,
              controller,
            );
            start = snapped.coordinates;
          } catch (failure) {
            if (controller.signal.aborted || disposed) return;
            if (failure instanceof Error && failure.name === "AbortError") return;
            start = originCenter;
          }
        }
        if (!start) {
          setRoute(null);
          setRouteError(ROUTING_UNAVAILABLE);
          return;
        }
        const tunnel = indoorOnly
          ? options.tunnel_entrances.find((portal) => portal.building_id === buildingId)
          : undefined;
        if (indoorOnly && !tunnel) {
          setRoute(null);
          setRouteError("No mapped tunnel entrance for this destination.");
          return;
        }
        const query = new URLSearchParams({
          ...pointParams(start),
          ...(tunnel ? { to_tunnel_entrance_id: tunnel.id } : { to_building_id: buildingId }),
        });
        const result = await getRouteData<WalkingRoute>(`${API_URL}/map/pilot-route/from-point?${query}`, controller);
        if (!disposed) setRoute(result);
      } catch (failure) {
        if (disposed || controller.signal.aborted) return;
        setRoute(null);
        setRouteError(failure instanceof Error && failure.name !== "AbortError" ? failure.message : ROUTING_UNAVAILABLE);
      } finally {
        if (!disposed) setRouting(false);
      }
    }

    void load();
    return () => {
      disposed = true;
      controller.abort();
    };
  }, [to, from, indoorOnly, options, points, catalogReady, attempt]);

  const status = routing
    ? "Finding the walking route…"
    : route
      ? `${route.distance_m < 1 ? "At the destination" : `${Math.round(route.distance_m)} m walking route`}`
      : routeError;

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView
        contentContainerStyle={styles.container}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.mapCard}>
          <View style={styles.map}>
            <MapView
              frame={null}
              route={route}
              destinationFocus={focus}
              arrivalEntranceId=""
              routeStart={route?.geometry.coordinates[0] ?? null}
              walkingPaths={null}
              routeStartDraggable={false}
              indoorRouting={indoorOnly}
              onMoveRouteStart={noop}
              userLocation={null}
              recenterRequest={0}
              active={focused}
              onApplied={noop}
              onInvalidated={noop}
              onSelect={noop}
              onError={setMapError}
            />
            {status ? (
              <View pointerEvents="none" style={styles.badge}>
                <Text style={styles.badgeText}>{status}</Text>
              </View>
            ) : null}
          </View>
          {mapError ? <Text accessibilityRole="alert" style={styles.mapError}>{mapError}</Text> : null}
        </View>

        <BuildingInput
          label="From"
          placeholder="Starting building"
          value={from}
          onChangeText={setFrom}
          tunnelOnly={indoorOnly}
        />
        <BuildingInput
          label="To"
          placeholder="Destination building"
          value={to}
          onChangeText={setTo}
          returnKeyType="done"
          tunnelOnly={indoorOnly}
        />

        <View style={styles.checkboxRow}>
          <Text style={styles.checkboxLabel}>Indoor routing only</Text>
          <Switch
            value={indoorOnly}
            onValueChange={setIndoorOnly}
            trackColor={{ true: COLORS.walking }}
            accessibilityLabel="Indoor routing only"
          />
        </View>

        <Pressable
          onPress={() => setAttempt((value) => value + 1)}
          disabled={!to.trim() || routing}
          accessibilityRole="button"
          accessibilityState={{ disabled: !to.trim() || routing, busy: routing }}
          style={({ pressed }) => [
            styles.button,
            (!to.trim() || routing) && styles.buttonDisabled,
            pressed && to.trim() && !routing && styles.buttonPressed,
          ]}
        >
          <Text style={[styles.buttonText, (!to.trim() || routing) && styles.buttonTextDisabled]}>
            {routing ? "Finding route…" : "Start route"}
          </Text>
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  container: { padding: 20, paddingBottom: 36, gap: 16 },
  mapCard: {
    alignSelf: "center",
    backgroundColor: colors.white,
    borderColor: COLORS.border,
    borderRadius: 12,
    borderWidth: 1,
    maxWidth: 480,
    overflow: "hidden",
    width: "100%",
  },
  map: { height: 320, backgroundColor: COLORS.surface },
  badge: {
    position: "absolute",
    top: 12,
    left: 12,
    backgroundColor: colors.white,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  badgeText: { color: "#292D38", fontSize: 12, fontWeight: "700" },
  mapError: { color: colors.red, fontSize: 12, padding: 10 },
  checkboxRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  checkboxLabel: { fontSize: 16, color: COLORS.text },
  button: {
    backgroundColor: COLORS.walking,
    borderRadius: 8,
    paddingVertical: 14,
    alignItems: "center",
  },
  buttonPressed: { opacity: 0.85 },
  buttonDisabled: { backgroundColor: "#E3E6EA" },
  buttonText: { color: "#fff", fontSize: 16, fontWeight: "600" },
  buttonTextDisabled: { color: COLORS.muted },
});

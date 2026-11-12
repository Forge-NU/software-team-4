import { useEffect, useMemo, useRef, useState } from "react";
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { MapView } from "@/components/MapView";
import { colors } from "@/constants/colors";
import type { Entrance } from "@/map/types";
import { mapApiUrl } from "@/map/useMapSession";
import {
  entranceLabel, INDOOR_CONNECTOR_COLOR, ROUTE_COLOR,
  ROUTE_FINISH_COLOR, SURFACE_APPROACH_COLOR, TUNNEL_COLOR, type WalkingRoute,
} from "@/map/walking-route";
import {
  arrivalMap, getRouteData, pointParams, ROUTING_UNAVAILABLE, type RouteOptions, type StartPoint,
} from "@/map/walking-route-data";

const noop = () => {};

function approachLabel(entrance: Entrance) {
  const { approach_type, building_ids } = entrance.properties;
  const approach = approach_type === "ramp" ? "Ramp" : approach_type === "steps" ? "Stairs" : "Approach unknown";
  return building_ids.length > 1 ? approach + " · Shared doorway" : approach;
}

export default function WalkingArrivalScreen({ destinationId, start, indoor, onBack }: {
  destinationId: string | undefined;
  start: StartPoint | null;
  indoor: boolean;
  onBack: () => void;
}) {
  const insets = useSafeAreaInsets();
  const base = mapApiUrl();
  const endpoint = base ? base + "/map/pilot-route" : null;
  const scroll = useRef<ScrollView>(null);
  const pending = useRef<AbortController | null>(null);
  const [options, setOptions] = useState<RouteOptions | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [chosen, setChosen] = useState<string | null>(null);
  const [closest, setClosest] = useState("");
  const [route, setRoute] = useState<WalkingRoute | null>(null);
  const [loading, setLoading] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [mapError, setMapError] = useState<string | null>(null);

  const destination = options?.destinations.find(({ id }) => id === destinationId);
  const selection = useMemo(() => options && destination ? arrivalMap(options, destination, indoor) : null,
    [options, destination, indoor]);
  const doors = selection?.entrances.features;
  const selected = chosen ?? closest;

  useEffect(() => {
    if (!endpoint || !start || !destinationId) return;
    const controller = new AbortController();
    let disposed = false;
    async function loadOptions(url: string, origin: StartPoint) {
      let available: RouteOptions;
      try {
        available = await getRouteData<RouteOptions>(url + "/options", controller);
      } catch {
        if (!disposed) setLoadError(true);
        return;
      }
      if (disposed) return;
      setOptions(available);
      const buildingId = available.destinations.find(({ id }) => id === destinationId)?.building_id;
      if (indoor || !buildingId || !available.building_maps[buildingId]) return;
      const params = new URLSearchParams({ ...pointParams(origin), building_id: buildingId });
      try {
        const result = await getRouteData<{ entrance_id: string }>(url + "/closest-entrance?" + params, controller);
        if (!disposed) setClosest(result.entrance_id);
      } catch {
        // The visitor can still select a door manually if a recommendation is unavailable.
      }
    }
    void loadOptions(endpoint, start);
    return () => { disposed = true; controller.abort(); };
  }, [endpoint, start, destinationId, indoor, attempt]);

  useEffect(() => () => { pending.current?.abort(); pending.current = null; }, []);

  function choose(entrance: Entrance) {
    if (loading) return;
    setChosen(entrance.properties.entrance_id);
    setRoute(null);
    setRouteError(null);
  }

  async function confirm() {
    if (!endpoint || !start || pending.current || !doors?.some(({ id }) => id === selected)) return;
    const controller = new AbortController();
    pending.current = controller;
    setLoading(true);
    setRouteError(null);
    const target = indoor ? "to_tunnel_entrance_id" : "to_building_entrance_id";
    const params = new URLSearchParams({ ...pointParams(start), [target]: selected });
    try {
      const result = await getRouteData<WalkingRoute>(endpoint + "/from-point?" + params, controller);
      if (pending.current === controller) {
        setRoute(result);
        scroll.current?.scrollTo({ y: 0, animated: true });
      }
    } catch (failure) {
      if (pending.current === controller) {
        setRouteError(!controller.signal.aborted && failure instanceof Error ? failure.message : ROUTING_UNAVAILABLE);
      }
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setLoading(false);
      }
    }
  }

  const canConfirm = !loading && Boolean(doors?.some(({ id }) => id === selected));

  return (
    <View style={styles.screen}>
      <View style={[styles.header, { paddingTop: insets.top + 6 }]}>
        <View style={styles.headerContent}>
          <Text accessibilityRole="header" style={styles.title}>Choose entrance</Text>
          {destination ? <Text style={styles.subtitle}>{destination.name}</Text> : null}
        </View>
      </View>
      <ScrollView ref={scroll} contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}>
        {selection && options ? (
          <View style={styles.mapCard}>
            <View style={styles.map}>
              <MapView frame={null} route={route} destinationFocus={selection}
                arrivalEntranceId={chosen ?? ""}
                routeStart={route?.geometry.coordinates[0] ?? null} walkingPaths={options.walking_paths}
                routeStartDraggable={false} indoorRouting={indoor} onMoveRouteStart={noop}
                userLocation={null} recenterRequest={0} active
                onApplied={noop} onInvalidated={noop} onSelect={choose} onError={setMapError} />
              <View pointerEvents="none" style={styles.badge} accessibilityLiveRegion="polite">
                {route ? <Text style={styles.badgeText} testID="walking-route-result">
                  {route.distance_m === 0 ? "At arrival entrance" : `${route.distance_m.toFixed(2)} m · ${indoor ? "tunnel route" : "walking route"}`}
                </Text> : <Text style={styles.badgeText} testID="destination-map-focus">{selection.building.name}</Text>}
              </View>
            </View>
            {mapError ? <Text accessibilityRole="alert" style={styles.caption}>{mapError}</Text> : null}
            <Text style={styles.credit}>
              <Text accessibilityRole="link" onPress={() => void Linking.openURL("https://openfreemap.org/")}>© OpenFreeMap</Text>
              {" · "}<Text accessibilityRole="link" onPress={() => void Linking.openURL("https://openmaptiles.org/")}>OpenMapTiles</Text>
              {" · "}<Text accessibilityRole="link" onPress={() => void Linking.openURL("https://www.openstreetmap.org/copyright")}>OpenStreetMap contributors</Text>
            </Text>
          </View>
        ) : null}
        <View style={styles.panel}>
          <View style={styles.panelHeading}>
            <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onBack} style={styles.back}>
              <Text style={styles.backText}>‹ Back</Text>
            </Pressable>
            <Text accessibilityRole="header" style={styles.sectionTitle}>{indoor ? "Tunnel entrances" : "Outdoor entrances"}</Text>
          </View>
          {!start || !destinationId || !endpoint || (options && !destination) ? (
            <Text accessibilityRole="alert" style={styles.caption}>Go back to choose a destination and start point.</Text>
          ) : loadError ? <>
            <Text accessibilityRole="alert" style={styles.caption}>{ROUTING_UNAVAILABLE}</Text>
            <Pressable accessibilityRole="button" onPress={() => { setLoadError(false); setAttempt((value) => value + 1); }}
              style={styles.primary}>
              <Text style={styles.primaryText}>Retry</Text>
            </Pressable>
          </> : !options ? (
            <Text accessibilityLiveRegion="polite" style={styles.caption}>Loading entrances…</Text>
          ) : doors?.length ? <>
              <View accessibilityRole="radiogroup" accessibilityLabel="Arrival entrance" style={styles.choices}>
                {doors.map((door) => {
                  const id = door.properties.entrance_id;
                  const checked = selected === id;
                  return (
                    <Pressable key={id} accessibilityRole="radio" aria-checked={checked}
                      accessibilityState={{ checked, disabled: loading }} disabled={loading} onPress={() => choose(door)}
                      style={[styles.choice, id === closest && styles.closest, checked && styles.selected]}>
                      <View aria-hidden style={[styles.radio, checked && styles.radioChecked]} />
                      <View style={styles.choiceText}>
                        <Text style={styles.choiceName}>{entranceLabel(door.properties.name)}</Text>
                        {!indoor ? <Text style={styles.caption}>{approachLabel(door)}</Text> : null}
                        {id === closest ? <Text style={styles.closestText}>Closest by walking distance</Text> : null}
                      </View>
                    </Pressable>
                  );
                })}
              </View>
              {!route ? (
                <Pressable accessibilityRole="button" disabled={!canConfirm}
                  accessibilityState={{ disabled: !canConfirm, busy: loading }} onPress={() => void confirm()}
                  style={[styles.primary, !canConfirm && styles.disabled]}>
                  <Text style={styles.primaryText}>{loading ? "Finding route…" : "Confirm entrance"}</Text>
                </Pressable>
              ) : route.from_tunnel_entrance && route.to_tunnel_entrance ? (
                <View style={styles.choices}>
                  <Text style={styles.caption}>{route.from_tunnel_entrance.name} → {route.to_tunnel_entrance.name}</Text>
                  <Text style={styles.caption}>
                    <Text style={{ color: SURFACE_APPROACH_COLOR }}>● Surface approach</Text>{"  "}
                    <Text style={{ color: INDOOR_CONNECTOR_COLOR }}>– – Approximate indoor connector</Text>{"  "}
                    <Text style={{ color: TUNNEL_COLOR }}>● Tunnel</Text>
                  </Text>
                </View>
              ) : <Text style={styles.caption}><Text style={{ color: ROUTE_FINISH_COLOR }}>● Finish</Text>{"  ·  Accessibility unverified"}</Text>}
              {routeError ? <Text accessibilityRole="alert" style={styles.caption}>{routeError}</Text> : null}
          </> : <Text style={styles.caption}>
            {indoor ? "No mapped tunnel entrances for this destination." : "No mapped outdoor entrances for this destination."}
          </Text>}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#F5F6F8" },
  header: { backgroundColor: colors.red },
  headerContent: { width: "100%", maxWidth: 672, alignSelf: "center", paddingHorizontal: 16, paddingBottom: 10 },
  title: { color: colors.white, fontSize: 21, fontWeight: "700" },
  subtitle: { color: colors.white, fontSize: 13, marginTop: 2 },
  content: { width: "100%", maxWidth: 672, alignSelf: "center", gap: 12, padding: 16 },
  mapCard: { backgroundColor: colors.white, borderRadius: 12, overflow: "hidden" },
  map: { height: 320, backgroundColor: "#EEF1F4" },
  badge: { position: "absolute", top: 12, left: 12, backgroundColor: colors.white, borderRadius: 8, paddingVertical: 7, paddingHorizontal: 10 },
  badgeText: { color: "#163C67", fontSize: 13, fontWeight: "700" },
  credit: { color: "#58616B", fontSize: 10, paddingHorizontal: 12, paddingVertical: 6 },
  panel: { backgroundColor: colors.white, padding: 14, gap: 10, borderRadius: 12 },
  panelHeading: { marginTop: -8 },
  back: { alignSelf: "flex-start", minHeight: 44, minWidth: 60, justifyContent: "center" },
  backText: { color: ROUTE_COLOR, fontSize: 14, fontWeight: "700" },
  sectionTitle: { color: "#292D38", fontSize: 16, fontWeight: "700" },
  choices: { gap: 6 },
  choice: { borderWidth: 1, borderColor: "#D6DCE5", borderRadius: 8, minHeight: 48, paddingHorizontal: 10,
    paddingVertical: 7, flexDirection: "row", alignItems: "center", gap: 10 },
  choiceText: { flex: 1, gap: 2 },
  choiceName: { color: "#292D38", fontSize: 13, fontWeight: "700" },
  closest: { backgroundColor: "#EBF7EE", borderColor: "#8AC59C" },
  selected: { borderColor: ROUTE_COLOR },
  closestText: { color: "#19743D", fontSize: 11, fontWeight: "700" },
  radio: { width: 16, height: 16, borderRadius: 8, borderWidth: 1, borderColor: "#6D7484" },
  radioChecked: { borderColor: ROUTE_COLOR, borderWidth: 5 },
  caption: { color: "#454B5A", fontSize: 12, lineHeight: 17 },
  primary: { backgroundColor: ROUTE_COLOR, borderRadius: 8, minHeight: 44, alignItems: "center", justifyContent: "center", paddingHorizontal: 12 },
  disabled: { opacity: 0.55 },
  primaryText: { color: colors.white, fontSize: 13, fontWeight: "700" },
});

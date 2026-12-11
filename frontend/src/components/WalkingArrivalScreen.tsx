import { useUserLocation } from "@/map/useUserLocation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { MapView } from "@/components/MapView";
import AvoidStepsToggle from "@/components/AvoidStepsToggle";
import { colors } from "@/constants/colors";
import type { Entrance } from "@/map/types";
import { mapApiUrl } from "@/map/useMapSession";
import {
  entranceLabel, INDOOR_CONNECTOR_COLOR, ROUTE_COLOR,
  ROUTE_FINISH_COLOR, SURFACE_APPROACH_COLOR, TUNNEL_COLOR, type WalkingRoute,
} from "@/map/walking-route";
import { routeLabelData } from "@/map/route-labels";
import {
  arrivalMap, getRouteData, pointParams, routeUrl, snapStart, ROUTING_UNAVAILABLE, type RouteOptions, type StartPoint,
} from "@/map/walking-route-data";

const noop = () => {};

function approachLabel(entrance: Entrance) {
  const { approach_type, building_ids, portal_access } = entrance.properties;
  const kind = approach_type === "tunnel" ? portal_access : approach_type;
  const approach = kind === "ramp" ? "Ramp" : kind === "steps" || kind === "stair case" ? "Stairs"
    : kind === "elevator" ? "Elevator" : kind === "level" ? "Level approach" : "Approach unknown";
  return building_ids.length > 1 ? approach + " · Shared doorway" : approach;
}

export default function WalkingArrivalScreen({ destinationId, start, indoor, avoidSteps, onChangeAvoidSteps, onBack }: {
  destinationId: string | undefined;
  start: StartPoint | null;
  indoor: boolean;
  avoidSteps: boolean;
  onChangeAvoidSteps: (enabled: boolean) => void;
  onBack: () => void;
}) {
  const { location: liveLocation } = useUserLocation();
  const insets = useSafeAreaInsets();
  const base = mapApiUrl();
  const scroll = useRef<ScrollView>(null);
  const pending = useRef<AbortController | null>(null);
  const [options, setOptions] = useState<RouteOptions | null>(null);
  const [origin, setOrigin] = useState<StartPoint | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [snapError, setSnapError] = useState<string | null>(null);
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
  const routeLabels = useMemo(() => {
    const building = selection?.building;
    const point = building
      ? { id: building.id, name: building.name, longitude: building.center[0], latitude: building.center[1] }
      : null;
    return routeLabelData(options?.catalog ?? [], point, route);
  }, [options, route, selection]);
  const doors = selection?.entrances.features;
  const selected = chosen ?? closest;

  useEffect(() => {
    if (base === null || !start || !destinationId) return;
    const controller = new AbortController();
    // A snap rejection must not abort the entrance list. getRouteData aborts its own controller on timeout.
    const snapController = new AbortController();
    controller.signal.addEventListener("abort", () => snapController.abort());
    let disposed = false;
    async function loadOptions(url: string, requested: StartPoint) {
      const snapTask = snapStart(url, requested, avoidSteps, snapController);
      void snapTask.catch(() => undefined);
      let available: RouteOptions;
      try {
        available = await getRouteData<RouteOptions>(routeUrl(url, "options", avoidSteps), controller);
      } catch (failure) {
        snapController.abort();
        if (!disposed) setLoadError(!controller.signal.aborted && failure instanceof Error
          ? failure.message : ROUTING_UNAVAILABLE);
        return;
      }
      if (disposed) return;
      setOptions(available);
      setLoadError(null);

      let snapped: StartPoint;
      try {
        snapped = await snapTask;
      } catch (failure) {
        if (!disposed && !snapController.signal.aborted) {
          setSnapError(failure instanceof Error ? failure.message : ROUTING_UNAVAILABLE);
        }
        return;
      }
      if (disposed) return;
      setOrigin(snapped);
      setSnapError(null);
      const buildingId = available.destinations.find(({ id }) => id === destinationId)?.building_id;
      if (indoor || !buildingId || !available.building_maps[buildingId]) return;
      const params = { ...pointParams(snapped), building_id: buildingId };
      try {
        const result = await getRouteData<{ entrance_id: string }>(
          routeUrl(url, "closest-entrance", avoidSteps, params), controller,
        );
        if (!disposed && available.building_maps[buildingId].entrances.features.some(
          ({ properties }) => properties.entrance_id === result.entrance_id,
        )) setClosest(result.entrance_id);
      } catch {
        // The visitor can still select a door manually if a recommendation is unavailable.
      }
    }
    setOrigin(null);
    setSnapError(null);
    setClosest("");
    void loadOptions(base, start);
    return () => { disposed = true; controller.abort(); };
  }, [base, start, destinationId, indoor, avoidSteps, attempt]);

  useEffect(() => () => { pending.current?.abort(); pending.current = null; }, []);

  function choose(entrance: Entrance) {
    if (loading) return;
    setChosen(entrance.properties.entrance_id);
    setRoute(null);
    setRouteError(null);
  }

  async function confirm() {
    if (base === null || !origin || pending.current || !canConfirm) return;
    const controller = new AbortController();
    pending.current = controller;
    setLoading(true);
    setRouteError(null);
    const target = indoor ? "to_tunnel_entrance_id" : "to_building_entrance_id";
    const params = { ...pointParams(origin), [target]: selected };
    try {
      const result = await getRouteData<WalkingRoute>(routeUrl(base, "from-point", avoidSteps, params), controller);
      if (avoidSteps && result.step_paths?.length !== 0) {
        throw new Error("Could not confirm that this route avoids mapped stairs. Try another entrance.");
      }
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

  const canConfirm = !loading && Boolean(origin && doors?.some(({ properties }) => properties.entrance_id === selected));

  return (
    <View style={styles.screen}>
      <View style={[styles.header, { paddingTop: insets.top + 6 }]}>
        <View style={styles.headerContent}>
          <Text accessibilityRole="header" style={styles.title}>Choose entrance</Text>
          {destination ? <Text style={styles.subtitle}>{destination.name}</Text> : null}
        </View>
      </View>
      <ScrollView ref={scroll} contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}>
        <AvoidStepsToggle value={avoidSteps} onChange={onChangeAvoidSteps} />
        {selection && options ? (
          <View style={styles.mapCard}>
            <View style={styles.map}>
              <MapView frame={null} route={route} destinationFocus={selection} routeLabels={routeLabels}
                arrivalEntranceId={selected}
                routeStart={route?.geometry.coordinates[0] ?? null} walkingPaths={options.walking_paths}
                routeStartDraggable={false} indoorRouting={indoor} onMoveRouteStart={noop}
                userLocation={liveLocation} recenterRequest={0} active
                onApplied={noop} onInvalidated={noop} onSelect={choose} onError={setMapError} />
              <View pointerEvents="none" style={styles.badge} accessibilityLiveRegion="polite">
                {route ? <Text style={styles.badgeText} testID="walking-route-result">
                  {route.distance_m === 0 ? "At arrival entrance" : `${route.distance_m.toFixed(2)} m · ${indoor ? "tunnel route" : "walking route"}`}
                </Text> : <Text style={styles.badgeText} testID="destination-map-focus">{selection.building.name}</Text>}
              </View>
            </View>
            {route ? <Text style={styles.routeSummary} testID="walking-route-access" accessibilityLiveRegion="polite">
              {route.step_paths?.length ? "Includes mapped stairs" : route.step_paths ? "No mapped stairs on this route" : "Stair information unavailable"}
              {route.uses_elevator ? " · Uses an elevator" : ""}{" · Accessibility unverified"}
            </Text> : null}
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
          {!start || !destinationId || base === null ? (
            <Text accessibilityRole="alert" style={styles.caption}>Go back to choose a destination and start point.</Text>
          ) : options && !destination ? (
            <Text accessibilityRole="alert" style={styles.caption}>
              No matching entrance for this destination. Change the filter or go back to choose another destination.
            </Text>
          ) : loadError ? <>
            <Text accessibilityRole="alert" style={styles.caption}>{loadError}</Text>
            <Pressable accessibilityRole="button" onPress={() => { setLoadError(null); setAttempt((value) => value + 1); }}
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
                        <Text style={styles.caption}>{approachLabel(door)}</Text>
                        {id === closest ? <Text style={styles.closestText}>Closest by walking distance</Text> : null}
                      </View>
                    </Pressable>
                  );
                })}
              </View>
              {!route ? (
                <>
                  {snapError ? <Text accessibilityRole="alert" style={styles.caption}>{snapError}</Text> : null}
                  <Pressable accessibilityRole="button" disabled={!canConfirm}
                    accessibilityState={{ disabled: !canConfirm, busy: loading }} onPress={() => void confirm()}
                    style={[styles.primary, !canConfirm && styles.disabled]}>
                    <Text style={styles.primaryText}>{loading ? "Finding route…" : "Confirm entrance"}</Text>
                  </Pressable>
                </>
              ) : route.to_tunnel_entrance ? (
                <View style={styles.choices}>
                  <Text style={styles.caption}>
                    {route.from_tunnel_entrance && route.from_tunnel_entrance.id !== route.to_tunnel_entrance.id
                      ? `${route.from_tunnel_entrance.name} → ${route.to_tunnel_entrance.name}`
                      : route.to_tunnel_entrance.name}
                  </Text>
                  <Text style={styles.caption}>
                    <Text style={{ color: SURFACE_APPROACH_COLOR }}>● Surface approach</Text>{"  "}
                    <Text style={{ color: INDOOR_CONNECTOR_COLOR }}>– – Approximate indoor connector</Text>
                    {route.segments?.some(({ kind }) => kind === "tunnel") ? (
                      <Text style={{ color: TUNNEL_COLOR }}>{"  "}● Tunnel</Text>
                    ) : null}
                  </Text>
                </View>
              ) : <Text style={[styles.caption, { color: ROUTE_FINISH_COLOR }]}>● Finish</Text>}
              {routeError ? <Text accessibilityRole="alert" style={styles.caption}>{routeError}</Text> : null}
          </> : <Text style={styles.caption}>
            {avoidSteps ? `No matching ${indoor ? "tunnel" : "outdoor"} entrances with Avoid steps on.`
              : indoor ? "No mapped tunnel entrances for this destination." : "No mapped outdoor entrances for this destination."}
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
  routeSummary: { color: "#163C67", fontSize: 13, lineHeight: 18, fontWeight: "600", paddingHorizontal: 12, paddingTop: 10 },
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

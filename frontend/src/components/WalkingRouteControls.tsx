import { router } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { ROUTE_COLOR, ROUTE_FINISH_COLOR } from "@/map/walking-route";
import { getRouteData, pointParams, ROUTING_UNAVAILABLE, type RouteOptions, type RouteStartState } from "@/map/walking-route-data";

export default function WalkingRouteControls({ apiBase, origin, setOrigin, startError }: {
  apiBase: string | null;
  origin: RouteStartState;
  setOrigin: Dispatch<SetStateAction<RouteStartState>>;
  startError: string | null;
}) {
  const [options, setOptions] = useState<RouteOptions | null>(null);
  const [destinationId, setDestinationId] = useState("");
  const [indoor, setIndoor] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [listError, setListError] = useState(false);
  const [listAttempt, setListAttempt] = useState(0);
  const { start, snapping } = origin;

  useEffect(() => {
    if (!apiBase) return;
    const controller = new AbortController();
    let disposed = false;
    void getRouteData<RouteOptions>(apiBase + "/map/pilot-route/options", controller).then((available) => {
      if (disposed) return;
      setOptions(available);
      setOrigin((current) => ({
        ...current, start: current.start ?? available.start, walkingPaths: available.walking_paths,
      }));
      setListError(!available.start);
    }).catch(() => { if (!disposed) setListError(true); });
    return () => { disposed = true; controller.abort(); };
  }, [apiBase, listAttempt, setOrigin]);

  if (!apiBase) return null;
  const destination = options?.destinations.find(({ id }) => id === destinationId);
  const canContinue = Boolean(start && destination && !snapping);

  function chooseEntrance() {
    if (!start || !destination || snapping) return;
    setExpanded(false);
    router.push({
      pathname: "/walking-arrival",
      params: { ...pointParams(start), destination: destination.id, mode: indoor ? "indoor" : "outdoor" },
    });
  }

  return (
    <View style={styles.panel}>
      <Text accessibilityRole="header" style={styles.title}>Walking route</Text>
      {listError ? <>
        <Text accessibilityRole="alert" style={styles.caption}>{ROUTING_UNAVAILABLE}</Text>
        <Pressable accessibilityRole="button" onPress={() => { setListError(false); setOptions(null); setListAttempt((value) => value + 1); }}>
          <Text style={styles.action}>Retry</Text>
        </Pressable>
      </> : !options ? <Text style={styles.caption}>Loading route options…</Text> : <>
        <Text style={styles.caption}>{snapping ? "Finding the closest walking path…" : "Drag the start pin onto a walking path."}</Text>
        {startError ? <Text accessibilityRole="alert" style={styles.caption}>{startError}</Text> : null}
        <View>
          <Pressable accessibilityRole="button" accessibilityLabel="Arrive at"
            accessibilityState={{ expanded }} onPress={() => setExpanded(!expanded)} style={styles.picker}>
            <SymbolView name={{ ios: "mappin.circle.fill", android: "location_on", web: "location_on" }}
              tintColor={ROUTE_FINISH_COLOR} size={20} />
            <View style={styles.pickerText}>
              <Text style={styles.fieldLabel}>Arrive at</Text>
              <Text style={[styles.choiceLabel, !destination && styles.detail]}>{destination?.name ?? "Choose a building or place"}</Text>
            </View>
            <Text style={styles.fieldLabel}>{expanded ? "▴" : "▾"}</Text>
          </Pressable>
          {expanded ? <View style={styles.options}>
            {options.destinations.map((item) => (
              <Pressable key={item.id} accessibilityRole="button" accessibilityState={{ selected: item.id === destinationId }}
                onPress={() => { setDestinationId(item.id); setExpanded(false); }}
                style={[styles.option, item.id === destinationId && styles.selected]}>
                <Text style={styles.choiceLabel}>{item.name}</Text>
                <Text style={styles.detail}>{item.kind === "building" ? "Building" :
                  "Inside " + (options.destinations.find(({ id }) => id === item.building_id)?.name ?? item.building_id)}</Text>
              </Pressable>
            ))}
          </View> : null}
        </View>
        <View accessibilityRole="radiogroup" accessibilityLabel="Routing mode" style={styles.mode}>
          {([false, true] as const).map((enabled) => (
            <Pressable key={String(enabled)} accessibilityRole="radio"
              aria-checked={enabled === indoor} accessibilityState={{ checked: enabled === indoor }}
              style={[styles.modeButton, enabled === indoor && styles.modeSelected]} onPress={() => setIndoor(enabled)}>
              <Text style={[styles.choiceLabel, enabled === indoor && styles.modeSelectedText]}>{enabled ? "Indoor" : "Outdoor"}</Text>
            </Pressable>
          ))}
        </View>
        <Pressable accessibilityRole="button" disabled={!canContinue} accessibilityState={{ disabled: !canContinue }}
          onPress={chooseEntrance} style={[styles.show, !canContinue && styles.dimmed]}>
          <Text style={styles.showText}>Choose entrance</Text>
        </Pressable>
      </>}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { borderTopColor: "#EDF0F4", borderTopWidth: 1, gap: 8, paddingHorizontal: 16, paddingVertical: 14 },
  title: { color: "#292D38", fontSize: 16, fontWeight: "700" },
  mode: { flexDirection: "row", gap: 3, backgroundColor: "#EFF2F6", borderRadius: 9, padding: 3 },
  modeButton: { flex: 1, minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: 7 },
  modeSelected: { backgroundColor: "#FFFFFF", borderWidth: 1, borderColor: "#C7D7EB" },
  modeSelectedText: { color: ROUTE_COLOR, fontWeight: "700" },
  fieldLabel: { color: "#454B5A", fontSize: 11, fontWeight: "700" },
  picker: { alignItems: "center", borderColor: "#D6DCE5", borderRadius: 8, borderWidth: 1,
    flexDirection: "row", gap: 8, minHeight: 50, paddingHorizontal: 10, paddingVertical: 6 },
  pickerText: { flex: 1, gap: 2 },
  choiceLabel: { color: "#292D38", fontSize: 13, fontWeight: "600" },
  detail: { color: "#626D7D", fontSize: 11, lineHeight: 15 },
  options: { borderColor: "#D6DCE5", borderRadius: 8, borderWidth: 1, marginTop: 4, overflow: "hidden" },
  option: { justifyContent: "center", minHeight: 44, paddingHorizontal: 10, paddingVertical: 6 },
  selected: { backgroundColor: "#EAF3FF" },
  show: { alignSelf: "flex-start", backgroundColor: ROUTE_COLOR, borderRadius: 8, justifyContent: "center", minHeight: 44, paddingHorizontal: 14 },
  dimmed: { opacity: 0.55 },
  showText: { color: "#FFFFFF", fontSize: 13, fontWeight: "700" },
  action: { color: ROUTE_COLOR, fontSize: 13, fontWeight: "700", paddingVertical: 9 },
  caption: { color: "#454B5A", fontSize: 12, lineHeight: 18 },
});

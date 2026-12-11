import { router, useLocalSearchParams } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";

import { ROUTE_COLOR, ROUTE_FINISH_COLOR } from "@/map/walking-route";
import { destinationForName, pointParams, ROUTING_UNAVAILABLE, type Destination } from "@/map/walking-route-data";
import type { useWalkingStart } from "@/map/useWalkingStart";
import { useAvoidSteps } from "@/state/walking";
import AvoidStepsToggle from "./AvoidStepsToggle";

export default function WalkingRouteControls({ walking, onDestinationChange }: {
  walking: ReturnType<typeof useWalkingStart>;
  onDestinationChange?: (destination: Destination | null) => void;
}) {
  const params = useLocalSearchParams<{ to?: string | string[]; destination?: string | string[] }>();
  const requestedTo = (Array.isArray(params.to) ? params.to[0] : params.to)?.trim() ?? "";
  const requestedDestination = (Array.isArray(params.destination) ? params.destination[0] : params.destination)?.trim() ?? "";
  const [avoidSteps, setAvoidSteps] = useAvoidSteps();
  const [destinationId, setDestinationId] = useState("");
  const [unmatched, setUnmatched] = useState<string | null>(null);
  const [indoor, setIndoor] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState("");
  const appliedTo = useRef("");
  const { start, snapping, options, error } = walking.planner ?? {};
  useEffect(() => {
    const token = requestedDestination || requestedTo;
    if (!token || !options || appliedTo.current === token) return;
    appliedTo.current = token;
    const byId = requestedDestination
      ? options.destinations.find((item) => item.id === requestedDestination)
        ?? options.destinations.find((item) => item.kind === "building" && item.building_id === requestedDestination)
      : undefined;
    const match = byId ?? destinationForName(options.destinations, requestedTo);
    setUnmatched(match ? null : requestedTo || requestedDestination);
    if (match) setDestinationId(match.id);
  }, [requestedTo, requestedDestination, options]);
  const destination = options?.destinations.find(({ id }) => id === destinationId);
  useEffect(() => {
    onDestinationChange?.(destination ?? null);
  }, [destination, onDestinationChange]);
  const results = expanded ? options?.destinations.filter((item) =>
    item.name.toLowerCase().includes(query.trim().toLowerCase())) ?? [] : [];
  const canContinue = Boolean(start && destination && !snapping && !error);

  function chooseEntrance() {
    if (!start || !destination || !canContinue) return;
    setExpanded(false);
    router.push({
      pathname: "/walking-arrival",
      params: { ...pointParams(start), destination: destination.id, mode: indoor ? "indoor" : "outdoor",
        avoid_steps: String(avoidSteps) },
    });
  }

  return (
    <View style={styles.panel}>
      <Text accessibilityRole="header" style={styles.title}>Walking route</Text>
      <AvoidStepsToggle value={avoidSteps} onChange={setAvoidSteps} />
      {walking.failed ? <>
        <Text accessibilityRole="alert" style={styles.caption}>{ROUTING_UNAVAILABLE}</Text>
        <Pressable accessibilityRole="button" onPress={walking.retry}>
          <Text style={styles.action}>Retry</Text>
        </Pressable>
      </> : !options ? <Text style={styles.caption}>Loading route options…</Text> : <>
        <Text style={styles.caption}>{snapping ? "Finding the closest walking path…" : "Drag the start pin onto a walking path."}</Text>
        {error ? <Text accessibilityRole="alert" style={styles.caption}>{error}</Text> : null}
        {destinationId && !destination ? <Text accessibilityRole="alert" style={styles.caption}>
          This destination has no matching entrance. Choose another destination or change the filter.
        </Text> : null}
        {unmatched ? <Text accessibilityRole="alert" style={styles.caption}>
          No destination matches {unmatched}.
        </Text> : null}
        <View>
          <Pressable accessibilityRole="button" accessibilityLabel="Arrive at"
            accessibilityState={{ expanded }} onPress={() => { setExpanded(!expanded); setQuery(""); }} style={styles.picker}>
            <SymbolView name={{ ios: "mappin.circle.fill", android: "location_on", web: "location_on" }}
              tintColor={ROUTE_FINISH_COLOR} size={20} />
            <View style={styles.pickerText}>
              <Text style={styles.fieldLabel}>Arrive at</Text>
              <Text style={[styles.choiceLabel, !destination && styles.detail]}>{destination?.name ?? "Choose a building or place"}</Text>
            </View>
            <Text style={styles.fieldLabel}>{expanded ? "▴" : "▾"}</Text>
          </Pressable>
          {expanded ? <View style={styles.options}>
            <TextInput accessibilityLabel="Search destinations" value={query} onChangeText={setQuery}
              placeholder="Search buildings and places" placeholderTextColor="#626D7D"
              style={styles.search} autoCorrect={false} />
            <ScrollView keyboardShouldPersistTaps="handled" nestedScrollEnabled style={styles.results}>
            {results.length === 0 ? <Text style={[styles.caption, styles.option]}>No matching destinations.</Text> : null}
            {results.map((item) => (
              <Pressable key={item.id} accessibilityRole="button" accessibilityState={{ selected: item.id === destinationId }}
                onPress={() => { setDestinationId(item.id); setUnmatched(null); setExpanded(false); }}
                style={[styles.option, item.id === destinationId && styles.selected]}>
                <Text style={styles.choiceLabel}>{item.name}</Text>
                <Text style={styles.detail}>{item.kind === "building" ? "Building" :
                  "Inside " + (options.destinations.find(({ id }) => id === item.building_id)?.name ?? item.building_id)}</Text>
              </Pressable>
            ))}
            </ScrollView>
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
  search: { minHeight: 44, paddingHorizontal: 10, fontSize: 16, color: "#292D38",
    borderBottomWidth: 1, borderBottomColor: "#D6DCE5" },
  results: { maxHeight: 212 },
  option: { justifyContent: "center", minHeight: 44, paddingHorizontal: 10, paddingVertical: 6 },
  selected: { backgroundColor: "#EAF3FF" },
  show: { alignItems: "center", backgroundColor: ROUTE_COLOR, borderRadius: 8, justifyContent: "center", minHeight: 44, paddingHorizontal: 14 },
  dimmed: { opacity: 0.55 },
  showText: { color: "#FFFFFF", fontSize: 13, fontWeight: "700" },
  action: { color: ROUTE_COLOR, fontSize: 13, fontWeight: "700", paddingVertical: 9 },
  caption: { color: "#454B5A", fontSize: 12, lineHeight: 18 },
});

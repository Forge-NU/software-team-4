import { SymbolView } from "expo-symbols";
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import type { MapSelection } from "@/map/types";
import { entranceLabel, ROUTE_COLOR, ROUTE_FINISH_COLOR, ROUTE_START_COLOR, type RouteField, type RoutePickerState, type WalkingRoute } from "@/map/walking-route";

type Door = { id: string; name: string; building_ids: string[] };
type Destination = { id: string; name: string; building_id: string; kind: "building" | "place" };
type RouteOptions = {
  entrances: Door[];
  destinations: Destination[];
  building_maps: Record<string, MapSelection>;
};
type Choice = { id: string; label: string; detail?: string; disabled?: boolean };
const unavailable = "Walking routes are unavailable right now.";

function doorChoice(door: Door): Choice {
  return {
    id: door.id,
    label: entranceLabel(door.name),
    detail: door.building_ids.length > 1 ? "Shared doorway" : undefined,
  };
}

function RoutePicker({ label, placeholder, choices, value, expanded, disabled, pin, onToggle, onChoose }: {
  label: string;
  placeholder: string;
  choices: Choice[];
  value: string;
  expanded: boolean;
  disabled: boolean;
  pin?: boolean;
  onToggle: () => void;
  onChoose: (id: string) => void;
}) {
  const selected = choices.find(({ id }) => id === value);
  return (
    <View>
      <Pressable accessibilityRole="button" accessibilityLabel={label}
        accessibilityState={{ expanded, disabled }} disabled={disabled} onPress={onToggle} style={styles.picker}>
        {pin ? <View accessible={false} style={styles.pin}>
          <SymbolView name={{ ios: "mappin.circle.fill", android: "location_on", web: "location_on" }}
            tintColor={ROUTE_FINISH_COLOR} size={20} />
        </View> : null}
        <View style={styles.pickerText}>
          <Text style={styles.fieldLabel}>{label}</Text>
          <Text style={[styles.choiceLabel, !selected && styles.placeholder]}>{selected?.label ?? placeholder}</Text>
          {selected?.detail ? <Text style={styles.detail}>{selected.detail}</Text> : null}
        </View>
        <Text style={styles.fieldLabel}>{expanded ? "▴" : "▾"}</Text>
      </Pressable>
      {expanded ? <View style={styles.options}>
        {choices.map((choice) => (
          <Pressable key={choice.id} accessibilityRole="button" disabled={choice.disabled}
            accessibilityState={{ selected: choice.id === value, disabled: choice.disabled }}
            onPress={() => onChoose(choice.id)}
            style={[styles.option, choice.id === value && styles.selected, choice.disabled && styles.dimmed]}>
            <Text style={styles.choiceLabel}>{choice.label}</Text>
            {choice.detail ? <Text style={styles.detail}>{choice.detail}</Text> : null}
          </Pressable>
        ))}
      </View> : null}
    </View>
  );
}

async function getRouteData<T>(url: string, controller: AbortController): Promise<T> {
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      throw new Error(typeof body?.detail === "string" ? body.detail : unavailable);
    }
    return await response.json();
  } finally {
    clearTimeout(timeout);
  }
}

export default function WalkingRouteControls({ apiBase, route, picker, setPicker, onRoute, onDestination }: {
  apiBase: string | null;
  route: WalkingRoute | null;
  picker: RoutePickerState;
  setPicker: Dispatch<SetStateAction<RoutePickerState>>;
  onRoute: (route: WalkingRoute | null) => void;
  onDestination: (selection: MapSelection) => void;
}) {
  const [options, setOptions] = useState<RouteOptions | null>(null);
  const { from, to, open, loading } = picker;
  const [destinationId, setDestinationId] = useState("");
  const [listError, setListError] = useState(false);
  const [listAttempt, setListAttempt] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef<AbortController | null>(null);
  const endpoint = apiBase ? apiBase + "/map/pilot-route" : null;

  useEffect(() => {
    if (!endpoint) return;
    const controller = new AbortController();
    let disposed = false;
    void getRouteData<RouteOptions>(endpoint + "/options", controller).then((available) => {
      if (disposed) return;
      setOptions(available);
      setListError(available.entrances.length < 2 || !available.destinations.length);
    }).catch(() => { if (!disposed) setListError(true); });
    return () => {
      disposed = true;
      controller.abort();
      pending.current?.abort();
      pending.current = null;
    };
  }, [endpoint, listAttempt]);

  const destination = options?.destinations.find(({ id }) => id === destinationId);
  const buildingName = (id: string) => options?.destinations.find((item) => item.id === id)?.name ?? id;
  const arrivalIds = new Set(destination && options?.building_maps[destination.building_id]?.entrances.features.map(({ id }) => id));
  const arrivalChoices = options?.entrances
    .filter((door) => arrivalIds.has(door.id))
    .map((door) => door.id === from ? { ...doorChoice(door), detail: "Starting entrance", disabled: true } : doorChoice(door))
    ?? [];
  const canRoute = Boolean(from && to && from !== to && arrivalChoices.some(({ id }) => id === to));

  function change(field: RouteField, id: string) {
    setPicker((current) => ({ ...current, open: null }));
    setError(null);
    if (field === "start" && id !== from) {
      setPicker((current) => ({ ...current, from: id, to: current.to === id ? "" : current.to }));
      onRoute(null);
    } else if (field === "destination") {
      const next = options?.destinations.find((item) => item.id === id);
      const selection = next && options?.building_maps[next.building_id];
      if (!selection) return;
      setDestinationId(id);
      setPicker((current) => ({ ...current, open: "arrival", to: id === destinationId ? current.to : "" }));
      onDestination(selection);
    } else if (field === "arrival" && id !== to) {
      setPicker((current) => ({ ...current, to: id }));
      onRoute(null);
    }
  }

  async function showRoute() {
    if (!endpoint || !canRoute || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setPicker((current) => ({ ...current, open: null, loading: true }));
    setError(null);
    onRoute(null);
    const params = new URLSearchParams({
      from_building_entrance_id: from,
      to_building_entrance_id: to,
    });
    try {
      const result = await getRouteData<WalkingRoute>(endpoint + "?" + params, controller);
      if (pending.current === controller) onRoute(result);
    } catch (failure) {
      if (pending.current === controller) {
        setError(controller.signal.aborted ? unavailable : failure instanceof Error ? failure.message : unavailable);
      }
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setPicker((current) => ({ ...current, loading: false }));
      }
    }
  }

  if (!endpoint) return null;

  const toggle = (field: RouteField) => setPicker((current) => ({ ...current, open: current.open === field ? null : field }));
  return (
    <View style={styles.panel}>
      <Text accessibilityRole="header" style={styles.title}>Walking route</Text>
      {listError ? <>
        <Text accessibilityRole="alert" style={styles.caption}>{unavailable}</Text>
        <Pressable accessibilityRole="button" onPress={() => { setListError(false); setOptions(null); setListAttempt((value) => value + 1); }}>
          <Text style={styles.action}>Retry</Text>
        </Pressable>
      </> : !options ? <Text style={styles.caption}>Loading route options…</Text> : <>
        <RoutePicker label="Start from" placeholder="Choose an entrance" choices={options.entrances.map(doorChoice)}
          value={from} expanded={open === "start"} disabled={loading}
          onToggle={() => toggle("start")} onChoose={(id) => change("start", id)} />
        <RoutePicker label="Arrive at" placeholder="Choose a building or place" pin
          choices={options.destinations.map((item) => ({
            id: item.id,
            label: item.name,
            detail: item.kind === "building" ? "Building" : "Inside " + buildingName(item.building_id),
          }))}
          value={destinationId} expanded={open === "destination"} disabled={loading}
          onToggle={() => toggle("destination")} onChoose={(id) => change("destination", id)} />
        {destination ? <>
          <RoutePicker label="Arrival entrance" placeholder="Tap a map pin or choose a doorway" choices={arrivalChoices}
            value={to} expanded={open === "arrival"} disabled={loading}
            onToggle={() => toggle("arrival")} onChoose={(id) => change("arrival", id)} />
          {destination.kind === "place" ? <Text style={styles.caption}>
            The walk ends at an exterior entrance to {buildingName(destination.building_id)}.
          </Text> : null}
        </> : null}
        <View style={styles.actions}>
          <Pressable accessibilityRole="button" disabled={!canRoute || loading}
            accessibilityState={{ disabled: !canRoute || loading, busy: loading }}
            onPress={() => void showRoute()} style={[styles.show, (!canRoute || loading) && styles.dimmed]}>
            <Text style={styles.showText}>{loading ? "Finding route…" : "Show walking route"}</Text>
          </Pressable>
          {route ? <Pressable accessibilityRole="button" onPress={() => onRoute(null)}>
            <Text style={styles.action}>Clear route</Text>
          </Pressable> : null}
        </View>
        {route ? <Text style={styles.caption}>
          <Text style={{ color: ROUTE_START_COLOR, fontWeight: "700" }}>● Start</Text>
          {"  "}
          <Text style={{ color: ROUTE_FINISH_COLOR, fontWeight: "700" }}>● Finish</Text>
          {"  ·  Accessibility unverified"}
        </Text> : null}
        {error ? <Text accessibilityRole="alert" style={styles.caption}>{error}</Text> : null}
      </>}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { borderTopColor: "#EDF0F4", borderTopWidth: 1, gap: 8, paddingHorizontal: 16, paddingVertical: 14 },
  title: { color: "#292D38", fontSize: 16, fontWeight: "700" },
  fieldLabel: { color: "#454B5A", fontSize: 11, fontWeight: "700" },
  picker: { alignItems: "center", borderColor: "#D6DCE5", borderRadius: 8, borderWidth: 1,
    flexDirection: "row", gap: 8, minHeight: 50, paddingHorizontal: 10, paddingVertical: 6 },
  pickerText: { flex: 1, gap: 2 },
  pin: { alignItems: "center", justifyContent: "center", width: 24 },
  choiceLabel: { color: "#292D38", fontSize: 13, fontWeight: "600" },
  placeholder: { color: "#626D7D", fontWeight: "400" },
  detail: { color: "#626D7D", fontSize: 11, lineHeight: 15 },
  options: { borderColor: "#D6DCE5", borderRadius: 8, borderWidth: 1, marginTop: 4, overflow: "hidden" },
  option: { justifyContent: "center", minHeight: 44, paddingHorizontal: 10, paddingVertical: 6 },
  selected: { backgroundColor: "#EAF3FF" },
  actions: { alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: 12 },
  show: { backgroundColor: ROUTE_COLOR, borderRadius: 8, justifyContent: "center", minHeight: 44, paddingHorizontal: 14 },
  dimmed: { opacity: 0.55 },
  showText: { color: "#FFFFFF", fontSize: 13, fontWeight: "700" },
  action: { color: ROUTE_COLOR, fontSize: 13, fontWeight: "700", paddingVertical: 9 },
  caption: { color: "#454B5A", fontSize: 12, lineHeight: 18 },
});

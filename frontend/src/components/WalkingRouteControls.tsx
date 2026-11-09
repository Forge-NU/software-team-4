import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { ROUTE_COLOR, ROUTE_FINISH_COLOR, ROUTE_START_COLOR, type WalkingRoute } from "@/map/walking-route";

type Door = { id: string; name: string };
const unavailable = "Walking routes are unavailable right now.";

function displayName(door: Door) {
  return door.name.replaceAll("_", " ").replace(/enterance/gi, "Entrance");
}

function defaultDoor(doors: Door[], preferred: string, exclude?: string) {
  return doors.find(({ id }) => id === preferred && id !== exclude)?.id
    ?? doors.find(({ id }) => id !== exclude)?.id ?? "";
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

export default function WalkingRouteControls({ apiBase, route, onRoute }: {
  apiBase: string | null;
  route: WalkingRoute | null;
  onRoute: (route: WalkingRoute | null) => void;
}) {
  const [doors, setDoors] = useState<Door[]>([]);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [open, setOpen] = useState<"Start" | "Finish" | null>(null);
  const [loading, setLoading] = useState(false);
  const [listError, setListError] = useState(false);
  const [listAttempt, setListAttempt] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef<AbortController | null>(null);
  const endpoint = apiBase ? apiBase + "/map/pilot-route" : null;

  useEffect(() => {
    if (!endpoint) return;
    const controller = new AbortController();
    let disposed = false;
    void getRouteData<Door[]>(endpoint + "/entrances", controller).then((available) => {
      if (disposed) return;
      setDoors(available);
      const start = defaultDoor(available, "ENT_RICHARDS_02");
      setFrom(start);
      setTo(defaultDoor(available, "ENT_HAYDEN_01", start));
      setListError(available.length < 2);
    }).catch(() => { if (!disposed) setListError(true); });
    return () => {
      disposed = true;
      controller.abort();
      pending.current?.abort();
      pending.current = null;
    };
  }, [endpoint, listAttempt]);

  async function showRoute() {
    if (!endpoint || !from || !to || from === to || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setLoading(true);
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
        setLoading(false);
      }
    }
  }

  if (!endpoint) return null;

  const doorPicker = (label: "Start" | "Finish", value: string, other: string, setValue: (id: string) => void) => {
    const door = doors.find(({ id }) => id === value);
    const expanded = open === label;
    return (
      <View>
        <Text style={styles.fieldLabel}>{label}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={label + " entrance"} accessibilityState={{ expanded }}
          disabled={loading} onPress={() => setOpen(expanded ? null : label)} style={styles.picker}>
          <Text style={styles.doorName}>{door ? displayName(door) : "Choose an entrance"}</Text>
          <Text style={styles.fieldLabel}>{expanded ? "▴" : "▾"}</Text>
        </Pressable>
        {expanded ? <View style={styles.options}>
          {doors.filter(({ id }) => id !== other).map((option) => (
            <Pressable key={option.id} accessibilityRole="button" accessibilityState={{ selected: option.id === value }}
              onPress={() => { setValue(option.id); setOpen(null); setError(null); if (option.id !== value) onRoute(null); }}
              style={styles.option}>
              <Text style={styles.doorName}>{displayName(option)}</Text>
            </Pressable>
          ))}
        </View> : null}
      </View>
    );
  };

  return (
    <View style={styles.panel}>
      <Text accessibilityRole="header" style={styles.title}>Walking route</Text>
      {listError ? <>
        <Text accessibilityRole="alert" style={styles.caption}>{unavailable}</Text>
        <Pressable accessibilityRole="button" onPress={() => { setListError(false); setListAttempt((value) => value + 1); }}>
          <Text style={styles.action}>Retry</Text>
        </Pressable>
      </> : doors.length < 2 ? <Text style={styles.caption}>Loading pilot entrances…</Text> : <>
        {doorPicker("Start", from, to, setFrom)}
        {doorPicker("Finish", to, from, setTo)}
        <View style={styles.actions}>
          <Pressable accessibilityRole="button" disabled={loading} accessibilityState={{ disabled: loading, busy: loading }}
            onPress={() => { setOpen(null); void showRoute(); }} style={[styles.show, loading && styles.busy]}>
            <Text style={styles.showText}>{loading ? "Finding route…" : "Show walking route"}</Text>
          </Pressable>
          {route ? <Pressable accessibilityRole="button" onPress={() => onRoute(null)}>
            <Text style={styles.action}>Clear route</Text>
          </Pressable> : null}
        </View>
        {route ? <View>
          <Text style={styles.caption}>
            <Text style={{ color: ROUTE_START_COLOR, fontWeight: "700" }}>● Start</Text>
            {"  "}
            <Text style={{ color: ROUTE_FINISH_COLOR, fontWeight: "700" }}>● Finish</Text>
            {"  ·  Accessibility unverified"}
          </Text>
        </View> : null}
        {error ? <Text accessibilityRole="alert" style={styles.caption}>{error}</Text> : null}
      </>}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { borderTopColor: "#EDF0F4", borderTopWidth: 1, gap: 8, paddingHorizontal: 16, paddingVertical: 14 },
  title: { color: "#292D38", fontSize: 16, fontWeight: "700" },
  fieldLabel: { color: "#454B5A", fontSize: 12, fontWeight: "600" },
  picker: { alignItems: "center", borderColor: "#D6DCE5", borderRadius: 8, borderWidth: 1,
    flexDirection: "row", justifyContent: "space-between", gap: 8, marginTop: 4, minHeight: 44, paddingHorizontal: 10 },
  doorName: { color: "#292D38", flexShrink: 1, fontSize: 13 },
  options: { borderColor: "#D6DCE5", borderRadius: 8, borderWidth: 1, marginTop: 4 },
  option: { justifyContent: "center", minHeight: 40, paddingHorizontal: 10 },
  actions: { alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: 12 },
  show: { backgroundColor: ROUTE_COLOR, borderRadius: 8, justifyContent: "center", minHeight: 44, paddingHorizontal: 14 },
  busy: { opacity: 0.65 },
  showText: { color: "#FFFFFF", fontSize: 13, fontWeight: "700" },
  action: { color: ROUTE_COLOR, fontSize: 13, fontWeight: "700", paddingVertical: 9 },
  caption: { color: "#454B5A", fontSize: 12, lineHeight: 18 },
});

import { useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from "react-native";

import { apiBaseUrl } from "@/api/auth";
import { colors } from "@/constants/colors";
import { MapView } from "@/components/MapView";
import { campusFrame, useCampusOverview, type CampusDestination } from "@/map/useCampusOverview";
import type { WalkingRoute } from "@/map/walking-route";
import { COLORS } from "./MapPlaceholder";

const PREFERRED_DOOR: Record<string, string> = {
  BLDG_HAYDEN: "ENT_HAYDEN_01",
  BLDG_RICHARDS: "ENT_RICHARDS_02",
};

type RouteEntrance = { id: string; name: string; building_ids: string[] };

function doorFor(destination: CampusDestination, entrances: RouteEntrance[], avoid?: string) {
  const doors = entrances.filter(
    (door) => door.building_ids.includes(destination.building_id) && door.id !== avoid,
  );
  const preferred = PREFERRED_DOOR[destination.building_id];
  return doors.find((door) => door.id === preferred)
    ?? doors.find((door) => door.building_ids.length === 1)
    ?? doors[0];
}

async function errorMessage(response: Response) {
  try {
    const body = await response.json();
    if (typeof body.detail === "string") return body.detail;
    if (body.detail?.message) return String(body.detail.message);
  } catch {
    // The status line below is enough when the body is not JSON.
  }
  return `Could not create the route (${response.status}).`;
}

export default function RoutePlannerScreen() {
  const apiBase = apiBaseUrl();
  const campus = useCampusOverview(apiBase);
  const params = useLocalSearchParams<{ to?: string }>();
  const [fromId, setFromId] = useState("BLDG_RICHARDS");
  const [toId, setToId] = useState("BLDG_HAYDEN");
  const [indoorOnly, setIndoorOnly] = useState(false);
  const [open, setOpen] = useState<"from" | "to" | null>(null);
  const [route, setRoute] = useState<WalkingRoute | null>(null);
  const [summary, setSummary] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mapError, setMapError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const destinations = campus.overview?.destinations ?? [];
  const from = destinations.find((item) => item.id === fromId) ?? null;
  const to = destinations.find((item) => item.id === toId) ?? null;
  const canStart = Boolean(from && to && from.id !== to.id && !loading);

  useEffect(() => {
    const requested = typeof params.to === "string" ? params.to.trim().toLowerCase() : "";
    if (!requested || destinations.length === 0) return;
    const match = destinations.find((item) =>
      item.id.toLowerCase() === requested || item.name.toLowerCase() === requested);
    if (match) setToId(match.id);
  }, [params.to, destinations]);

  useEffect(() => {
    setRoute(null);
    setSummary(null);
    setError(null);
  }, [fromId, toId]);

  const handleStartRoute = async () => {
    if (!from || !to || from.id === to.id || !apiBase) return;
    setLoading(true);
    setError(null);
    setRoute(null);
    setSummary(null);
    try {
      const optionsResponse = await fetch(`${apiBase}/map/pilot-route/options`);
      if (!optionsResponse.ok) {
        setError(await errorMessage(optionsResponse));
        return;
      }
      const options = await optionsResponse.json() as { entrances: RouteEntrance[] };
      const start = doorFor(from, options.entrances);
      const finish = doorFor(to, options.entrances, start?.id);
      if (!start || !finish || start.id === finish.id) {
        setError("Those places do not have two different entrances on the walking graph.");
        return;
      }
      const params = new URLSearchParams({
        from_building_entrance_id: start.id,
        to_building_entrance_id: finish.id,
      });
      const response = await fetch(`${apiBase}/map/pilot-route?${params}`);
      if (!response.ok) {
        setError(await errorMessage(response));
        return;
      }
      const result = await response.json() as WalkingRoute;
      setRoute({ distance_m: result.distance_m, geometry: result.geometry });
      setSummary(
        `${result.distance_m.toFixed(0)} m outdoor walk from ${from.name} to ${to.name} on OpenStreetMap paths.`,
      );
    } catch {
      setError("Could not reach the routing service.");
    } finally {
      setLoading(false);
    }
  };

  const frame = useMemo(
    () => (campus.overview ? campusFrame(campus.overview) : null),
    [campus.overview],
  );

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
          {frame ? (
            <MapView
              frame={frame}
              places={campus.overview?.places}
              route={route}
              destinationFocus={null}
              arrivalEntranceId=""
              userLocation={null}
              recenterRequest={0}
              active
              onApplied={() => {}}
              onInvalidated={() => {}}
              onSelect={() => {}}
              onError={setMapError}
            />
          ) : (
            <View style={styles.mapFallback}>
              <ActivityIndicator color={COLORS.walking} />
              <Text style={styles.note}>{campus.error ?? "Loading campus places…"}</Text>
            </View>
          )}
          {route ? (
            <View pointerEvents="none" style={styles.badge}>
              <Text style={styles.badgeText}>{route.distance_m.toFixed(0)} m · shortest walk</Text>
            </View>
          ) : null}
        </View>

        <DestinationField
          label="From"
          value={from}
          destinations={destinations}
          expanded={open === "from"}
          onToggle={() => setOpen((current) => current === "from" ? null : "from")}
          onChoose={(id) => { setFromId(id); setOpen(null); }}
        />
        <DestinationField
          label="To"
          value={to}
          destinations={destinations}
          expanded={open === "to"}
          onToggle={() => setOpen((current) => current === "to" ? null : "to")}
          onChoose={(id) => { setToId(id); setOpen(null); }}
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
        <Text style={styles.note}>
          {indoorOnly
            ? "Indoor tunnel routing is not available yet. Start route draws the outdoor OpenStreetMap walk."
            : "Start route asks pgRouting for the shortest walk on the saved OpenStreetMap paths. Hayden Hall and Richards Hall are the Airtable buildings loaded so far."}
        </Text>

        <Pressable
          onPress={() => void handleStartRoute()}
          disabled={!canStart}
          accessibilityRole="button"
          accessibilityState={{ disabled: !canStart, busy: loading }}
          style={({ pressed }) => [
            styles.button,
            !canStart && styles.buttonDisabled,
            pressed && canStart && styles.buttonPressed,
          ]}
        >
          <Text style={[styles.buttonText, !canStart && styles.buttonTextDisabled]}>
            {loading ? "Finding route…" : "Start route"}
          </Text>
        </Pressable>
        {summary ? <Text style={styles.summary}>{summary}</Text> : null}
        {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
        {mapError ? <Text accessibilityRole="alert" style={styles.error}>{mapError}</Text> : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function DestinationField({
  label, value, destinations, expanded, onToggle, onChoose,
}: {
  label: string;
  value: CampusDestination | null;
  destinations: CampusDestination[];
  expanded: boolean;
  onToggle: () => void;
  onChoose: (id: string) => void;
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        onPress={onToggle}
        style={styles.picker}
      >
        <Text style={[styles.pickerValue, !value && styles.placeholder]}>
          {value?.name ?? "Choose a building or place"}
        </Text>
        <Text style={styles.detail}>
          {value?.kind === "place" ? "Place" : value ? "Building" : ""}
        </Text>
      </Pressable>
      {expanded ? (
        <View style={styles.options}>
          {destinations.map((item) => (
            <Pressable
              key={item.id}
              accessibilityRole="button"
              accessibilityState={{ selected: item.id === value?.id }}
              onPress={() => onChoose(item.id)}
              style={[styles.option, item.id === value?.id && styles.selected]}
            >
              <Text style={styles.pickerValue}>{item.name}</Text>
              <Text style={styles.detail}>{item.kind === "place" ? "Place" : "Building"}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  container: { padding: 20, paddingBottom: 36, gap: 16 },
  mapCard: {
    backgroundColor: colors.white,
    borderRadius: 18,
    height: 280,
    overflow: "hidden",
    width: "100%",
  },
  mapFallback: { alignItems: "center", flex: 1, gap: 8, justifyContent: "center", padding: 16 },
  badge: {
    backgroundColor: colors.white,
    borderRadius: 8,
    left: 12,
    paddingHorizontal: 10,
    paddingVertical: 7,
    position: "absolute",
    top: 12,
  },
  badgeText: { color: "#292D38", fontSize: 13, fontWeight: "700" },
  field: { gap: 6 },
  fieldLabel: { color: COLORS.text, fontSize: 16, fontWeight: "600" },
  picker: {
    backgroundColor: colors.white,
    borderColor: "#D6DCE5",
    borderRadius: 8,
    borderWidth: 1,
    gap: 2,
    minHeight: 52,
    justifyContent: "center",
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  pickerValue: { color: "#292D38", fontSize: 16, fontWeight: "600" },
  placeholder: { color: COLORS.muted, fontWeight: "400" },
  detail: { color: "#626D7D", fontSize: 12 },
  options: { borderColor: "#D6DCE5", borderRadius: 8, borderWidth: 1, overflow: "hidden" },
  option: { gap: 2, justifyContent: "center", minHeight: 48, paddingHorizontal: 12, paddingVertical: 8 },
  selected: { backgroundColor: "#FDE8EC" },
  checkboxRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  checkboxLabel: { fontSize: 16, color: COLORS.text },
  note: { color: "#454B5A", fontSize: 13, lineHeight: 18 },
  summary: { color: "#292D38", fontSize: 14, fontWeight: "600", lineHeight: 20 },
  error: { color: COLORS.walking, fontSize: 13, lineHeight: 18 },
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

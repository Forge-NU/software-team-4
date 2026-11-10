import { router } from "expo-router";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { type CampusEvent, type EventCategory, fetchEvents } from "@/api/events";
import { colors } from "@/constants/colors";
import tunnelMap from "@/data/tunnel-map.json";
import { MAP_SIZE } from "@/data/tunnel-preview";

const CATEGORIES: { key: EventCategory; label: string; color: string }[] = [
  { key: "career", label: "Career", color: "#2F80ED" },
  { key: "clubs", label: "Clubs", color: "#8B5CF6" },
  { key: "social", label: "Social", color: "#F2994A" },
  { key: "sports", label: "Sports", color: "#12A26B" },
];

const categoryColor = (category: EventCategory) =>
  CATEGORIES.find((c) => c.key === category)?.color ?? colors.gray;

const categoryLabel = (category: EventCategory) =>
  CATEGORIES.find((c) => c.key === category)?.label ?? category;

// Maps a building_id from backend/data/seed/buildings.csv to its pin position in
// tunnel-map.json. Events with no building, or a building that isn't on this map
// (ISEC), still show in the list but don't get a pin.
const BUILDING_ANCHORS: Record<number, keyof typeof tunnelMap.buildings> = {
  1: "snell-library",
  2: "curry",
  3: "richards",
};

// Several events can share a building, so fan their pins out instead of stacking
// them on one spot where only the top one can be tapped.
const PIN_SPACING = 24; // px between neighboring pins at the same building

const TEXT = "#1E2028";
const MUTED = "rgba(30, 32, 40, 0.7)";

function formatDay(iso: string) {
  return new Date(iso).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

function formatWeekday(iso: string) {
  return new Date(iso).toLocaleDateString("en-US", { weekday: "short" });
}

function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });
}

function NumberBadge({ event, number }: { event: CampusEvent; number: number }) {
  return (
    <View style={[styles.badge, { backgroundColor: categoryColor(event.category) }]}>
      <Text style={styles.badgeText}>{number}</Text>
    </View>
  );
}

function EventMap({
  events,
  onSelect,
}: {
  events: CampusEvent[];
  onSelect: (event: CampusEvent) => void;
}) {
  const pinGroups = new Map<string, number[]>();
  for (const event of events) {
    const anchor =
      event.building_id === null ? undefined : BUILDING_ANCHORS[event.building_id];
    if (anchor) pinGroups.set(anchor, [...(pinGroups.get(anchor) ?? []), event.id]);
  }

  return (
    <View style={styles.mapCard}>
      <View accessibilityLabel="Campus map" accessibilityRole="image" style={styles.map}>
        <Image
          source={require("../data/tunnel-map.png")}
          style={styles.mapImage}
          resizeMode="contain"
        />
        {events.map((event, index) => {
          const anchor =
            event.building_id === null ? undefined : BUILDING_ANCHORS[event.building_id];
          if (!anchor) return null;
          const [x, y] = tunnelMap.buildings[anchor];
          const group = pinGroups.get(anchor) ?? [event.id];
          const offset = (group.indexOf(event.id) - (group.length - 1) / 2) * PIN_SPACING;
          return (
            <Pressable
              key={event.id}
              accessibilityRole="button"
              accessibilityLabel={`${event.title} pin`}
              onPress={() => onSelect(event)}
              hitSlop={6}
              style={[
                styles.pin,
                {
                  left: `${(x / MAP_SIZE.width) * 100}%`,
                  top: `${(y / MAP_SIZE.height) * 100}%`,
                  transform: [{ translateX: offset }],
                },
              ]}
            >
              <NumberBadge event={event} number={index + 1} />
            </Pressable>
          );
        })}
      </View>
      <View style={styles.legend}>
        {CATEGORIES.map((c) => (
          <View key={c.key} style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: c.color }]} />
            <Text style={styles.legendLabel}>{c.label}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

function EventCard({
  event,
  number,
  onPress,
}: {
  event: CampusEvent;
  number: number;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${event.title}, ${categoryLabel(event.category)}, ${event.location_name}, ${formatDay(event.start_time)} ${formatTime(event.start_time)}`}
      onPress={onPress}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
    >
      <NumberBadge event={event} number={number} />
      <View style={styles.cardText}>
        <Text style={[styles.cardCategory, { color: categoryColor(event.category) }]}>
          {categoryLabel(event.category)}
        </Text>
        <Text style={styles.cardTitle} numberOfLines={1}>
          {event.title}
        </Text>
        <Text style={styles.cardMeta} numberOfLines={1}>
          {event.location_name} · {formatWeekday(event.start_time)}{" "}
          {formatTime(event.start_time)}
        </Text>
      </View>
      <View style={styles.cardButton}>
        <Text style={styles.cardButtonText}>Details</Text>
      </View>
    </Pressable>
  );
}

function EventDetail({
  event,
  onClose,
}: {
  event: CampusEvent | null;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const category = CATEGORIES.find((c) => c.key === event?.category);

  const handleRoute = () => {
    if (!event) return;
    onClose();
    router.push({ pathname: "/route", params: { to: event.location_name } });
  };

  return (
    <Modal
      visible={event !== null}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <Pressable
        style={styles.backdrop}
        onPress={onClose}
        accessibilityLabel="Close event details"
      />
      {event ? (
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 20 }]}>
          {category ? (
            <View style={[styles.chip, { borderColor: category.color }]}>
              <View style={[styles.chipDot, { backgroundColor: category.color }]} />
              <Text style={styles.chipText}>{category.label}</Text>
            </View>
          ) : null}
          <Text style={styles.detailTitle}>{event.title}</Text>
          <Text style={styles.detailMeta}>
            {formatDay(event.start_time)} · {formatTime(event.start_time)} –{" "}
            {formatTime(event.end_time)}
          </Text>
          <Text style={styles.detailMeta}>{event.location_name}</Text>
          <Text style={styles.detailDescription}>{event.description}</Text>

          <Pressable
            accessibilityRole="button"
            onPress={handleRoute}
            style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
          >
            <Text style={styles.primaryButtonText}>Route</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={onClose}
            style={styles.secondaryButton}
          >
            <Text style={styles.secondaryButtonText}>Close</Text>
          </Pressable>
        </View>
      ) : null}
    </Modal>
  );
}

export default function EventsScreen() {
  const [status, setStatus] = useState<"loading" | "error" | "ready">("loading");
  const [events, setEvents] = useState<CampusEvent[]>([]);
  const [attempt, setAttempt] = useState(0);
  const [category, setCategory] = useState<EventCategory | null>(null);
  const [selected, setSelected] = useState<CampusEvent | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchEvents()
      .then((result) => {
        if (cancelled) return;
        setEvents(result);
        setStatus("ready");
      })
      .catch(() => {
        if (!cancelled) setStatus("error");
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const retry = () => {
    setStatus("loading");
    setAttempt((n) => n + 1);
  };

  const visibleEvents = category
    ? events.filter((event) => event.category === category)
    : events;

  const chips: { key: EventCategory | null; label: string; color?: string }[] = [
    { key: null, label: "All" },
    ...CATEGORIES,
  ];

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <EventMap events={visibleEvents} onSelect={setSelected} />

        <View style={styles.panel}>
          <Text style={styles.panelTitle}>Upcoming events</Text>
          <Text style={styles.panelSubtitle}>Events near you</Text>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chips}
          >
            {chips.map((chip) => {
              const active = chip.key === category;
              return (
                <Pressable
                  key={chip.label}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => setCategory(chip.key)}
                  style={[
                    styles.chip,
                    chip.color ? { borderColor: chip.color } : null,
                    active && styles.chipActive,
                  ]}
                >
                  {chip.color ? (
                    <View style={[styles.chipDot, { backgroundColor: chip.color }]} />
                  ) : null}
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>
                    {chip.label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          {status === "loading" ? (
            <ActivityIndicator color={colors.red} style={styles.stateBox} />
          ) : status === "error" ? (
            <View style={styles.stateBox}>
              <Text style={styles.stateText}>Couldn&apos;t load events.</Text>
              <Pressable accessibilityRole="button" onPress={retry} style={styles.cardButton}>
                <Text style={styles.cardButtonText}>Try again</Text>
              </Pressable>
            </View>
          ) : visibleEvents.length === 0 ? (
            <View style={styles.stateBox}>
              <Text style={styles.stateText}>
                {category ? "No events in this category." : "No upcoming events."}
              </Text>
            </View>
          ) : (
            <View style={styles.cards}>
              {visibleEvents.map((event, index) => (
                <EventCard
                  key={event.id}
                  event={event}
                  number={index + 1}
                  onPress={() => setSelected(event)}
                />
              ))}
            </View>
          )}

          <Text style={styles.hint}>Tap a pin or card for details and a Route button.</Text>
        </View>
      </ScrollView>

      <EventDetail event={selected} onClose={() => setSelected(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: 16, paddingBottom: 36, gap: 8 },
  mapCard: {
    alignSelf: "center",
    width: "100%",
    maxWidth: 480,
    backgroundColor: colors.white,
    borderRadius: 18,
    overflow: "hidden",
  },
  map: {
    width: "100%",
    aspectRatio: MAP_SIZE.width / MAP_SIZE.height,
    backgroundColor: "#EEF1F4",
  },
  mapImage: { width: "100%", height: "100%" },
  pin: { position: "absolute", marginLeft: -11, marginTop: -11 },
  badge: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: colors.white,
  },
  badgeText: { color: colors.white, fontSize: 11, fontWeight: "700" },
  legend: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 18,
    borderTopWidth: 1,
    borderTopColor: colors.lightGray,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 4 },
  legendDot: { width: 11, height: 11, borderRadius: 6 },
  legendLabel: { color: TEXT, fontSize: 11 },
  panel: {
    backgroundColor: colors.white,
    borderRadius: 16,
    padding: 16,
    gap: 4,
  },
  panelTitle: { color: "#A00D25", fontSize: 18, fontWeight: "700" },
  panelSubtitle: { color: MUTED, fontSize: 12 },
  chips: { gap: 5, paddingVertical: 8 },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 5,
    borderWidth: 1,
    borderColor: colors.lightGray,
    borderRadius: 13,
    paddingHorizontal: 8,
    paddingVertical: 5,
    backgroundColor: colors.white,
  },
  chipActive: { backgroundColor: colors.red, borderColor: colors.red },
  chipDot: { width: 7, height: 7, borderRadius: 4 },
  chipText: { color: TEXT, fontSize: 11, fontWeight: "700" },
  chipTextActive: { color: colors.white },
  cards: { gap: 4 },
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: 52,
    paddingHorizontal: 12,
    backgroundColor: "#FFF4F1",
    borderWidth: 1,
    borderColor: "#F1D3CB",
    borderRadius: 8,
  },
  pressed: { opacity: 0.85 },
  cardText: { flex: 1, paddingVertical: 8 },
  cardCategory: { fontSize: 10, fontWeight: "700", marginBottom: 2 },
  cardTitle: { color: TEXT, fontSize: 13, fontWeight: "700" },
  cardMeta: { color: MUTED, fontSize: 11, marginTop: 3 },
  cardButton: {
    backgroundColor: colors.red,
    borderRadius: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  cardButtonText: { color: colors.white, fontSize: 11, fontWeight: "700" },
  stateBox: { alignItems: "center", gap: 10, paddingVertical: 24 },
  stateText: { color: MUTED, fontSize: 13 },
  hint: { color: MUTED, fontSize: 11, marginTop: 6 },
  backdrop: { flex: 1, backgroundColor: "rgba(0, 0, 0, 0.35)" },
  sheet: {
    backgroundColor: colors.white,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    padding: 20,
    gap: 6,
  },
  detailTitle: { color: TEXT, fontSize: 20, fontWeight: "700", marginTop: 6 },
  detailMeta: { color: MUTED, fontSize: 14 },
  detailDescription: { color: TEXT, fontSize: 15, lineHeight: 21, marginVertical: 10 },
  primaryButton: {
    backgroundColor: colors.red,
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: "center",
  },
  primaryButtonText: { color: colors.white, fontSize: 16, fontWeight: "600" },
  secondaryButton: { paddingVertical: 12, alignItems: "center" },
  secondaryButtonText: { color: colors.red, fontSize: 16, fontWeight: "600" },
});

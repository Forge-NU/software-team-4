import { Image, StyleSheet, Text, View } from "react-native";
import Svg, { Circle, Polyline, Rect } from "react-native-svg";
import { BUILDINGS } from "@/data/buildings";
import { MAP_SIZE, hasAnchor, previewPath } from "@/data/tunnel-preview";

export const COLORS = {
  walking: "#C8102E", // Northeastern red
  tunnel: "#1F6F8B",
  start: "#2E7D32",
  end: "#111111",
  surface: "#EEF1F4",
  border: "#D0D5DB",
  text: "#14181D",
  muted: "#5B6570",
};

type LegendItem = {
  label: string;
  swatch: "solid" | "dashed" | "start" | "end";
  color: string;
};

const LEGEND: LegendItem[] = [
  { label: "Walking route", swatch: "solid", color: COLORS.walking },
  { label: "Tunnel network", swatch: "dashed", color: COLORS.tunnel },
  { label: "Start", swatch: "start", color: COLORS.start },
  { label: "End", swatch: "end", color: COLORS.end },
];

function Swatch({ swatch, color }: Pick<LegendItem, "swatch" | "color">) {
  if (swatch === "solid") {
    return <View style={[styles.line, { backgroundColor: color }]} />;
  }
  if (swatch === "dashed") {
    return (
      <View style={styles.dashRow}>
        {[0, 1, 2].map((i) => (
          <View key={i} style={[styles.dash, { backgroundColor: color }]} />
        ))}
      </View>
    );
  }
  return (
    <View
      style={[
        styles.marker,
        { backgroundColor: color },
        swatch === "end" && styles.markerEnd,
      ]}
    />
  );
}

export function MapLegend() {
  return (
    <View
      style={styles.legend}
      accessible
      accessibilityLabel="Map legend: walking route, tunnel network, start, end"
    >
      {LEGEND.map((item) => (
        <View key={item.label} style={styles.legendItem}>
          <Swatch swatch={item.swatch} color={item.color} />
          <Text style={styles.legendLabel}>{item.label}</Text>
        </View>
      ))}
    </View>
  );
}

function findBuilding(name?: string) {
  if (!name) return undefined;
  const n = name.trim().toLowerCase();
  return BUILDINGS.find((b) => b.name.toLowerCase() === n);
}

function RouteOverlay({ startId, endId }: { startId: string; endId: string }) {
  const pts = previewPath(startId, endId);
  const a = pts[0];
  const b = pts[pts.length - 1];
  return (
    <Svg
      style={StyleSheet.absoluteFill}
      viewBox={`0 0 ${MAP_SIZE.width} ${MAP_SIZE.height}`}
    >
      <Polyline
        points={pts.map((p) => `${p.x},${p.y}`).join(" ")}
        fill="none"
        stroke={COLORS.tunnel}
        strokeWidth={7}
        strokeDasharray="16 10"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <Circle cx={a.x} cy={a.y} r={14} fill={COLORS.start} stroke="#fff" strokeWidth={3} />
      <Rect x={b.x - 13} y={b.y - 13} width={26} height={26} rx={4} fill={COLORS.end} stroke="#fff" strokeWidth={3} />
    </Svg>
  );
}

type MapProps = {
  start?: string;
  end?: string;
};

export default function MapPlaceholder({ start, end }: MapProps) {
  const s = findBuilding(start);
  const e = findBuilding(end);
  const canDraw = !!s && !!e && hasAnchor(s.id) && hasAnchor(e.id);

  return (
    <View style={styles.wrapper}>
      <View
        style={styles.map}
        accessibilityRole="image"
        accessibilityLabel={
          canDraw ? `Route preview from ${s!.name} to ${e!.name}` : "Campus tunnel map"
        }
      >
        <Image
          source={require("../data/tunnel-map.png")}
          style={styles.mapImage}
          resizeMode="contain"
        />
        {canDraw && <RouteOverlay startId={s!.id} endId={e!.id} />}
        {canDraw && (
          <Text style={styles.caption}>Sample preview, not real directions</Text>
        )}
      </View>
      <MapLegend />
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    width: "100%",
    maxWidth: 480, 
    alignSelf: "center",
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    overflow: "hidden",
    backgroundColor: "#fff",
  },
  map: {
    width: "100%",
    aspectRatio: MAP_SIZE.width / MAP_SIZE.height,
    backgroundColor: COLORS.surface,
  },
  mapImage: { width: "100%", height: "100%" },
  caption: { position: "absolute", bottom: 4, right: 10, fontSize: 11, color: COLORS.muted },
  legend: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 16,
    padding: 12,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 8 },
  legendLabel: { fontSize: 13, color: COLORS.text },
  line: { width: 24, height: 4, borderRadius: 2 },
  dashRow: { flexDirection: "row", gap: 3 },
  dash: { width: 6, height: 4, borderRadius: 1 },
  marker: { width: 14, height: 14, borderRadius: 7 },
  markerEnd: { borderRadius: 2 },
});
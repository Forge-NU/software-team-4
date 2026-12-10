import { Pressable, StyleSheet, Text, View } from "react-native";

import { ROUTE_COLOR } from "@/map/walking-route";

export default function AvoidStepsToggle({ value, onChange }: {
  value: boolean;
  onChange: (enabled: boolean) => void;
}) {
  return (
    <Pressable testID="avoid-steps" accessibilityRole="switch" accessibilityLabel="Avoid stairs"
      accessibilityState={{ checked: value }} aria-checked={value}
      onPress={() => onChange(!value)} style={[styles.row, value && styles.enabled]}>
      <View style={styles.copy}>
        <Text style={styles.label}>Avoid stairs</Text>
      </View>
      <View aria-hidden style={[styles.track, value && styles.trackOn]}>
        <View style={styles.thumb} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 52, paddingVertical: 8,
    paddingHorizontal: 12, borderRadius: 10, backgroundColor: "#F1F3F7" },
  enabled: { backgroundColor: "#EAF3FF" },
  copy: { flex: 1, gap: 2 },
  label: { fontSize: 15, fontWeight: "700", color: "#1D2D40" },
  hint: { fontSize: 12, lineHeight: 16, color: "#454B5A" },
  track: { width: 46, height: 28, borderRadius: 14, padding: 3, backgroundColor: "#697789" },
  trackOn: { backgroundColor: ROUTE_COLOR, alignItems: "flex-end" },
  thumb: { height: 22, width: 22, borderRadius: 11, backgroundColor: "#FFFFFF" },
});

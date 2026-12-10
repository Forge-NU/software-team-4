import { Linking, Pressable, StyleSheet, Text, View } from "react-native";
import type { CampusBuilding } from "@/map/walking-route-data";

const categories = [
  ["food", "Dining", "#8b3420"], ["service", "Services", "#514071"],
  ["study", "Study spaces", "#225281"], ["restroom", "All-gender restrooms", "#235e54"],
  ["wellness", "Wellness", "#673c70"], ["water", "Water stations", "#205a75"],
  ["other", "Other places", "#465366"],
] as const;
const order = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
const known = new Set<string>(categories.map(([key]) => key));
const location = (label: string, value?: string) => value?.trim()
  ? value.toLowerCase().includes(label.toLowerCase()) ? value : label + " " + value : "";

export default function BuildingDetails({ building, entrances }: {
  building: CampusBuilding;
  entrances: { id: string; name: string; approach: string }[];
}) {
  return <View style={styles.panel}>
    <View style={styles.overview}>
      <Text accessibilityRole="header" style={styles.heading}>Building overview</Text>
      {building.building_use ? <Text style={styles.kind}>{building.building_use}</Text> : null}
      {building.official_address || building.address ? <Text style={styles.name}>{building.official_address || building.address}</Text> : null}
      {building.description ? <Text style={styles.detail}>{building.description}</Text> : null}
      {building.has_bathrooms && building.has_bathrooms !== "unknown" ? <Text style={styles.detail}>Restrooms · {building.has_bathrooms}</Text> : null}
    </View>
    {categories.map(([key, label, color]) => {
      const rows = building.places.filter(({ category }) => (category && known.has(category) ? category : "other") === key)
        .sort((a, b) => order.compare(a.floor || "~", b.floor || "~") ||
          order.compare(a.room || "~", b.room || "~") || order.compare(a.name, b.name));
      if (!rows.length) return null;
      return <View key={key} style={styles.section}>
        <Text accessibilityRole="header" style={[styles.heading, styles.band, {color}]}>{label} · {rows.length}</Text>
        {rows.map((place, index) => {
          const where = [location("Floor", place.floor), location("Room", place.room)].filter(Boolean).join(" · ");
          return <View key={place.place_id} style={[styles.row, index % 2 === 1 && styles.alternate]}>
            <Text style={styles.name}>{place.name}</Text>
            {where ? <Text style={[styles.metadata, {color}]}>{where}</Text> : null}
            {place.detail && place.detail !== place.name ? <Text style={styles.detail}>{place.detail}</Text> : null}
            {place.hours ? <Text style={styles.detail}>{place.hours}</Text> : null}
          </View>;
        })}
      </View>;
    })}
    {entrances.length ? <View style={styles.section}>
      <Text accessibilityRole="header" style={[styles.heading, styles.band]}>Entrances · {entrances.length}</Text>
      {[...entrances].sort((a, b) => order.compare(a.name, b.name)).map((entrance, index) =>
        <View key={entrance.id} style={[styles.row, index % 2 === 1 && styles.alternate]}>
          <Text style={styles.name}>{entrance.name}</Text><Text style={styles.metadata}>{entrance.approach}</Text>
        </View>)}
    </View> : null}
    {building.directory_source ? <Pressable accessibilityRole="link"
      onPress={() => void Linking.openURL(building.directory_source!)}>
      <Text style={styles.source}>University directory ↗</Text>
    </Pressable> : null}
  </View>;
}

const styles = StyleSheet.create({
  panel: {gap: 12, paddingVertical: 4},
  overview: {padding: 14, gap: 6, borderRadius: 12, backgroundColor: "#f1f4f8"},
  section: {borderWidth: 1, borderColor: "#dde4ec", borderRadius: 12, overflow: "hidden", backgroundColor: "#fff"},
  band: {paddingHorizontal: 14, paddingVertical: 10, backgroundColor: "#edf2f7"},
  heading: {fontSize: 16, lineHeight: 22, fontWeight: "700", color: "#24374d"},
  kind: {color: "#514071", fontSize: 13, fontWeight: "700"},
  row: {paddingHorizontal: 14, paddingVertical: 10, gap: 3, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: "#dde4ec"},
  alternate: {backgroundColor: "#f7f9fc"},
  name: {fontSize: 15, lineHeight: 20, fontWeight: "600", color: "#192839"},
  metadata: {fontSize: 13, lineHeight: 18, fontWeight: "600", color: "#415770", fontVariant: ["tabular-nums"]},
  detail: {fontSize: 14, lineHeight: 20, color: "#445369"},
  source: {color: "#8c1530", fontSize: 14, fontWeight: "700", paddingVertical: 10},
});

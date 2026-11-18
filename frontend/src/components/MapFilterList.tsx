import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { colors } from "@/constants/colors";
import { DINING_FILTERS, MAP_FILTERS, type DiningFilterKey, type FilterKey } from "@/map/map-filters";
import { useMapFilters } from "@/state/map-filters";

/** `text` is what's drawn next to the box; screen readers hear the full `label`. */
function Checkbox({ checked, label, text = label, onPress }: {
  checked: boolean; label: string; text?: string; onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      aria-checked={checked}
      accessibilityLabel={label}
      onPress={onPress}
      style={styles.checkboxRow}
    >
      <View style={[styles.checkbox, checked && styles.checkboxChecked]}>
        {checked ? <Text style={styles.checkmark}>✓</Text> : null}
      </View>
      <Text style={styles.checkboxLabel}>{text}</Text>
    </Pressable>
  );
}

/** The Explore campus checkboxes, saved in the shared filter state the map reads. */
export default function MapFilterList() {
  const { filters, setFilters } = useMapFilters();
  const [expandedDining, setExpandedDining] = useState(true);
  const toggleCategory = (key: FilterKey) => setFilters((current) =>
    ({ ...current, categories: { ...current.categories, [key]: !current.categories[key] } }));
  const toggleDining = (key: DiningFilterKey) => setFilters((current) =>
    ({ ...current, dining: { ...current.dining, [key]: !current.dining[key] } }));

  return (
    <View style={styles.filterSection}>
      <Text style={styles.sectionTitle}>Explore campus</Text>
      <Text style={styles.sectionDescription}>Choose what you want to see on the map.</Text>

      <View style={styles.filterCard} testID="map-filters">
        {MAP_FILTERS.map((option) => (
          <View key={option.key}>
            <View style={styles.filterRow}>
              <View style={styles.filterName}>
                <View style={styles.iconCircle}>
                  <View style={[styles.swatch, { backgroundColor: option.color }]} />
                </View>
                <Text style={styles.filterLabel}>{option.label}</Text>
              </View>
              <View style={styles.filterActions}>
                {option.key === "dining" ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={expandedDining ? "Collapse dining filters" : "Expand dining filters"}
                    onPress={() => setExpandedDining((expanded) => !expanded)}
                    hitSlop={8}
                    style={styles.chevronButton}
                  >
                    <Text style={styles.chevron}>{expandedDining ? "⌃" : "⌄"}</Text>
                  </Pressable>
                ) : null}
                <Checkbox
                  checked={filters.categories[option.key]}
                  label={`Show ${option.label}`}
                  text="Show"
                  onPress={() => toggleCategory(option.key)}
                />
              </View>
            </View>
            {option.key === "dining" && expandedDining ? (
              <View style={styles.subFilters}>
                {DINING_FILTERS.map((subFilter) => (
                  <Checkbox
                    key={subFilter.key}
                    checked={filters.dining[subFilter.key]}
                    label={subFilter.label}
                    onPress={() => toggleDining(subFilter.key)}
                  />
                ))}
              </View>
            ) : null}
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  filterSection: { marginTop: 30 },
  sectionTitle: { color: "#171A24", fontSize: 21, fontWeight: "700" },
  sectionDescription: { color: "#6D7484", fontSize: 14, marginTop: 5 },
  filterCard: { backgroundColor: colors.white, borderRadius: 16, marginTop: 16, overflow: "hidden" },
  filterRow: {
    alignItems: "center",
    borderBottomColor: "#EDF0F4",
    borderBottomWidth: 1,
    flexDirection: "row",
    justifyContent: "space-between",
    minHeight: 68,
    paddingHorizontal: 16,
  },
  filterName: { alignItems: "center", flexDirection: "row", flexShrink: 1 },
  iconCircle: {
    alignItems: "center",
    backgroundColor: "#F3F4F7",
    borderRadius: 18,
    height: 36,
    justifyContent: "center",
    marginRight: 12,
    width: 36,
  },
  // Same color and outline as the category's pins on the map.
  swatch: { width: 14, height: 14, borderRadius: 7, borderWidth: 2, borderColor: colors.white,
    boxShadow: "0px 0px 0px 1px rgba(0, 0, 0, 0.15)" },
  filterLabel: { color: "#292D38", fontSize: 15, fontWeight: "600" },
  filterActions: { alignItems: "center", flexDirection: "row" },
  chevronButton: { paddingHorizontal: 8, paddingVertical: 8 },
  chevron: { color: "#7C8493", fontSize: 19, fontWeight: "600" },
  checkboxRow: { alignItems: "center", flexDirection: "row", paddingVertical: 7 },
  checkbox: {
    alignItems: "center",
    borderColor: "#A8AFBC",
    borderRadius: 5,
    borderWidth: 1.5,
    height: 21,
    justifyContent: "center",
    width: 21,
  },
  checkboxChecked: { backgroundColor: colors.red, borderColor: colors.red },
  checkmark: { color: colors.white, fontSize: 15, fontWeight: "700", lineHeight: 18 },
  checkboxLabel: { color: "#5D6574", fontSize: 13, marginLeft: 9 },
  subFilters: {
    backgroundColor: "#FBFBFC",
    borderBottomColor: "#EDF0F4",
    borderBottomWidth: 1,
    paddingBottom: 8,
    paddingLeft: 64,
    paddingTop: 6,
  },
});

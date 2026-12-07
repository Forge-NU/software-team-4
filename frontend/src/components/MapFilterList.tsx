import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { colors } from "@/constants/colors";
import { DINING_FILTERS, MAP_FILTERS, type DiningFilterKey, type FilterKey } from "@/map/map-filters";
import { useMapFilters } from "@/state/map-filters";

/** `text` is what's drawn on the chip; screen readers hear the full `label`. */
function Chip({ checked, label, text = label, color, small, onPress }: {
  checked: boolean; label: string; text?: string; color?: string; small?: boolean; onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      aria-checked={checked}
      accessibilityLabel={label}
      onPress={onPress}
      style={[styles.chip, small && styles.chipSmall, checked && styles.chipActive]}
    >
      {color ? <View style={[styles.chipDot, { backgroundColor: color }]} /> : null}
      <Text style={[styles.chipText, small && styles.chipTextSmall, checked && styles.chipTextActive]}>{text}</Text>
    </Pressable>
  );
}

/** The map's filter chips, saved in the shared filter state the map reads. */
export default function MapFilterList() {
  const { filters, setFilters } = useMapFilters();
  const toggleCategory = (key: FilterKey) => setFilters((current) =>
    ({ ...current, categories: { ...current.categories, [key]: !current.categories[key] } }));
  const toggleDining = (key: DiningFilterKey) => setFilters((current) =>
    ({ ...current, dining: { ...current.dining, [key]: !current.dining[key] } }));

  return (
    <View style={styles.bar} testID="map-filters">
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}
        testID="map-filter-chips">
        {MAP_FILTERS.map((option) => (
          <Chip
            key={option.key}
            checked={filters.categories[option.key]}
            label={`Show ${option.label}`}
            text={option.label}
            color={option.color}
            onPress={() => toggleCategory(option.key)}
          />
        ))}
      </ScrollView>
      {filters.categories.dining ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}
          testID="map-dining-filters">
          {DINING_FILTERS.map((subFilter) => (
            <Chip
              key={subFilter.key}
              small
              checked={filters.dining[subFilter.key]}
              label={subFilter.label}
              onPress={() => toggleDining(subFilter.key)}
            />
          ))}
        </ScrollView>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  // Same width and centering as the map card below it.
  bar: { alignSelf: "center", maxWidth: 480, marginBottom: 6, width: "100%" },
  chips: { gap: 5, paddingVertical: 4 },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 5,
    borderWidth: 1,
    borderColor: colors.lightGray,
    borderRadius: 15,
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: colors.white,
  },
  chipSmall: { borderRadius: 12, paddingHorizontal: 8, paddingVertical: 4 },
  chipActive: { backgroundColor: colors.red, borderColor: colors.red },
  chipDot: { width: 8, height: 8, borderRadius: 4, borderWidth: 1, borderColor: colors.white },
  chipText: { color: "#292D38", fontSize: 12, fontWeight: "700" },
  chipTextSmall: { fontSize: 11, fontWeight: "600" },
  chipTextActive: { color: colors.white },
});

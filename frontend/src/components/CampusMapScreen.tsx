import { useState } from "react";
import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { colors } from "@/constants/colors";
import { MAP_SIZE } from "@/data/tunnel-preview";

type FilterKey = "dining" | "dorms" | "study" | "libraries" | "recreation";

const filterOptions: { key: FilterKey; label: string; icon: string }[] = [
  { key: "dining", label: "Dining", icon: "🍽" },
  { key: "dorms", label: "Dorms", icon: "⌂" },
  { key: "study", label: "Study spaces", icon: "▤" },
  { key: "libraries", label: "Libraries", icon: "▥" },
  { key: "recreation", label: "Recreation", icon: "⚽" },
];

const diningFilters = [
  { key: "diningHalls", label: "Dining halls" },
  { key: "diningDollars", label: "Accepts Dining Dollars" },
  { key: "allDining", label: "All food & dining" },
] as const;

type DiningFilterKey = (typeof diningFilters)[number]["key"];

function Checkbox({
  checked,
  label,
  onPress,
}: {
  checked: boolean;
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      accessibilityLabel={label}
      onPress={onPress}
      style={styles.checkboxRow}
    >
      <View style={[styles.checkbox, checked && styles.checkboxChecked]}>
        {checked ? <Text style={styles.checkmark}>✓</Text> : null}
      </View>
      <Text style={styles.checkboxLabel}>{label}</Text>
    </Pressable>
  );
}

export default function CampusMapScreen() {
  const [selectedFilters, setSelectedFilters] = useState<
    Record<FilterKey, boolean>
  >({
    dining: true,
    dorms: false,
    study: false,
    libraries: false,
    recreation: false,
  });
  const [expandedDining, setExpandedDining] = useState(true);
  const [selectedDiningFilters, setSelectedDiningFilters] = useState<
    Record<DiningFilterKey, boolean>
  >({
    diningHalls: false,
    diningDollars: false,
    allDining: true,
  });

  const toggleFilter = (key: FilterKey) => {
    setSelectedFilters((current) => ({
      ...current,
      [key]: !current[key],
    }));
  };

  const toggleDiningFilter = (key: DiningFilterKey) => {
    setSelectedDiningFilters((current) => ({
      ...current,
      [key]: !current[key],
    }));
  };

  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.mapCard}>
          <View
            accessibilityLabel="Campus map"
            accessibilityRole="image"
            style={styles.map}
          >
            <Image
              source={require("../data/tunnel-map.png")}
              style={styles.mapImage}
              resizeMode="contain"
            />
          </View>
          <View style={styles.legend}>
            <Text style={styles.legendTitle}>Map legend</Text>
            <View style={styles.legendItems}>
              <View style={styles.legendItem}>
                <View style={[styles.legendDot, styles.diningDot]} />
                <Text style={styles.legendLabel}>Dining</Text>
              </View>
              <View style={styles.legendItem}>
                <View style={[styles.legendDot, styles.dormDot]} />
                <Text style={styles.legendLabel}>Dorms</Text>
              </View>
              <View style={styles.legendItem}>
                <View style={[styles.legendDot, styles.studyDot]} />
                <Text style={styles.legendLabel}>Study</Text>
              </View>
            </View>
          </View>
        </View>

        <View style={styles.filterSection}>
          <Text style={styles.sectionTitle}>Explore campus</Text>
          <Text style={styles.sectionDescription}>
            Choose what you want to see on the map.
          </Text>

          <View style={styles.filterCard}>
            {filterOptions.map((option) => (
              <View key={option.key}>
                <View style={styles.filterRow}>
                  <View style={styles.filterName}>
                    <View style={styles.iconCircle}>
                      <Text style={styles.filterIcon}>{option.icon}</Text>
                    </View>
                    <Text style={styles.filterLabel}>{option.label}</Text>
                  </View>
                  <View style={styles.filterActions}>
                    {option.key === "dining" ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={
                          expandedDining
                            ? "Collapse dining filters"
                            : "Expand dining filters"
                        }
                        onPress={() => setExpandedDining((expanded) => !expanded)}
                        hitSlop={8}
                        style={styles.chevronButton}
                      >
                        <Text style={styles.chevron}>
                          {expandedDining ? "⌃" : "⌄"}
                        </Text>
                      </Pressable>
                    ) : null}
                    <Checkbox
                      checked={selectedFilters[option.key]}
                      label={`Show ${option.label}`}
                      onPress={() => toggleFilter(option.key)}
                    />
                  </View>
                </View>
                {option.key === "dining" && expandedDining ? (
                  <View style={styles.subFilters}>
                    {diningFilters.map((subFilter) => (
                      <Checkbox
                        key={subFilter.key}
                        checked={selectedDiningFilters[subFilter.key]}
                        label={subFilter.label}
                        onPress={() => toggleDiningFilter(subFilter.key)}
                      />
                    ))}
                  </View>
                ) : null}
              </View>
            ))}
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 36,
  },
  mapCard: {
    alignSelf: "center",
    backgroundColor: colors.white,
    borderRadius: 18,
    maxWidth: 480,
    overflow: "hidden",
    width: "100%",
  },
  map: {
    width: "100%",
    aspectRatio: MAP_SIZE.width / MAP_SIZE.height,
    backgroundColor: "#EEF1F4",
  },
  mapImage: {
    width: "100%",
    height: "100%",
  },
  legend: {
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  legendTitle: {
    color: "#363B49",
    fontSize: 12,
    fontWeight: "700",
    marginBottom: 10,
  },
  legendItems: {
    flexDirection: "row",
    gap: 22,
  },
  legendItem: {
    alignItems: "center",
    flexDirection: "row",
    gap: 7,
  },
  legendDot: {
    borderRadius: 5,
    height: 10,
    width: 10,
  },
  diningDot: {
    backgroundColor: colors.red,
  },
  dormDot: {
    backgroundColor: "#7A62B3",
  },
  studyDot: {
    backgroundColor: "#2D8B8A",
  },
  legendLabel: {
    color: "#6D7484",
    fontSize: 12,
  },
  filterSection: {
    marginTop: 30,
  },
  sectionTitle: {
    color: "#171A24",
    fontSize: 21,
    fontWeight: "700",
  },
  sectionDescription: {
    color: "#6D7484",
    fontSize: 14,
    marginTop: 5,
  },
  filterCard: {
    backgroundColor: colors.white,
    borderRadius: 16,
    marginTop: 16,
    overflow: "hidden",
  },
  filterRow: {
    alignItems: "center",
    borderBottomColor: "#EDF0F4",
    borderBottomWidth: 1,
    flexDirection: "row",
    justifyContent: "space-between",
    minHeight: 68,
    paddingHorizontal: 16,
  },
  filterName: {
    alignItems: "center",
    flexDirection: "row",
    flexShrink: 1,
  },
  iconCircle: {
    alignItems: "center",
    backgroundColor: "#F3F4F7",
    borderRadius: 18,
    height: 36,
    justifyContent: "center",
    marginRight: 12,
    width: 36,
  },
  filterIcon: {
    color: "#454B5A",
    fontSize: 17,
  },
  filterLabel: {
    color: "#292D38",
    fontSize: 15,
    fontWeight: "600",
  },
  filterActions: {
    alignItems: "center",
    flexDirection: "row",
  },
  chevronButton: {
    paddingHorizontal: 8,
    paddingVertical: 8,
  },
  chevron: {
    color: "#7C8493",
    fontSize: 19,
    fontWeight: "600",
  },
  checkboxRow: {
    alignItems: "center",
    flexDirection: "row",
    paddingVertical: 7,
  },
  checkbox: {
    alignItems: "center",
    borderColor: "#A8AFBC",
    borderRadius: 5,
    borderWidth: 1.5,
    height: 21,
    justifyContent: "center",
    width: 21,
  },
  checkboxChecked: {
    backgroundColor: colors.red,
    borderColor: colors.red,
  },
  checkmark: {
    color: colors.white,
    fontSize: 15,
    fontWeight: "700",
    lineHeight: 18,
  },
  checkboxLabel: {
    color: "#5D6574",
    fontSize: 13,
    marginLeft: 9,
  },
  subFilters: {
    backgroundColor: "#FBFBFC",
    borderBottomColor: "#EDF0F4",
    borderBottomWidth: 1,
    paddingBottom: 8,
    paddingLeft: 64,
    paddingTop: 6,
  },
});

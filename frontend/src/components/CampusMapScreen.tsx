import { useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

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

function CampusMapPreview() {
  return (
    <View
      accessibilityLabel="Static campus map placeholder"
      accessibilityRole="image"
      style={styles.map}
    >
      <View style={styles.mapGrid} />
      <View style={[styles.road, styles.roadOne]} />
      <View style={[styles.road, styles.roadTwo]} />
      <View style={[styles.road, styles.roadThree]} />
      <View style={[styles.building, styles.buildingOne]} />
      <View style={[styles.building, styles.buildingTwo]} />
      <View style={[styles.building, styles.buildingThree]} />
      <View style={styles.mapPin}>
        <View style={styles.mapPinDot} />
      </View>
      <Text style={styles.mapPlaceholderText}>Campus map</Text>
      <Text style={styles.mapPlaceholderSubtext}>Map preview</Text>
    </View>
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
    <SafeAreaView style={styles.safeArea} edges={["top"]}>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <View>
            <Text style={styles.eyebrow}>CAMPUS NAV</Text>
            <Text style={styles.title}>Explore campus</Text>
          </View>
          <View style={styles.headerBadge}>
            <Text style={styles.headerBadgeText}>NU</Text>
          </View>
        </View>

        <CampusMapPreview />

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
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: "#F8F9FC",
  },
  content: {
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 36,
  },
  header: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 22,
  },
  eyebrow: {
    color: "#6D7484",
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 1.8,
    marginBottom: 5,
  },
  title: {
    color: "#171A24",
    fontSize: 30,
    fontWeight: "700",
    letterSpacing: -0.7,
  },
  headerBadge: {
    alignItems: "center",
    backgroundColor: "#B51F36",
    borderRadius: 22,
    height: 44,
    justifyContent: "center",
    width: 44,
  },
  headerBadgeText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "800",
  },
  map: {
    backgroundColor: "#DCE9D7",
    borderRadius: 18,
    height: 232,
    overflow: "hidden",
    position: "relative",
  },
  mapGrid: {
    bottom: 0,
    backgroundColor: "#DCE9D7",
    left: 0,
    opacity: 0.75,
    position: "absolute",
    right: 0,
    top: 0,
  },
  road: {
    backgroundColor: "#FFFFFF",
    borderColor: "#C9D6C5",
    borderWidth: 1,
    position: "absolute",
  },
  roadOne: {
    height: 34,
    left: -20,
    top: 70,
    transform: [{ rotate: "-18deg" }],
    width: "115%",
  },
  roadTwo: {
    height: 28,
    right: -25,
    top: 156,
    transform: [{ rotate: "28deg" }],
    width: "120%",
  },
  roadThree: {
    height: 20,
    left: 70,
    top: -20,
    transform: [{ rotate: "70deg" }],
    width: "120%",
  },
  building: {
    backgroundColor: "#A9C2A2",
    borderRadius: 3,
    position: "absolute",
  },
  buildingOne: {
    height: 40,
    left: 32,
    top: 32,
    width: 58,
  },
  buildingTwo: {
    height: 48,
    right: 34,
    top: 36,
    width: 74,
  },
  buildingThree: {
    bottom: 30,
    height: 36,
    left: 110,
    width: 66,
  },
  mapPin: {
    alignItems: "center",
    backgroundColor: "#B51F36",
    borderColor: "#FFFFFF",
    borderRadius: 18,
    borderWidth: 4,
    height: 36,
    justifyContent: "center",
    left: "50%",
    marginLeft: -18,
    marginTop: -18,
    position: "absolute",
    top: "50%",
    width: 36,
  },
  mapPinDot: {
    backgroundColor: "#FFFFFF",
    borderRadius: 5,
    height: 10,
    width: 10,
  },
  mapPlaceholderText: {
    bottom: 42,
    color: "#3D5940",
    fontSize: 16,
    fontWeight: "700",
    left: 0,
    position: "absolute",
    right: 0,
    textAlign: "center",
  },
  mapPlaceholderSubtext: {
    bottom: 20,
    color: "#668067",
    fontSize: 12,
    left: 0,
    position: "absolute",
    right: 0,
    textAlign: "center",
  },
  legend: {
    backgroundColor: "#FFFFFF",
    borderBottomLeftRadius: 14,
    borderBottomRightRadius: 14,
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
    backgroundColor: "#B51F36",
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
    backgroundColor: "#FFFFFF",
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
    backgroundColor: "#B51F36",
    borderColor: "#B51F36",
  },
  checkmark: {
    color: "#FFFFFF",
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

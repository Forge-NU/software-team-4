import { SymbolView } from "expo-symbols";
import { useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { colors } from "@/constants/colors";
import { MapView } from "@/components/MapView";
import { useMapSession } from "@/map/useMapSession";
import { USER_LOCATION_COLOR } from "@/map/user-location";
import { useUserLocation, type LocationStatus } from "@/map/useUserLocation";
import type { Entrance, MapFrame, MapSelection } from "@/map/types";
import { entranceLabel, type RoutePickerState, type WalkingRoute } from "@/map/walking-route";
import WalkingRouteControls from "@/components/WalkingRouteControls";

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

function LocationBanner({ status, canAskAgain, onRetry, onDismiss }: {
  status: LocationStatus;
  canAskAgain: boolean;
  onRetry: () => void;
  onDismiss: () => void;
}) {
  const web = Platform.OS === "web";
  const message = status === "unavailable"
    ? "Your location isn't available right now. Check that Location Services are turned on."
    : canAskAgain
      ? "Location access is off, so the map is staying on campus."
      : web
        ? "Location is blocked for this site. Allow it in your browser's site settings to see where you are."
        : "Location access is off for this app. Turn it on in Settings to see where you are.";
  const action = status === "denied" && canAskAgain
    ? { label: "Allow location", onPress: onRetry }
    : !web ? { label: "Open Settings", onPress: () => void Linking.openSettings() } : null;
  return (
    <View style={styles.locationBanner} accessibilityRole="alert" testID="location-banner">
      <Text style={styles.locationBannerText}>{message}</Text>
      <View style={styles.locationBannerActions}>
        {action ? <Pressable accessibilityRole="button" onPress={action.onPress} hitSlop={6}>
          <Text style={styles.locationBannerAction}>{action.label}</Text>
        </Pressable> : null}
        <Pressable accessibilityRole="button" accessibilityLabel="Dismiss location message" onPress={onDismiss} hitSlop={8}>
          <Text style={styles.locationBannerDismiss}>✕</Text>
        </Pressable>
      </View>
    </View>
  );
}

export default function CampusMapScreen() {
  const mapSession = useMapSession();
  const userLocation = useUserLocation();
  const [recenterRequest, setRecenterRequest] = useState(0);
  const [requestingLocation, setRequestingLocation] = useState(false);
  const [locateTapped, setLocateTapped] = useState(false);
  const waitingForFix = recenterRequest > 0 && userLocation.status === "granted" && !userLocation.location;
  const showLocationBanner = locateTapped && (userLocation.status === "denied" || userLocation.status === "unavailable");

  const locate = async () => {
    if (requestingLocation) return;
    setRequestingLocation(true);
    try {
      const status = await userLocation.request();
      setLocateTapped(true);
      // Denied or unavailable: leave the camera on campus and show the banner.
      if (status === "granted") setRecenterRequest((count) => count + 1);
    } finally {
      setRequestingLocation(false);
    }
  };
  const scroll = useRef<ScrollView>(null);
  const [preview, setPreview] = useState<{ route: WalkingRoute; frame: MapFrame | null } | null>(null);
  const [picker, setPicker] = useState<RoutePickerState>({ from: "", to: "", open: null, loading: false });
  const [focus, setFocus] = useState<{ selection: MapSelection; frame: MapFrame | null } | null>(null);
  const isCurrentFrame = (frame: MapFrame | null) =>
    frame === mapSession.frame || (frame === null && !mapSession.frame?.selection);
  const route = preview && isCurrentFrame(preview.frame) ? preview.route : null;
  const destinationFocus = focus && isCurrentFrame(focus.frame) ? focus.selection : null;

  const showRoute = (result: WalkingRoute | null) => {
    setPreview(result ? { route: result, frame: mapSession.frame } : null);
    if (result) scroll.current?.scrollTo({ y: 0, animated: true });
  };
  const [mapError, setMapError] = useState<string | null>(null);
  const [selectedEntrance, setSelectedEntrance] = useState<Entrance | null>(null);
  const showDestination = (selection: MapSelection) => {
    mapSession.onInvalidated();
    setPreview(null);
    setSelectedEntrance(null);
    setFocus({ selection: { ...selection }, frame: mapSession.frame });
    scroll.current?.scrollTo({ y: 0, animated: true });
  };
  const selection = destinationFocus ?? mapSession.frame?.selection;
  const currentEntrance = selection?.entrances.features.find((entrance) => entrance.id === selectedEntrance?.id);
  const arrivalEntrance = destinationFocus?.entrances.features.find(({ id }) => id === picker.to);

  const selectEntrance = (entrance: Entrance) => {
    setSelectedEntrance(entrance);
    const id = entrance.properties.entrance_id;
    if (picker.loading || id === picker.from ||
        !destinationFocus?.entrances.features.some((door) => door.id === id)) return;
    setPicker((current) => ({ ...current, to: id, open: null }));
    if (id !== picker.to) setPreview(null);
  };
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
        ref={scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.mapCard}>
          <View style={styles.map}>
            <MapView frame={mapSession.frame} route={route} destinationFocus={destinationFocus}
              arrivalEntranceId={arrivalEntrance?.properties.entrance_id ?? ""}
              userLocation={userLocation.location} recenterRequest={recenterRequest} active={mapSession.active}
              onApplied={mapSession.onApplied} onInvalidated={mapSession.onInvalidated}
              onSelect={selectEntrance} onError={setMapError} />
            {route ? <View pointerEvents="none" style={styles.routeBadge} accessibilityLiveRegion="polite">
              <Text style={styles.routeDistance} testID="walking-route-result">{route.distance_m.toFixed(2)} m · shortest walk</Text>
            </View> : destinationFocus ? <View pointerEvents="none" style={styles.routeBadge} accessibilityLiveRegion="polite">
              <Text style={styles.routeDistance} testID="destination-map-focus">
                {destinationFocus.building.name} · {destinationFocus.entrances.features.length} entrances
              </Text>
            </View> : null}
            <Pressable accessibilityRole="button" accessibilityLabel="Show my location"
              accessibilityState={{ busy: requestingLocation || waitingForFix }} testID="locate-button"
              onPress={() => void locate()} style={styles.locateButton}>
              {requestingLocation || waitingForFix
                ? <ActivityIndicator color={USER_LOCATION_COLOR} />
                : <SymbolView name={{ ios: "location.fill", android: "my_location", web: "my_location" }}
                  tintColor={USER_LOCATION_COLOR} size={22} />}
            </Pressable>
          </View>
          {showLocationBanner ? <LocationBanner status={userLocation.status} canAskAgain={userLocation.canAskAgain}
            onRetry={() => void locate()} onDismiss={() => setLocateTapped(false)} /> : null}
          {destinationFocus && !route ? <Text style={styles.routeHint} accessibilityLiveRegion="polite" testID="arrival-pin-status">
            {arrivalEntrance ? "Arrival: " + entranceLabel(arrivalEntrance.properties.name) : "Tap an entrance pin to choose your arrival"}
          </Text> : null}
          <WalkingRouteControls apiBase={mapSession.apiBase} route={route} picker={picker} setPicker={setPicker}
            onRoute={showRoute} onDestination={showDestination} />
          <View style={styles.legend}>
            <Text style={styles.legendTitle} testID="map-selection-title">
              {selection ? `${selection.building.name} · ${selection.entrances.features.length} entrances` : "Campus entrances"}
            </Text>
            <View style={styles.legendItems}>
              <View style={styles.legendItem}>
                <Image source={require("../../assets/images/entrances/stair_enterance.png")} style={styles.legendIcon} />
                <Text style={styles.legendLabel}>Steps</Text>
              </View>
              <View style={styles.legendItem}>
                <Image source={require("../../assets/images/entrances/ramp_enterance.png")} style={styles.legendIcon} />
                <Text style={styles.legendLabel}>Ramp</Text>
              </View>
            </View>
            <Text style={styles.mapStatus} testID="map-session-status">
              {!mapSession.configured ? "Map control needs a backend address." : mapSession.connected
                ? selection ? "Live map" : "Waiting for an entrance selection."
                : "Map control offline · showing last selection"}
            </Text>
            {mapError ? <Text accessibilityRole="alert" style={styles.mapStatus}>{mapError}</Text> : null}
            <Text style={styles.mapSource}>
              <Text accessibilityRole="link" onPress={() => void Linking.openURL("https://openfreemap.org/")}>© OpenFreeMap</Text>
              {" · "}<Text accessibilityRole="link" onPress={() => void Linking.openURL("https://openmaptiles.org/")}>OpenMapTiles</Text>
              {" · "}<Text accessibilityRole="link" onPress={() => void Linking.openURL("https://www.openstreetmap.org/copyright")}>OpenStreetMap contributors</Text>
            </Text>
            {selection ? <>
              <Text style={styles.mapSource}>Inventory captured {String(selection.source.fetchCompletedAt).slice(0, 10)} · user reported</Text>
              <Text style={styles.mapSource}>Magenta: reviewed walking geometry. Dashed blue: ramp illustration.</Text>
              <Text style={styles.mapSource}>Illustrations are for display. A ramp does not verify a step-free route.</Text>
              <View testID="entrance-list">
                {selection.entrances.features.map((entrance) => <Pressable
                  key={String(entrance.id)} testID={`entrance-${entrance.id}`}
                  accessibilityRole="button" onPress={() => selectEntrance(entrance)}
                  style={styles.entranceRow}>
                  <Text style={styles.entranceName}>{entranceLabel(entrance.properties.name)}</Text>
                  <Text style={styles.mapSource}>{entrance.properties.approach_type ?? "Approach unknown"}{entrance.properties.building_ids.length > 1 ? " · Shared doorway" : ""}</Text>
                </Pressable>)}
              </View>
              {currentEntrance ? <View style={styles.entranceDetail} testID="entrance-detail">
                <Text style={styles.entranceName}>{entranceLabel(currentEntrance.properties.name)}</Text>
                <Text style={styles.mapSource}>Serves {currentEntrance.properties.building_names.join(" and ")}</Text>
                <Text style={styles.mapSource}>Step-free status: {currentEntrance.properties.step_free_status ?? "Unknown"}</Text>
                <Text style={styles.mapSource}>Verification: {currentEntrance.properties.verification_status ?? "Unknown"}</Text>
              </View> : null}
            </> : null}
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
    paddingHorizontal: 12,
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
    aspectRatio: 320 / 296,
    backgroundColor: "#EEF1F4",
  },
  routeBadge: { position: "absolute", top: 12, left: 12, borderRadius: 8, backgroundColor: colors.white,
    paddingHorizontal: 10, paddingVertical: 7 },
  locateButton: { position: "absolute", right: 12, bottom: 12, width: 44, height: 44, borderRadius: 22,
    alignItems: "center", justifyContent: "center", backgroundColor: colors.white,
    boxShadow: "0px 1px 4px rgba(0, 0, 0, 0.18)" },
  locationBanner: { backgroundColor: "#FFF4E5", flexDirection: "row", alignItems: "center", gap: 10,
    paddingHorizontal: 16, paddingVertical: 10 },
  locationBannerText: { flex: 1, color: "#5C3B00", fontSize: 12, lineHeight: 17 },
  locationBannerActions: { flexDirection: "row", alignItems: "center", gap: 12 },
  locationBannerAction: { color: "#0067cf", fontSize: 12, fontWeight: "700" },
  locationBannerDismiss: { color: "#7A5A1E", fontSize: 14, fontWeight: "700" },
  routeHint: { backgroundColor: "#EAF3FF", color: "#163C67", fontSize: 12, fontWeight: "600", paddingHorizontal: 16, paddingVertical: 9 },
  routeDistance: { color: "#163C67", fontSize: 13, fontWeight: "700" },
  legendIcon: { width: 28, height: 25, resizeMode: "contain" },
  mapStatus: { color: "#454B5A", fontSize: 12, marginTop: 10 },
  mapSource: { color: "#6D7484", fontSize: 11, lineHeight: 16, marginTop: 4 },
  entranceRow: { borderTopWidth: 1, borderTopColor: "#EDF0F4", paddingVertical: 9, marginTop: 6 },
  entranceName: { color: "#292D38", fontSize: 12, fontWeight: "600" },
  entranceDetail: { backgroundColor: "#F3F4F7", padding: 10, borderRadius: 8, marginTop: 6 },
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

import BuildingDetails from "@/components/BuildingDetails";
import { router, useLocalSearchParams } from "expo-router";
import { pointParams, type CampusBuilding, type Destination, type StartPoint } from "@/map/walking-route-data";
import { SymbolView } from "expo-symbols";
import { useMemo, useState } from "react";
import {
  ActivityIndicator,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { colors } from "@/constants/colors";
import { MapView } from "@/components/MapView";
import { useMapSession } from "@/map/useMapSession";
import { USER_LOCATION_COLOR } from "@/map/user-location";
import { useUserLocation, type LocationStatus } from "@/map/useUserLocation";
import { filterFor, isPinShown, shownPins, isCatalogBuildingShown, foodPlaces } from "@/map/map-filters";
import type { PinCategory, PlacePin } from "@/map/place-pins";
import { usePlacePins } from "@/map/usePlacePins";
import type { Entrance } from "@/map/types";
import { entranceLabel } from "@/map/walking-route";
import MapFilterList from "@/components/MapFilterList";
import { useMapFilters } from "@/state/map-filters";
import { useWalkingStart } from "@/map/useWalkingStart";
import { MAP_PREVIEW } from "@/map/preview";
import { routeLabelData } from "@/map/route-labels";
import { useAvoidSteps } from "@/state/walking";
import WalkingRouteControls from "@/components/WalkingRouteControls";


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

const LOAD_LABELS: Record<PinCategory, string> = {
  building: "buildings", dining: "dining",
};

function listLabels(categories: PinCategory[]) {
  const labels = categories.map((key) => LOAD_LABELS[key]);
  return labels.length > 1 ? `${labels.slice(0, -1).join(", ")} and ${labels.at(-1)}` : labels[0];
}

function PlaceDetail({ pin, onClose }: { pin: PlacePin; onClose: () => void }) {
  const category = filterFor(pin) ?? { label: "Building", color: "#5B6475" };
  return (
    <View style={styles.placeDetail} testID="place-detail">
      <View style={styles.placeDetailHeader}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.placeDetailCategory, { color: category.color }]}>{category.label}</Text>
          <Text style={styles.placeDetailName}>{pin.name}</Text>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Close place details" onPress={onClose} hitSlop={8}>
          <Text style={styles.locationBannerDismiss}>✕</Text>
        </Pressable>
      </View>
      {pin.details.map((line) => <Text key={line} style={styles.mapSource}>{line}</Text>)}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Get directions to ${pin.routeTo}`}
        onPress={() => router.push({ pathname: "/route", params: { to: pin.routeTo } })}
        style={styles.directionsButton}
      >
        <Text style={styles.directionsButtonText}>Get directions</Text>
      </Pressable>
    </View>
  );
}

export default function CampusMapScreen({ routing = false }: { routing?: boolean }) {
  const mapSession = useMapSession();
  const places = usePlacePins();
  const [selectedPlace, setSelectedPlace] = useState<PlacePin | null>(null);
  const { filters } = useMapFilters();
  // Loaded once; the filters only choose which of these pins are drawn.
  const shown = shownPins(places.pins, filters);
  // A filter that hides the open place also closes its details (and it stays closed if the filter comes back).
  if (selectedPlace && !isPinShown(selectedPlace, filters)) setSelectedPlace(null);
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
  const [avoidSteps] = useAvoidSteps();
  const params = useLocalSearchParams<{ destination?: string | string[]; longitude?: string | string[]; latitude?: string | string[] }>();
  const routedStart = useMemo<StartPoint | null>(() => {
    if (!routing) return null;
    const longitude = Number(Array.isArray(params.longitude) ? params.longitude[0] : params.longitude);
    const latitude = Number(Array.isArray(params.latitude) ? params.latitude[0] : params.latitude);
    return Number.isFinite(longitude) && Number.isFinite(latitude) ? [longitude, latitude] : null;
  }, [routing, params.longitude, params.latitude]);
  const walking = useWalkingStart(mapSession.apiBase, routing && avoidSteps, routedStart);
  const [building, setBuilding] = useState<CampusBuilding | null>(null);
  const [showBuildingNames, setShowBuildingNames] = useState(false);
  const [buildingQuery, setBuildingQuery] = useState("");
  const selectBuilding = (next: CampusBuilding) => {
    setBuilding(next);
    setExploring(false);
    setNavigationError("");
    setBuildingQuery("");
  };
  const [exploring, setExploring] = useState(false);
  const [navigationError, setNavigationError] = useState("");
  const [navigating, setNavigating] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);
  const navigate = async () => {
    if (!building || navigating) return;
    setNavigating(true);
    setNavigationError("");
    try {
      const fix = await userLocation.readFix();
      if (!fix.position) {
        setLocateTapped(true);
        setNavigationError(fix.status === "denied"
          ? "Location access is off. Allow it, then tap Navigate."
          : "Your location isn't available right now. Check that Location Services are turned on.");
        return;
      }
      router.push({ pathname: "/route", params: { destination: building.building_id, ...pointParams(fix.position.coordinate) } });
    } finally {
      setNavigating(false);
    }
  };
  const catalog = walking.planner?.options.catalog ?? [];
  const [routeDestination, setRouteDestination] = useState<Destination | null>(null);
  const routeLabels = useMemo(() => {
    if (!routing) return undefined;
    const match = routeDestination
      ? catalog.find((item) => item.building_id === routeDestination.building_id)
      : undefined;
    const destination = match
      ? { id: match.building_id, name: match.name, longitude: match.longitude, latitude: match.latitude }
      : routeDestination?.kind === "building"
        ? { id: routeDestination.building_id, name: routeDestination.name, longitude: routeDestination.center[0], latitude: routeDestination.center[1] }
        : null;
    return routeLabelData(catalog, destination, null);
  }, [catalog, routeDestination, routing]);
  const visibleBuildings = catalog.filter((item) => isCatalogBuildingShown(item, filters));
  const diningGroups = filters.categories.dining ? catalog.flatMap((item) => {
    const names = foodPlaces(item).map((place) => place.name);
    return names.length ? [{ building: item, names }] : [];
  }) : [];
  const listedBuildings = catalog.filter((item) => isCatalogBuildingShown(item, filters)
    || diningGroups.some((group) => group.building.building_id === item.building_id));
  if (building && !listedBuildings.some((item) => item.building_id === building.building_id)) setBuilding(null);
  const [selectedEntrance, setSelectedEntrance] = useState<Entrance | null>(null);
  const selection = mapSession.frame?.selection;
  const currentEntrance = selection?.entrances.features.find((entrance) => entrance.id === selectedEntrance?.id);
  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {!routing && !MAP_PREVIEW ? <MapFilterList /> : null}
        <View style={styles.mapCard}>
          <View style={styles.map}>
            <MapView frame={mapSession.frame} route={null} destinationFocus={null}
              buildings={routing ? undefined : visibleBuildings}
              diningGroups={routing ? undefined : diningGroups}
              routeLabels={routeLabels}
              showBuildingNames={showBuildingNames}
              onSelectBuilding={selectBuilding}
              arrivalEntranceId="" routeStart={routing ? walking.planner?.start ?? null : null}
              walkingPaths={routing ? walking.planner?.options.walking_paths ?? null : null} showWalkingNetwork={routing}
              routeStartDraggable={!walking.planner?.snapping} indoorRouting={false}
              onMoveRouteStart={(coordinate) => void walking.moveStart(coordinate)}
              userLocation={userLocation.location} recenterRequest={recenterRequest} active={mapSession.active}
              places={routing || MAP_PREVIEW ? undefined : shown} selectedPlaceId={selectedPlace?.id ?? null} onSelectPlace={setSelectedPlace}
              onApplied={mapSession.onApplied} onInvalidated={mapSession.onInvalidated}
              onSelect={setSelectedEntrance} onError={setMapError} />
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
          {!routing && !MAP_PREVIEW && (places.loading ? <View style={styles.placesStatus} testID="places-loading">
            <ActivityIndicator size="small" color="#6D7484" />
            <Text style={styles.placesStatusText}>Loading campus places…</Text>
          </View> : places.failed.length ? <View style={styles.locationBanner} accessibilityRole="alert" testID="places-error">
            <Text style={styles.locationBannerText}>
              {places.failed.length === Object.keys(LOAD_LABELS).length
                ? "Couldn't load campus places. Check your connection."
                : `Couldn't load ${listLabels(places.failed)}. The rest of the map is up to date.`}
            </Text>
            <Pressable accessibilityRole="button" onPress={places.retry} hitSlop={6}>
              <Text style={styles.locationBannerAction}>Retry</Text>
            </Pressable>
          </View> : null)}
          {selectedPlace ? <PlaceDetail pin={selectedPlace} onClose={() => setSelectedPlace(null)} /> : null}
          {routing && mapSession.apiBase !== null ? <WalkingRouteControls walking={walking} onDestinationChange={setRouteDestination} /> : null}
          {!routing ? <View style={{padding: 16, gap: 8}}>
            <Pressable accessibilityRole="switch" accessibilityLabel="Show building names"
              accessibilityState={{checked: showBuildingNames}} aria-checked={showBuildingNames}
              onPress={() => setShowBuildingNames((value) => !value)}
              style={({pressed}) => ({padding: 12, borderRadius: 10, backgroundColor: pressed ? "#dce6f0" : "#eef3f8", flexDirection: "row", justifyContent: "space-between"})}>
              <Text style={{fontWeight: "700", color: "#24374d"}}>Show building names</Text>
              <Text style={{fontWeight: "700", color: showBuildingNames ? "#235e54" : "#465366"}}>{showBuildingNames ? "On" : "Off"}</Text>
            </Pressable>
            <TextInput accessibilityLabel="Find a building" placeholder="Find a building" value={buildingQuery}
              onChangeText={setBuildingQuery} style={{borderWidth: 1, borderColor: "#666", borderRadius: 8, padding: 10}} />
            {buildingQuery.trim() ? listedBuildings.flatMap((item) => {
              const query = buildingQuery.trim().toLowerCase();
              const hits: { key: string; label: string; building: CampusBuilding }[] = [];
              if (item.name.toLowerCase().includes(query)) hits.push({ key: item.building_id, label: item.name, building: item });
              for (const place of foodPlaces(item)) {
                if (filters.categories.dining && place.name.toLowerCase().includes(query)) {
                  hits.push({ key: place.place_id, label: `${place.name} · ${item.name}`, building: item });
                }
              }
              return hits;
            }).slice(0, 8).map((item) =>
                <Pressable key={item.key} accessibilityRole="button" onPress={() => selectBuilding(item.building)}>
                  <Text style={{paddingVertical: 8}}>{item.label}</Text>
                </Pressable>) : null}
          </View> : null}
          {!routing && building ? <View style={{ padding: 16, gap: 10 }}>
            <Text accessibilityRole="header" style={{ fontWeight: "700" }}>{building.name}</Text>
            <View style={{flexDirection: "row", gap: 10}}>
              <Pressable accessibilityRole="button" accessibilityState={{expanded: exploring}}
                onPress={() => setExploring(!exploring)}
                style={({pressed}) => ({flex: 1, padding: 13, borderWidth: 1, borderColor: "#971628", borderRadius: 10, backgroundColor: exploring || pressed ? "#fce7eb" : "#fff"})}>
                <Text style={{textAlign: "center", color: "#971628", fontWeight: "700"}}>{exploring ? "Hide details" : "Explore"}</Text>
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityState={{ busy: navigating, disabled: navigating }}
                disabled={navigating} onPress={() => void navigate()}
                style={({pressed}) => ({flex: 1, padding: 14, borderRadius: 10, backgroundColor: pressed ? "#701124" : "#971628", opacity: navigating ? 0.7 : 1})}>
                <Text style={{textAlign: "center", color: "#fff", fontWeight: "700"}}>{navigating ? "Finding location…" : "Navigate →"}</Text>
              </Pressable>
            </View>
            {navigationError ? <Text accessibilityRole="alert">{navigationError}</Text> : null}
            {exploring ? <BuildingDetails building={building}
              entrances={(walking.planner?.options.building_maps[building.building_id]?.entrances.features ?? []).map((f) => ({
                id: String(f.id), name: entranceLabel(f.properties.name), approach: f.properties.approach_type ?? "Unknown approach",
              }))} /> : null}
          </View> : null}
          <View style={styles.legend}>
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
                  accessibilityRole="button" onPress={() => setSelectedEntrance(entrance)}
                  style={styles.entranceRow}>
                  <Text style={styles.entranceName}>{entranceLabel(entrance.properties.name)}</Text>
                  <Text style={styles.mapSource}>{entrance.properties.approach_type ?? "Approach unknown"}{entrance.properties.building_ids.length > 1 ? " · Shared doorway" : ""}</Text>
                </Pressable>)}
              </View>
            </> : null}
            {currentEntrance && currentEntrance.properties.approach_type !== "tunnel" ?
              <View style={styles.entranceDetail} testID="entrance-detail">
                <Text style={styles.entranceName}>{entranceLabel(currentEntrance.properties.name)}</Text>
                <Text style={styles.mapSource}>Serves {currentEntrance.properties.building_names.join(" and ")}</Text>
                <Text style={styles.mapSource}>Step-free status: {currentEntrance.properties.step_free_status ?? "Unknown"}</Text>
                <Text style={styles.mapSource}>Verification: {currentEntrance.properties.verification_status ?? "Unknown"}</Text>
              </View> : null}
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
  locateButton: { position: "absolute", right: 12, bottom: 12, width: 44, height: 44, borderRadius: 22,
    alignItems: "center", justifyContent: "center", backgroundColor: colors.white,
    boxShadow: "0px 1px 4px rgba(0, 0, 0, 0.18)" },
  locationBanner: { backgroundColor: "#FFF4E5", flexDirection: "row", alignItems: "center", gap: 10,
    paddingHorizontal: 16, paddingVertical: 10 },
  locationBannerText: { flex: 1, color: "#5C3B00", fontSize: 12, lineHeight: 17 },
  locationBannerActions: { flexDirection: "row", alignItems: "center", gap: 12 },
  locationBannerAction: { color: "#0067cf", fontSize: 12, fontWeight: "700" },
  locationBannerDismiss: { color: "#7A5A1E", fontSize: 14, fontWeight: "700" },
  placesStatus: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, paddingVertical: 10 },
  placesStatusText: { color: "#6D7484", fontSize: 12 },
  placeDetail: { backgroundColor: "#F3F4F7", marginHorizontal: 12, marginTop: 10, padding: 12, borderRadius: 10 },
  placeDetailHeader: { flexDirection: "row", alignItems: "flex-start", gap: 10, marginBottom: 2 },
  placeDetailCategory: { fontSize: 11, fontWeight: "700", textTransform: "uppercase" },
  placeDetailName: { color: "#292D38", fontSize: 15, fontWeight: "700", marginTop: 2 },
  directionsButton: {
    alignSelf: "flex-start",
    backgroundColor: colors.red,
    borderRadius: 8,
    marginTop: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  directionsButtonText: { color: colors.white, fontSize: 13, fontWeight: "700" },
  mapStatus: { color: "#454B5A", fontSize: 12, marginTop: 10 },
  mapSource: { color: "#6D7484", fontSize: 11, lineHeight: 16, marginTop: 4 },
  entranceRow: { borderTopWidth: 1, borderTopColor: "#EDF0F4", paddingVertical: 9, marginTop: 6 },
  entranceName: { color: "#292D38", fontSize: 12, fontWeight: "600" },
  entranceDetail: { backgroundColor: "#F3F4F7", padding: 10, borderRadius: 8, marginTop: 6 },
  legend: {
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
});

import { Camera, Map } from "@maplibre/maplibre-react-native";
import type { ReactNode } from "react";
import {
  Linking,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

const OPEN_FREE_MAP_STYLE_URL =
  "https://tiles.openfreemap.org/styles/fiord";

const NORTHEASTERN_BOSTON_CENTER: [longitude: number, latitude: number] = [
  -71.0903, 42.3389,
];

type MapViewProps = {
  center?: [longitude: number, latitude: number];
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  zoom?: number;
};

/**
 * Reusable campus map backed by OpenFreeMap tiles and rendered by MapLibre.
 */
export function MapView({
  center = NORTHEASTERN_BOSTON_CENTER,
  children,
  style,
  zoom = 15.5,
}: MapViewProps) {
  const insets = useSafeAreaInsets();
  const horizontalInset = Math.max(insets.right, 8);
  const bottomInset = Math.max(insets.bottom, 8);

  return (
    <View style={[styles.container, style]}>
      <Map
        attribution
        attributionPosition={{ bottom: bottomInset, right: horizontalInset }}
        compass
        compassPosition={{ top: insets.top + 8, right: horizontalInset }}
        logo={false}
        mapStyle={OPEN_FREE_MAP_STYLE_URL}
        style={styles.map}
        testID="campus-map"
      >
        <Camera initialViewState={{ center, zoom }} />
        {children}
      </Map>

      <View
        style={[
          styles.attribution,
          { bottom: bottomInset, left: Math.max(insets.left, 8) },
        ]}
      >
        <Text style={styles.attributionText}>
          <Text
            accessibilityRole="link"
            onPress={() => void Linking.openURL("https://openfreemap.org/")}
          >
            © OpenFreeMap
          </Text>
          {" · "}
          <Text
            accessibilityRole="link"
            onPress={() => void Linking.openURL("https://openmaptiles.org/")}
          >
            © OpenMapTiles
          </Text>
          {" · "}
          <Text
            accessibilityRole="link"
            onPress={() =>
              void Linking.openURL("https://www.openstreetmap.org/copyright")
            }
          >
            © OpenStreetMap contributors
          </Text>
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  attribution: {
    position: "absolute",
    maxWidth: "82%",
    borderRadius: 4,
    backgroundColor: "rgba(255, 255, 255, 0.88)",
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  attributionText: {
    color: "#1f2937",
    fontSize: 10,
    lineHeight: 12,
  },
  container: {
    flex: 1,
  },
  map: {
    flex: 1,
  },
});

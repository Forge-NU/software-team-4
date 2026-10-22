import { View } from "react-native";

import CampusMapScreen from "@/components/CampusMapScreen";
import Header from "@/components/Header";

export default function MapScreen() {
  return (
    <View style={{ flex: 1 }}>
      <Header title="Campus Map" subtitle="Northeastern University, Boston" />
      <CampusMapScreen />
    </View>
  );
}

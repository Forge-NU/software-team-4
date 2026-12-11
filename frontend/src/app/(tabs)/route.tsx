import { View } from "react-native";

import Header from "@/components/Header";
import CampusMapScreen from "@/components/CampusMapScreen";

export default function RouteScreen() {
  return (
    <View style={{ flex: 1 }}>
      <Header title="Route" subtitle="Get directions between buildings" />
      <CampusMapScreen routing />
    </View>
  );
}

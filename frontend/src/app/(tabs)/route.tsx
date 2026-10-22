import { View } from "react-native";

import Header from "@/components/Header";
import RoutePlanner from "@/components/RoutePlanner";

export default function RouteScreen() {
  return (
    <View style={{ flex: 1 }}>
      <Header title="Route" subtitle="Get directions between buildings" />
      <RoutePlanner />
    </View>
  );
}

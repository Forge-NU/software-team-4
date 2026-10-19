import { View } from "react-native";

import Header from "@/components/Header";
import Placeholder from "@/components/Placeholder";

export default function RouteScreen() {
  return (
    <View style={{ flex: 1 }}>
      <Header title="Route" subtitle="Get directions between buildings" />
      <Placeholder message="Building-to-building directions, including tunnel routes, will show up here." />
    </View>
  );
}

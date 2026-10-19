import { View } from "react-native";

import Header from "@/components/Header";
import Placeholder from "@/components/Placeholder";

export default function MapScreen() {
  return (
    <View style={{ flex: 1 }}>
      <Header title="Campus Map" subtitle="Northeastern University, Boston" />
      <Placeholder message="The interactive campus map will show up here." />
    </View>
  );
}

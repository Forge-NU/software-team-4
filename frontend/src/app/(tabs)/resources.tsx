import { View } from "react-native";

import Header from "@/components/Header";
import Placeholder from "@/components/Placeholder";

export default function ResourcesScreen() {
  return (
    <View style={{ flex: 1 }}>
      <Header title="Resources" subtitle="Bathrooms, printers, dining, and more" />
      <Placeholder message="Find bathrooms, printers, Husky Card spots, and accessibility features here." />
    </View>
  );
}

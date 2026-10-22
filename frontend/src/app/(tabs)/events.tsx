import { View } from "react-native";

import Header from "@/components/Header";
import Placeholder from "@/components/Placeholder";

export default function EventsScreen() {
  return (
    <View style={{ flex: 1 }}>
      <Header title="Events" subtitle="Campus events and what's happening" />
      <Placeholder message="Upcoming campus events will show up here." />
    </View>
  );
}

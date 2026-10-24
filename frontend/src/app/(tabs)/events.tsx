import { View } from "react-native";

import EventsScreen from "@/components/EventsScreen";
import Header from "@/components/Header";

export default function EventsTab() {
  return (
    <View style={{ flex: 1 }}>
      <Header title="Campus events" subtitle="What's happening around campus" />
      <EventsScreen />
    </View>
  );
}

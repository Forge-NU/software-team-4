import { View } from "react-native";

import AiChatScreen from "@/components/AiChatScreen";
import Header from "@/components/Header";

export default function AIScreen() {
  return (
    <View style={{ flex: 1 }}>
      <Header title="Ask AI" subtitle="Find places on campus" />
      <AiChatScreen />
    </View>
  );
}

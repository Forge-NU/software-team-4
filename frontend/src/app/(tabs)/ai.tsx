import { View } from "react-native";

import Header from "@/components/Header";
import Placeholder from "@/components/Placeholder";

export default function AIScreen() {
  return (
    <View style={{ flex: 1 }}>
      <Header title="AI Assistant" subtitle="Ask anything about campus" />
      <Placeholder message="Chat with the campus assistant here." />
    </View>
  );
}

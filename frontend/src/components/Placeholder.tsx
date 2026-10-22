import { StyleSheet, Text, View } from "react-native";

import { colors } from "@/constants/colors";

type PlaceholderProps = {
  message: string;
};

export default function Placeholder({ message }: PlaceholderProps) {
  return (
    <View style={styles.container}>
      <Text style={styles.heading}>Coming soon</Text>
      <Text style={styles.message}>{message}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 32,
    backgroundColor: colors.background,
  },
  heading: {
    fontSize: 18,
    fontWeight: "600",
    marginBottom: 6,
  },
  message: {
    fontSize: 14,
    color: colors.gray,
    textAlign: "center",
  },
});

import { useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from "react-native";
import { colors } from "@/constants/colors";
import BuildingInput from "./BuildingInput";
import MapPlaceholder, { COLORS } from "./MapPlaceholder";

export default function RoutePlannerScreen() {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [indoorOnly, setIndoorOnly] = useState(false);

  const canStart = from.trim().length > 0 && to.trim().length > 0;

  const handleStartRoute = () => {
    console.log("Start route", { from, to, indoorOnly });
  };

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView
        contentContainerStyle={styles.container}
        keyboardShouldPersistTaps="handled"
      >
        <MapPlaceholder start={from} end={to} />

        <BuildingInput
          label="From"
          placeholder="Starting building"
          value={from}
          onChangeText={setFrom}
          tunnelOnly={indoorOnly}
        />
        <BuildingInput
          label="To"
          placeholder="Destination building"
          value={to}
          onChangeText={setTo}
          returnKeyType="done"
          tunnelOnly={indoorOnly}
        />

        <View style={styles.checkboxRow}>
          <Text style={styles.checkboxLabel}>Indoor routing only</Text>
          <Switch
            value={indoorOnly}
            onValueChange={setIndoorOnly}
            trackColor={{ true: COLORS.walking }}
            accessibilityLabel="Indoor routing only"
          />
        </View>

        <Pressable
          onPress={handleStartRoute}
          disabled={!canStart}
          accessibilityRole="button"
          accessibilityState={{ disabled: !canStart }}
          style={({ pressed }) => [
            styles.button,
            !canStart && styles.buttonDisabled,
            pressed && canStart && styles.buttonPressed,
          ]}
        >
          <Text style={[styles.buttonText, !canStart && styles.buttonTextDisabled]}>
            Start route
          </Text>
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  container: { padding: 20, paddingBottom: 36, gap: 16 },
  checkboxRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  checkboxLabel: { fontSize: 16, color: COLORS.text },
  button: {
    backgroundColor: COLORS.walking,
    borderRadius: 8,
    paddingVertical: 14,
    alignItems: "center",
  },
  buttonPressed: { opacity: 0.85 },
  buttonDisabled: { backgroundColor: "#E3E6EA" },
  buttonText: { color: "#fff", fontSize: 16, fontWeight: "600" },
  buttonTextDisabled: { color: COLORS.muted },
});
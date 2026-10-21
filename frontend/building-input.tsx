import { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { searchBuildings } from "./data/buildings";
import { COLORS } from "./map-placeholder";

type Props = {
  label: string;
  placeholder: string;
  value: string;
  onChangeText: (text: string) => void;
  returnKeyType?: "next" | "done";
  tunnelOnly?: boolean;
};

export default function BuildingInput({
  label,
  placeholder,
  value,
  onChangeText,
  returnKeyType = "next",
  tunnelOnly = false,
}: Props) {
  const [focused, setFocused] = useState(false);
  const matches = focused ? searchBuildings(value, tunnelOnly) : [];
  const exactMatch =
    matches.length === 1 &&
    matches[0].name.toLowerCase() === value.trim().toLowerCase();
  const showList = matches.length > 0 && !exactMatch;

  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        style={styles.input}
        value={value}
        onChangeText={onChangeText}
        onFocus={() => setFocused(true)}
        onBlur={() => setTimeout(() => setFocused(false), 150)}
        placeholder={placeholder}
        placeholderTextColor={COLORS.muted}
        returnKeyType={returnKeyType}
        autoCorrect={false}
        accessibilityLabel={label}
      />
      {showList && (
        <View style={styles.list}>
          {matches.map((b) => (
            <Pressable
              key={b.id}
              style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
              onPress={() => {
                onChangeText(b.name);
                setFocused(false);
              }}
              accessibilityRole="button"
              accessibilityLabel={`${b.name}${b.tunnelConnected ? ", tunnel connected" : ""}`}
            >
              <Text style={styles.rowText}>{b.name}</Text>
              {b.tunnelConnected && <Text style={styles.badge}>Tunnel</Text>}
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: 6 },
  label: { fontSize: 14, fontWeight: "600", color: COLORS.text },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 12,
    fontSize: 16,
    color: COLORS.text,
  },
  list: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    overflow: "hidden",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.border,
    backgroundColor: "#fff",
  },
  rowPressed: { backgroundColor: COLORS.surface },
  rowText: { fontSize: 15, color: COLORS.text },
  badge: {
    fontSize: 12,
    fontWeight: "600",
    color: COLORS.tunnel,
    borderWidth: 1,
    borderColor: COLORS.tunnel,
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
});
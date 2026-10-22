import { SymbolView } from "expo-symbols";
import { StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { colors } from "@/constants/colors";

type HeaderProps = {
  title: string;
  subtitle?: string;
};

export default function Header({ title, subtitle }: HeaderProps) {
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.container, { paddingTop: insets.top + 12 }]}>
      <View style={styles.text}>
        <Text style={styles.title}>{title}</Text>
        {subtitle && <Text style={styles.subtitle}>{subtitle}</Text>}
      </View>

      {/* TODO: swap for the real logo from Figma once it's exported */}
      <View style={styles.logo}>
        <SymbolView
          name={{ ios: "map.fill", android: "map", web: "map" }}
          size={24}
          tintColor={colors.red}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: colors.red,
    paddingHorizontal: 20,
    paddingBottom: 16,
  },
  text: {
    flex: 1,
    marginRight: 12,
  },
  title: {
    color: colors.white,
    fontSize: 24,
    fontWeight: "700",
  },
  subtitle: {
    color: colors.white,
    fontSize: 14,
    opacity: 0.85,
    marginTop: 2,
  },
  logo: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: colors.white,
    alignItems: "center",
    justifyContent: "center",
  },
});

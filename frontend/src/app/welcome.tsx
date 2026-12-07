import { router, Stack } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";

import { colors } from "@/constants/colors";
import { useSession } from "@/state/session";

import Logo from "../components/Logo";

export default function Welcome() {
  const { continueAsGuest } = useSession();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleGuest = async () => {
    setError("");
    setLoading(true);
    try {
      await continueAsGuest();
    } catch (e) {
      setError((e as Error).message);
      setLoading(false);
    }
  };

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={styles.card}>
        <Logo />
        <Text style={styles.title}>Welcome</Text>

        <Pressable
          testID="sign-in-button"
          accessibilityRole="button"
          style={styles.primary}
          onPress={() => router.push("/sign-in")}
        >
          <Text style={styles.primaryText}>Sign In</Text>
        </Pressable>

        <Pressable
          testID="create-account-button"
          accessibilityRole="button"
          style={styles.primary}
          onPress={() => router.push("/create-account")}
        >
          <Text style={styles.primaryText}>Create Account</Text>
        </Pressable>

        <Pressable
          testID="guest-button"
          accessibilityRole="button"
          style={styles.secondary}
          onPress={handleGuest}
          disabled={loading}
        >
          {loading ? (
            <ActivityIndicator color={colors.red} />
          ) : (
            <Text style={styles.secondaryText}>Continue as Guest</Text>
          )}
        </Pressable>

        {error ? (
          <Text testID="guest-error" style={styles.error}>
            {error}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    justifyContent: "center",
    padding: 24,
    backgroundColor: colors.background,
  },
  card: {
    backgroundColor: colors.white,
    borderRadius: 16,
    padding: 24,
    gap: 12,
  },
  title: { fontSize: 28, fontWeight: "700", marginBottom: 8 },
  primary: {
    backgroundColor: colors.red,
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: "center",
  },
  primaryText: { color: colors.white, fontSize: 16, fontWeight: "600" },
  secondary: {
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.red,
    paddingVertical: 14,
    alignItems: "center",
  },
  secondaryText: { color: colors.red, fontSize: 16, fontWeight: "600" },
  error: { color: colors.red, fontSize: 13, textAlign: "center" },
});

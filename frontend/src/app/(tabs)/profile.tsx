import { Pressable, StyleSheet, Text, View } from "react-native";

import Header from "@/components/Header";
import { colors } from "@/constants/colors";
import { useSession } from "@/state/session";

export default function ProfileScreen() {
  const { session, logOut } = useSession();
  const isGuest = session?.user.is_anonymous ?? false;

  return (
    <View style={styles.screen}>
      <Header title="Profile" subtitle="Your account" />

      <View style={styles.content}>
        <View style={styles.card}>
          <Text style={styles.label}>Signed in as</Text>
          <Text testID="profile-user" style={styles.user}>
            {isGuest ? "Guest" : session?.user.email}
          </Text>
          {isGuest && (
            <Text style={styles.note}>
              Guest sessions end when you log out. Create an account to keep your info.
            </Text>
          )}
        </View>

        <Pressable
          testID="log-out-button"
          accessibilityRole="button"
          style={styles.button}
          onPress={logOut}
        >
          <Text style={styles.buttonText}>Log Out</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: 20, gap: 16 },
  card: {
    backgroundColor: colors.white,
    borderRadius: 16,
    padding: 20,
    gap: 4,
  },
  label: { fontSize: 13, color: colors.gray },
  user: { fontSize: 18, fontWeight: "600" },
  note: { fontSize: 13, color: colors.gray, marginTop: 8 },
  button: {
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.red,
    paddingVertical: 14,
    alignItems: "center",
  },
  buttonText: { color: colors.red, fontSize: 16, fontWeight: "600" },
});

import { router } from "expo-router";
import { Pressable, StyleSheet, Text } from "react-native";

import { colors } from "@/constants/colors";
import { useSession } from "@/state/session";

import AuthForm from "../components/AuthForm";

export default function SignIn() {
  const { signIn } = useSession();
  return (
    <AuthForm
      title="Sign In"
      submitLabel="Sign In"
      onSubmit={signIn}
      footer={
        <Pressable
          testID="forgot-password-link"
          accessibilityRole="link"
          onPress={() => router.push("/forgot-password")}
          style={styles.forgot}
        >
          <Text style={styles.forgotText}>Forgot password?</Text>
        </Pressable>
      }
    />
  );
}

const styles = StyleSheet.create({
  forgot: { alignItems: "center", marginTop: 4, paddingVertical: 8 },
  forgotText: { color: colors.red, fontSize: 15, fontWeight: "600" },
});

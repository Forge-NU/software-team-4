import * as Linking from "expo-linking";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { resetPassword } from "@/api/auth";
import { colors } from "@/constants/colors";
import { useSession } from "@/state/session";

import Logo from "../components/Logo";

const EXPIRED = "This reset link is invalid or has expired. Request a new one.";

export function recoveryToken(url: string | null | undefined, param?: string | string[]) {
  const named = (Array.isArray(param) ? param[0] : param)?.trim();
  if (named) return named;
  if (!url) return null;
  const hash = url.includes("#") ? url.slice(url.indexOf("#") + 1) : "";
  const query = url.includes("?") ? url.slice(url.indexOf("?") + 1).split("#")[0] : "";
  return new URLSearchParams(hash).get("access_token") || new URLSearchParams(query).get("access_token");
}

export default function ResetPassword() {
  const params = useLocalSearchParams<{ access_token?: string | string[] }>();
  const { signIn, logOut, session } = useSession();
  const [link, setLink] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [confirmError, setConfirmError] = useState("");
  const [formError, setFormError] = useState("");
  const [loading, setLoading] = useState(false);
  const [updated, setUpdated] = useState(false);
  const token = recoveryToken(link, params.access_token);

  useEffect(() => {
    if (updated && session && !session.user.is_anonymous) router.replace("/");
  }, [updated, session]);

  useEffect(() => {
    let active = true;
    void Linking.getInitialURL().then((initial) => {
      if (active && initial) setLink(initial);
    });
    const subscription = Linking.addEventListener("url", (event) => setLink(event.url));
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);

  const requestAnother = async () => {
    if (session) await logOut();
    router.replace("/forgot-password");
  };

  const handleSubmit = async () => {
    let newPasswordError = "";
    if (!password.trim()) newPasswordError = "Password is required";
    else if (password.length < 6) newPasswordError = "Password must be at least 6 characters";
    const newConfirmError = password !== confirm ? "Passwords do not match" : "";
    setPasswordError(newPasswordError);
    setConfirmError(newConfirmError);
    setFormError("");
    if (!token || newPasswordError || newConfirmError) return;

    setLoading(true);
    try {
      const email = await resetPassword(token, password);
      if (!email) {
        setFormError("Password updated. Sign in with your new password.");
        setLoading(false);
        return;
      }
      await signIn(email, password);
      setUpdated(true);
    } catch (e) {
      setFormError((e as Error).message);
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.card}>
          <Logo />
          <Text style={styles.title}>Choose a new password</Text>
          {!token ? (
            <Text testID="reset-link-error" style={styles.error}>{EXPIRED}</Text>
          ) : (
            <>
              <TextInput
                testID="password-input"
                accessibilityLabel="New password"
                style={[styles.input, passwordError ? styles.inputError : null]}
                placeholder="New password"
                value={password}
                onChangeText={setPassword}
                secureTextEntry
                autoCapitalize="none"
              />
              {passwordError ? <Text style={styles.error}>{passwordError}</Text> : null}
              <TextInput
                testID="confirm-password-input"
                accessibilityLabel="Confirm new password"
                style={[styles.input, confirmError ? styles.inputError : null]}
                placeholder="Confirm new password"
                value={confirm}
                onChangeText={setConfirm}
                secureTextEntry
                autoCapitalize="none"
              />
              {confirmError ? <Text testID="confirm-error" style={styles.error}>{confirmError}</Text> : null}
              {formError ? <Text testID="form-error" style={styles.error}>{formError}</Text> : null}
              <Pressable
                testID="submit-button"
                accessibilityRole="button"
                style={styles.button}
                onPress={() => void handleSubmit()}
                disabled={loading}
              >
                {loading ? (
                  <ActivityIndicator color={colors.white} />
                ) : (
                  <Text style={styles.buttonText}>Update password</Text>
                )}
              </Pressable>
            </>
          )}
          <Pressable
            testID="request-new-link"
            accessibilityRole="link"
            onPress={() => void requestAnother()}
            style={styles.back}
          >
            <Text style={styles.backText}>Request a new link</Text>
          </Pressable>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { flexGrow: 1, justifyContent: "center", padding: 24 },
  card: { backgroundColor: colors.white, borderRadius: 16, padding: 24, gap: 8 },
  title: { fontSize: 24, fontWeight: "700", marginBottom: 8 },
  input: {
    borderWidth: 1,
    borderColor: "#D9D9D9",
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    backgroundColor: colors.white,
  },
  inputError: { borderColor: colors.red },
  error: { color: colors.red, fontSize: 13 },
  button: {
    backgroundColor: colors.red,
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: "center",
    marginTop: 8,
  },
  buttonText: { color: colors.white, fontSize: 16, fontWeight: "600" },
  back: { alignItems: "center", marginTop: 4, paddingVertical: 8 },
  backText: { color: colors.red, fontSize: 15, fontWeight: "600" },
});

import { router } from "expo-router";
import { useState } from "react";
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

import { requestPasswordReset } from "@/api/auth";
import { colors } from "@/constants/colors";

import Logo from "../components/Logo";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SENT = "Check your email for a link to reset your password.";

export default function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [emailError, setEmailError] = useState("");
  const [formError, setFormError] = useState("");
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async () => {
    const trimmedEmail = email.trim();
    const newEmailError = !trimmedEmail
      ? "Email is required"
      : EMAIL_PATTERN.test(trimmedEmail)
        ? ""
        : "Enter a valid email";
    setEmailError(newEmailError);
    setFormError("");
    if (newEmailError) return;

    setLoading(true);
    try {
      await requestPasswordReset(trimmedEmail);
      setSent(true);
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
          <Text style={styles.title}>Forgot password</Text>
          {sent ? (
            <Text testID="reset-sent" style={styles.note}>{SENT}</Text>
          ) : (
            <>
              <Text style={styles.note}>
                Enter the email on your account. We’ll send a link to choose a new password.
              </Text>
              <TextInput
                testID="email-input"
                accessibilityLabel="Email"
                style={[styles.input, emailError ? styles.inputError : null]}
                placeholder="Email"
                value={email}
                onChangeText={setEmail}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
              />
              {emailError ? (
                <Text testID="email-error" style={styles.error}>{emailError}</Text>
              ) : null}
              {formError ? (
                <Text testID="form-error" style={styles.error}>{formError}</Text>
              ) : null}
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
                  <Text style={styles.buttonText}>Send reset link</Text>
                )}
              </Pressable>
            </>
          )}
          <Pressable
            testID="back-to-sign-in"
            accessibilityRole="link"
            onPress={() => router.replace("/sign-in")}
            style={styles.back}
          >
            <Text style={styles.backText}>Back to sign in</Text>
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
  note: { color: "#292D38", fontSize: 15, lineHeight: 21 },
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

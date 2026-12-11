import { router } from "expo-router";
import { useState, type ReactNode } from "react";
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

import { colors } from "@/constants/colors";

import Logo from "./Logo";
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type Props = {
  title: string;
  submitLabel: string;
  onSubmit: (email: string, password: string) => Promise<void>;
  minPasswordLength?: number;
  footer?: ReactNode;
};

export default function AuthForm({ title, submitLabel, onSubmit, minPasswordLength, footer }: Props) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [emailError, setEmailError] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [formError, setFormError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async () => {
    const trimmedEmail = email.trim();
    let newEmailError = "";
    if (!trimmedEmail) newEmailError = "Email is required";
    else if (!EMAIL_PATTERN.test(trimmedEmail)) newEmailError = "Enter a valid email";

    let newPasswordError = "";
    if (!password.trim()) newPasswordError = "Password is required";
    else if (minPasswordLength && password.length < minPasswordLength) {
      newPasswordError = `Password must be at least ${minPasswordLength} characters`;
    }

    setEmailError(newEmailError);
    setPasswordError(newPasswordError);
    setFormError("");
    if (newEmailError || newPasswordError) return;

    setLoading(true);
    try {
      await onSubmit(trimmedEmail, password);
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
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <Pressable
          testID="back-button"
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={() => router.replace("/welcome")}
          style={styles.back}
        >
          <Text style={styles.backText}>← Back</Text>
        </Pressable>
        <View style={styles.card}>
          <Logo />
          <Text style={styles.title}>{title}</Text>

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
            <Text testID="email-error" style={styles.error}>
              {emailError}
            </Text>
          ) : null}

          <TextInput
            testID="password-input"
            accessibilityLabel="Password"
            style={[styles.input, passwordError ? styles.inputError : null]}
            placeholder="Password"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoCapitalize="none"
          />
          {passwordError ? (
            <Text testID="password-error" style={styles.error}>
              {passwordError}
            </Text>
          ) : null}

          {formError ? (
            <Text testID="form-error" style={styles.error}>
              {formError}
            </Text>
          ) : null}

          <Pressable
            testID="submit-button"
            accessibilityRole="button"
            style={styles.button}
            onPress={handleSubmit}
            disabled={loading}
          >
            {loading ? (
              <ActivityIndicator color={colors.white} />
            ) : (
              <Text style={styles.buttonText}>{submitLabel}</Text>
            )}
          </Pressable>
          {footer}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    flexGrow: 1,
    justifyContent: "center",
    padding: 24,
  },
  back: { alignSelf: "flex-start", marginBottom: 12, paddingVertical: 6, paddingRight: 12 },
  backText: { color: colors.red, fontSize: 16, fontWeight: "600" },
  card: {
    backgroundColor: colors.white,
    borderRadius: 16,
    padding: 24,
    gap: 8,
  },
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
});

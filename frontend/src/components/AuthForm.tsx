import { useState } from "react";
import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { colors } from "@/constants/colors";
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type Props = {
  title: string;
  submitLabel: string;
};

export default function AuthForm({ title, submitLabel }: Props) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [emailError, setEmailError] = useState("");
  const [passwordError, setPasswordError] = useState("");

  const handleSubmit = () => {
    const trimmedEmail = email.trim();
    if (!trimmedEmail) setEmailError("Email is required");
    else if (!EMAIL_PATTERN.test(trimmedEmail)) setEmailError("Enter a valid email");
    else setEmailError("");
    setPasswordError(password.trim() ? "" : "Password is required");
  };

  return (
    <View style={styles.screen}>
      <View style={styles.card}>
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

        <Pressable
          testID="submit-button"
          accessibilityRole="button"
          style={styles.button}
          onPress={handleSubmit}
        >
          <Text style={styles.buttonText}>{submitLabel}</Text>
        </Pressable>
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

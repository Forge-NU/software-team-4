import { Image, StyleSheet } from "react-native";

// Width / height of the exported artwork (assets/images/husky-nav-logo*.png).
const ASPECT_RATIO = 876 / 762;

export const ONBOARDING_LOGO_SIZE = 160;

type Props = {
  /** Rendered width in points; height follows the artwork's aspect ratio. */
  size?: number;
};

export default function Logo({ size = ONBOARDING_LOGO_SIZE }: Props) {
  return (
    <Image
      testID="husky-nav-logo"
      source={require("../../assets/images/husky-nav-logo.png")}
      accessible
      accessibilityLabel="HuskyNav logo"
      resizeMode="contain"
      style={[styles.logo, { width: size }]}
    />
  );
}

const styles = StyleSheet.create({
  logo: {
    alignSelf: "center",
    maxWidth: "100%",
    height: undefined,
    aspectRatio: ASPECT_RATIO,
  },
});

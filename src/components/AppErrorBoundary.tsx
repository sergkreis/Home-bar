import { Component, PropsWithChildren, ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { renderCode, reportAppError, type RenderCode } from "../utils/errorReporting";
import { FeedbackLink } from "./FeedbackLink";
import { colors, fonts, pressed, radii, spacing } from "../theme";

type AppErrorBoundaryState = {
  hasError: boolean;
  code?: RenderCode;
};

export class AppErrorBoundary extends Component<PropsWithChildren, AppErrorBoundaryState> {
  state: AppErrorBoundaryState = {
    hasError: false,
  };

  static getDerivedStateFromError(error: unknown): AppErrorBoundaryState {
    // Never retain an exception, stack, component name or user-supplied message.
    return {
      hasError: true,
      code: renderCode(error),
    };
  }

  componentDidCatch(error: unknown) {
    reportAppError(error);
  }

  private reload = () => {
    if (typeof window !== "undefined" && typeof window.location?.reload === "function") {
      window.location.reload();
      return;
    }

    this.setState({ hasError: false });
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <ScrollView style={{ flex: 1, backgroundColor: colors.background }} contentContainerStyle={styles.screen}>
        <View style={styles.panel}>
          <Text style={styles.eyebrow}>Домашний бар</Text>
          <Text accessibilityRole="header" style={styles.title}>Что-то пошло не так</Text>
          <Text style={styles.text}>
            Не удалось показать экран. Попробуй ещё раз или сообщи об ошибке.
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={this.reload}
            style={({ pressed: isPressed }) => [
              styles.button,
              isPressed && { opacity: pressed.opacity },
            ]}
          >
            <Text style={styles.buttonText}>Перезагрузить приложение</Text>
          </Pressable>
          <FeedbackLink code={this.state.code} />
        </View>
      </ScrollView>
    );
  }
}

const styles = StyleSheet.create({
  screen: {
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.background,
    padding: spacing.xl,
  },
  panel: {
    width: "100%",
    maxWidth: 560,
    backgroundColor: colors.surfaceTranslucentStrong,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.accentBorderSoft,
    padding: spacing.xl,
    gap: spacing.md,
  },
  eyebrow: {
    color: colors.teal,
    fontSize: 12,
    fontWeight: "800",
    textTransform: "uppercase",
  },
  title: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 34,
    fontWeight: "800",
    lineHeight: 39,
  },
  text: {
    color: colors.textMuted,
    fontSize: 15,
    lineHeight: 22,
  },
  button: {
    minHeight: 50,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    borderRadius: radii.md,
    backgroundColor: colors.accent,
    paddingHorizontal: 16,
    paddingVertical: 12,
    marginTop: spacing.sm,
  },
  buttonText: {
    color: colors.textOnAccent,
    fontSize: 14,
    fontWeight: "800",
  },
});

import { useState } from "react";
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { expo } from "../../app.json";
import { colors } from "../theme";
import { DiagnosticCode, feedbackAddress, feedbackDraft, openFeedbackDraft } from "../utils/feedback";

export function FeedbackLink({ code }: { code?: DiagnosticCode }) {
  const [draft, setDraft] = useState<ReturnType<typeof feedbackDraft> | null>(null);
  const [failed, setFailed] = useState(false);

  function preview(reason?: DiagnosticCode) {
    setFailed(false);
    setDraft(feedbackDraft(reason, Platform.OS));
  }

  function close() {
    setDraft(null);
  }

  async function confirm() {
    if (!draft) return;
    if (!(await openFeedbackDraft(draft, true))) setFailed(true);
    // Keep the preview available: browsers can silently ignore mailto links.
  }

  return (
    <View style={styles.section}>
      <Text style={styles.version}>Версия {expo.version}</Text>
      <Pressable accessibilityRole="button" style={styles.action} onPress={() => preview(code ?? "MANUAL")}>
        <Text style={styles.link}>Сообщить об ошибке</Text>
      </Pressable>
      {!code && (
        <Pressable accessibilityRole="button" style={styles.action} onPress={() => preview()}>
          <Text style={styles.link}>Предложить улучшение</Text>
        </Pressable>
      )}
      {draft && (
        <Modal transparent onRequestClose={close} visible>
          <View style={styles.backdrop}>
            <ScrollView style={styles.panel} contentContainerStyle={styles.content}>
              <Text accessibilityRole="header" style={styles.heading}>Предпросмотр письма</Text>
              <Text selectable style={styles.text}>Кому: {feedbackAddress}</Text>
              <Text selectable style={styles.text}>Тема: {draft.subject}</Text>
              <Text selectable style={styles.text}>{draft.body}</Text>
              <Text style={styles.text}>
                Допиши письмо в почте без паролей и кодов. Ты сам решаешь, отправлять ли его. Получатель увидит твой адрес. Если почта не открылась, скопируй текст и адрес выше.
              </Text>
              {failed && <Text accessibilityRole="alert" style={styles.error}>Не удалось открыть почту. Скопируй адрес и текст выше.</Text>}
              <Pressable accessibilityRole="button" style={styles.action} onPress={confirm}>
                <Text style={styles.link}>Открыть черновик в почте</Text>
              </Pressable>
              <Pressable accessibilityRole="button" style={styles.action} onPress={close}>
                <Text style={styles.text}>Отмена</Text>
              </Pressable>
            </ScrollView>
          </View>
        </Modal>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { borderTopWidth: 1, borderTopColor: colors.borderMuted, paddingTop: 12 },
  version: { color: colors.textMuted, fontSize: 13 },
  action: { minHeight: 44, justifyContent: "center", paddingVertical: 8 },
  link: { color: colors.teal, fontWeight: "700", fontSize: 14, textDecorationLine: "underline" },
  backdrop: { flex: 1, padding: 18, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(0,0,0,0.8)" },
  panel: { flexGrow: 0, width: "100%", maxWidth: 520, maxHeight: "90%", backgroundColor: colors.surface, borderRadius: 16 },
  content: { padding: 20, gap: 12 },
  heading: { color: colors.text, fontSize: 21, fontWeight: "800" },
  text: { color: colors.text, fontSize: 15, lineHeight: 22 },
  error: { color: colors.danger },
});

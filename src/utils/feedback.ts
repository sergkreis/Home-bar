import { Linking } from "react-native";
import { sessionReport, type RenderCode } from "./errorReporting";
import { expo } from "../../app.json";

export const feedbackAddress = "sergkreis@gmail.com";
export type DiagnosticCode = RenderCode | "MANUAL";

export function feedbackDraft(code: DiagnosticCode | undefined, os: string) {
  if (!code) {
    return { subject: "Отзыв о приложении «Домашний бар»", body: "Что я предлагаю улучшить и почему:" };
  }
  const counts = Object.entries(sessionReport())
    .filter(([, count]) => count > 0)
    .map(([key, count]) => `${key}: ${count}`)
    .join(", ");
  const summary = counts ? `\r\nСбои за сеанс: ${counts}` : "";
  const platform = os === "android" ? "Android" : os === "ios" ? "iOS" : "Веб";
  const safeCode = code === "RENDER_TYPE" || code === "RENDER_RANGE" || code === "RENDER" ? code : "MANUAL";
  return {
    subject: "Ошибка в приложении «Домашний бар»",
    body: `Версия: ${expo.version}\r\nПлатформа: ${platform}\r\nКод: ${safeCode}${summary}\r\n\r\nЧто произошло и как повторить:`,
  };
}

export async function openFeedbackDraft(
  draft: ReturnType<typeof feedbackDraft>,
  consent: boolean,
  open: typeof Linking.openURL = (url: string) => Linking.openURL(url),
) {
  if (!consent) return false;
  try {
    await open(`mailto:${feedbackAddress}?subject=${encodeURIComponent(draft.subject)}&body=${encodeURIComponent(draft.body)}`);
    return true;
  } catch {
    return false;
  }
}

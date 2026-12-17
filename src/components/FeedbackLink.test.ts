import type { Component } from "react";
import { expect, it, vi } from "vitest";
import { Linking } from "react-native";
import * as React from "react";
import { AppErrorBoundary } from "./AppErrorBoundary";
import { feedbackDraft, openFeedbackDraft } from "../utils/feedback";

vi.mock("react-native", () => ({
  Text: "Text", Pressable: "Pressable", View: "View", Modal: "Modal", ScrollView: "ScrollView",
  Linking: { openURL: vi.fn() }, Platform: { OS: "android" },
  StyleSheet: { create: (styles: unknown) => styles },
}));

it("does not log or transmit exceptions even if a legacy endpoint is set", () => {
  vi.stubEnv("EXPO_PUBLIC_ERROR_REPORT_ENDPOINT", "https://example.invalid");
  const post = vi.fn().mockResolvedValue({});
  vi.stubGlobal("fetch", post);
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    const error = new TypeError("alice@example.org access_token=secret");
    const boundary = new AppErrorBoundary({});
    (boundary as Component).componentDidCatch?.(error, { componentStack: "private" });
    expect(post).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
    expect(Linking.openURL).not.toHaveBeenCalled();
    expect(AppErrorBoundary.getDerivedStateFromError(error)).toEqual({ hasError: true, code: "RENDER_TYPE" });
  } finally {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    log.mockRestore();
  }
});

it("opens only the previewed draft with consent and handles missing mail apps", async () => {
  const open = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("no handler"));
  const draft = feedbackDraft("RENDER_TYPE", "android");
  expect(draft.body).toContain("RENDER_TYPE");
  expect(draft.body).toContain("Android");
  expect(await openFeedbackDraft(draft, false, open)).toBe(false);
  expect(open).not.toHaveBeenCalled();
  expect(await openFeedbackDraft(draft, true, open)).toBe(true);
  expect(open).toHaveBeenCalledWith(`mailto:sergkreis@gmail.com?subject=${encodeURIComponent(draft.subject)}&body=${encodeURIComponent(draft.body)}`);
  expect(await openFeedbackDraft(draft, true, open)).toBe(false);
});

it("preserves the Linking receiver when opening a draft by default", async () => {
  vi.mocked(Linking.openURL).mockImplementationOnce(function (this: unknown, url: string) {
    if (this !== Linking) throw new TypeError("Unbound Linking.openURL");
    return Promise.resolve(url);
  });
  try {
    expect(await openFeedbackDraft(feedbackDraft(undefined, "android"), true)).toBe(true);
    expect(Linking.openURL).toHaveBeenCalledWith(expect.stringMatching(/^mailto:/));
  } finally {
    vi.mocked(Linking.openURL).mockReset();
  }
});

it("keeps personal data and arbitrary diagnostic strings out of mail", () => {
  const secret = "alice@example.org access_token=private";
  const draft = feedbackDraft(secret as never, secret);
  expect(JSON.stringify(draft)).not.toMatch(/alice|access_token|private/);
  expect(feedbackDraft(undefined, "web").subject).toContain("Отзыв");
});

it("offers feedback and crash reporting without opening mail on render", () => {
  vi.stubGlobal("React", React);
  try {
    const boundary = new AppErrorBoundary({});
    boundary.state = AppErrorBoundary.getDerivedStateFromError(new Error("secret"));
    const renderNames = (node: unknown) => JSON.stringify(node, (key, value) =>
      key === "type" && typeof value === "function" ? value.name : value);

    expect(renderNames(boundary.render())).toContain("FeedbackLink");
    expect(Linking.openURL).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});

it("includes only fixed counters in bug previews, not in suggestions", async () => {
  const { reportAppError } = await import("../utils/errorReporting");
  reportAppError(new RangeError("sensitive"));
  expect(feedbackDraft("MANUAL", "ios").body).toContain("RENDER_RANGE: 1");
  expect(feedbackDraft("MANUAL", "ios").body).not.toContain("sensitive");
  expect(feedbackDraft(undefined, "ios").body).not.toContain("RENDER");
});

import { describe, expect, it, vi } from "vitest";
vi.mock("react-native", () => ({ Linking: { openURL: vi.fn() }, Pressable: {}, StyleSheet: { create: (x: unknown) => x }, Text: {}, View: {} }));
vi.mock("../theme", () => ({ colors: { teal: "teal", danger: "red" }, pressed: { opacity: 0.7 } }));
import { openPrivacyPolicy, PRIVACY_URL } from "./PrivacyLink";
import { Linking } from "react-native";

describe("privacy link", () => {
  it("keeps the native receiver when opening the policy", async () => {
    vi.mocked(Linking.openURL).mockImplementationOnce(async function (this: unknown, url: string) {
      if (this !== Linking) throw new Error("missing native receiver");
      return url;
    });
    expect(await openPrivacyPolicy()).toBe(true);
    expect(Linking.openURL).toHaveBeenCalledWith(PRIVACY_URL);
  });

  it("opens the published policy URL and reports a failed browser handoff", async () => {
    const open = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("no handler"));
    expect(await openPrivacyPolicy(open)).toBe(true);
    expect(await openPrivacyPolicy(open)).toBe(false);
    expect(open).toHaveBeenCalledTimes(2);
    expect(open).toHaveBeenCalledWith(PRIVACY_URL);
  });
});

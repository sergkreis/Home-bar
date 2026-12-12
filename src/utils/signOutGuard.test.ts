import { describe, expect, it } from "vitest";
import * as guard from "./signOutGuard";

describe("sign-out decision", () => {
  it("requires consent before discarding pending changes", () => {
    for (const status of ["syncing", "error"] as const) {
      expect(guard.signOutDecision(status, "remote", false, false)).toBe("confirm");
      expect(guard.signOutDecision("remote", status, false, false)).toBe("confirm");
      expect(guard.signOutDecision("remote", status, false, true)).toBe("leave");
    }
  });
  it("leaves synced accounts immediately but not during another command", () => {
    expect(guard.signOutDecision("remote", "remote", false, false)).toBe("leave");
    expect(guard.signOutDecision("remote", "remote", true, true)).toBe("wait");
  });
});

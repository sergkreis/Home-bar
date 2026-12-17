import { expect, it, vi } from "vitest";
import * as diagnostics from "./errorReporting";

it("stores only a bounded session summary of render failures without network or logs", () => {
  vi.stubEnv("EXPO_PUBLIC_ERROR_REPORT_ENDPOINT", "https://example.invalid");
  const post = vi.fn().mockResolvedValue({});
  vi.stubGlobal("fetch", post);
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    for (const error of [new TypeError("private"), new RangeError("token"), "secret"]) {
      diagnostics.reportAppError(error);
    }
    expect(post).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
    expect(diagnostics.sessionReport()).toEqual({ RENDER_TYPE: 1, RENDER_RANGE: 1, RENDER: 1 });
    for (let i = 0; i < 110; i++) diagnostics.reportAppError(null);
    expect(diagnostics.sessionReport().RENDER).toBe(99);
  } finally {
    log.mockRestore();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  }
});

import { beforeEach, expect, it, vi } from "vitest";
import { AccountIsolationHookHarness, accountIsolationDeferred } from "./accountIsolationHookHarness";
import { Platform } from "react-native";
import { useAuth } from "./useAuth";

const mocks = vi.hoisted(() => ({
  auth: {
    onAuthStateChange: vi.fn(), getSession: vi.fn(), exchangeCodeForSession: vi.fn(),
    resetPasswordForEmail: vi.fn(), verifyOtp: vi.fn(), updateUser: vi.fn(),
  },
  getInitialURL: vi.fn(), addEventListener: vi.fn(),
}));
vi.mock("react", async () => (await import("./accountIsolationHookHarness")).accountIsolationReact);
vi.mock("react-native", () => ({ Platform: { OS: "android" }, Linking: mocks }));
vi.mock("../services/accountCache", () => ({ activateAccountCache: vi.fn() }));
vi.mock("../lib/supabase", () => ({
  isSupabaseConfigured: true, supabase: { auth: mocks.auth },
  clearTransientSupabaseSessionIfNeeded: async () => {},
}));
const session = { user: { id: "one", email: "one@example.org" } };
const callback = "inmybar://auth/callback";
const emit = (event: string, value: unknown) => mocks.auth.onAuthStateChange.mock.calls[0][0](event, value);
const open = (url: string) => mocks.addEventListener.mock.calls[0][1]({ url });

beforeEach(() => {
  vi.resetAllMocks();
  mocks.auth.getSession.mockResolvedValue({ data: { session: null } });
  mocks.getInitialURL.mockResolvedValue(null);
  mocks.addEventListener.mockReturnValue({ remove: vi.fn() });
  mocks.auth.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } });
});

it.each(["ok", "expired"])("handles a cold web PKCE callback (%s) after subscribing", async (code) => {
  Object.assign(Platform, { OS: "web" });
  const replaceState = vi.fn();
  vi.stubGlobal("window", { location: new URL(`https://example.test/?code=${code}`), history: { replaceState } });
  const hook = new AccountIsolationHookHarness(useAuth);
  try {
    mocks.auth.exchangeCodeForSession.mockImplementation(async () => {
      if (code === "expired") return { error: { message: "PRIVATE" } };
      emit("SIGNED_IN", session);
      return { data: { session, redirectType: "recovery" } };
    });
    hook.render();
    await hook.settle();
    expect(mocks.auth.exchangeCodeForSession).toHaveBeenCalledExactlyOnceWith(code);
    expect(replaceState).toHaveBeenCalledOnce();
    expect(hook.result).toMatchObject({
      authMode: code === "ok" ? "update-password" : "reset-password",
      isAuthModalVisible: true,
      authError: code === "ok" ? null : expect.stringMatching(/новое письмо/),
    });
  } finally {
    hook.unmount();
    vi.unstubAllGlobals();
    Object.assign(Platform, { OS: "android" });
  }
});

it.each(["cold", "warm"])("opens a visible retry then a clean password dialog on %s start", async (start) => {
  const bad = `${callback}#error=PRIVATE`;
  if (start === "cold") mocks.getInitialURL.mockResolvedValue(bad);
  const hook = new AccountIsolationHookHarness(useAuth);
  hook.render();
  await hook.settle();
  if (start === "warm") open(bad);
  await hook.settle();
  expect(hook.result).toMatchObject({ authMode: "reset-password", authError: expect.stringMatching(/новое письмо/), isAuthModalVisible: true });
  hook.result.closeAuthModal();
  hook.flush();
  expect(hook.result.isAuthModalVisible).toBe(false);
  mocks.auth.exchangeCodeForSession.mockImplementation(async () => {
    emit("PASSWORD_RECOVERY", session);
    return { data: { session, redirectType: "recovery" } };
  });
  open(`${callback}?code=ok`);
  await hook.settle();
  expect(hook.result).toMatchObject({ authMode: "update-password", authError: null, isAuthModalVisible: true });
  emit("SIGNED_IN", { user: { id: "different" } });
  hook.flush();
  expect(hook.result.isAuthModalVisible).toBe(false);
  await hook.result.updatePassword("new-password");
  expect(mocks.auth.updateUser).not.toHaveBeenCalled();
  hook.unmount();
});

it("rejects a password submission captured before a second recovery", async () => {
  const hook = new AccountIsolationHookHarness(useAuth);
  hook.render();
  await hook.settle();
  emit("PASSWORD_RECOVERY", session);
  hook.flush();
  const submitOld = hook.result.updatePassword;
  const second = { user: { id: "two" } };
  emit("PASSWORD_RECOVERY", second);
  hook.flush();
  mocks.auth.getSession.mockResolvedValue({ data: { session: second } });
  await submitOld("new-password");
  expect(mocks.auth.updateUser).not.toHaveBeenCalled();
  hook.unmount();
});

it("does not replace a recovery prompt with an older reset response", async () => {
  const deferred = accountIsolationDeferred<unknown>();
  mocks.auth.resetPasswordForEmail.mockReturnValue(deferred.promise);
  const hook = new AccountIsolationHookHarness(useAuth);
  hook.render();
  await hook.settle();
  const pending = hook.result.resetPassword(session.user.email);
  emit("PASSWORD_RECOVERY", session);
  deferred.resolve({ error: { message: "PRIVATE" } });
  await pending;
  hook.flush();
  expect(hook.result).toMatchObject({ authMode: "update-password", authError: null, isAuthLoading: false });
  hook.unmount();
});

it("does not reopen a dismissed dialog on a stale OTP event", async () => {
  const pending = accountIsolationDeferred<unknown>();
  mocks.auth.verifyOtp.mockReturnValue(pending.promise);
  const hook = new AccountIsolationHookHarness(useAuth);
  hook.render();
  await hook.settle();
  hook.result.openAuthModal();
  hook.result.setAuthMode("reset-password");
  const checking = hook.result.verifyCode(session.user.email, "012345");
  await hook.settle();
  hook.result.closeAuthModal();
  emit("PASSWORD_RECOVERY", session);
  pending.resolve({ data: { session } });
  await checking;
  hook.flush();
  expect(hook.result).toMatchObject({ authMode: "sign-in", isAuthModalVisible: false, authUser: null });
  hook.unmount();
});

it("accepts a verified manual code even when SDK emits SIGNED_IN", async () => {
  const hook = new AccountIsolationHookHarness(useAuth);
  hook.render();
  await hook.settle();
  mocks.auth.verifyOtp.mockImplementation(async () => {
    emit("SIGNED_IN", session);
    return { data: { session } };
  });
  await hook.result.verifyCode(session.user.email, "012345");
  hook.flush();
  expect(hook.result).toMatchObject({ authMode: "update-password", isAuthModalVisible: true });
  mocks.auth.getSession.mockResolvedValue({ data: { session } });
  mocks.auth.updateUser.mockResolvedValue({ error: null });
  await hook.result.updatePassword("new-password");
  hook.flush();
  expect(hook.result.isAuthModalVisible).toBe(false);
  expect(mocks.auth.updateUser).toHaveBeenCalledOnce();
  hook.unmount();
});

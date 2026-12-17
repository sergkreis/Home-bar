import { expect, it, vi } from "vitest";
import { AccountIsolationHookHarness } from "../hooks/accountIsolationHookHarness";
import { AuthModal } from "./AuthModal";

vi.mock("react", async () => (await import("../hooks/accountIsolationHookHarness")).accountIsolationReact);
vi.mock("react-native", () => ({
  Platform: { OS: "android" }, StyleSheet: { create: (styles: unknown) => styles },
  Modal: "Modal", KeyboardAvoidingView: "KeyboardAvoidingView", ScrollView: "ScrollView",
  Text: "Text", TextInput: "TextInput", View: "View", Pressable: "Pressable",
}));
vi.mock("./PrivacyLink", () => ({ PrivacyLink: "PrivacyLink" }));
vi.mock("lucide-react-native/dist/cjs/icons/eye", () => ({ default: "Eye" }));
vi.mock("lucide-react-native/dist/cjs/icons/eye-off", () => ({ default: "EyeOff" }));
vi.mock("../theme", () => ({ colors: {}, pressed: {}, radii: {}, spacing: {} }));

type Field = { accessibilityLabel: string; value: string; onChangeText: (text: string) => void; onSubmitEditing: () => void };
function fields(node: unknown): Field[] {
  if (Array.isArray(node)) return node.flatMap(fields);
  if (!node || typeof node !== "object" || !("props" in node)) return [];
  const props = node.props as Partial<Field> & { children?: unknown };
  return props.onChangeText ? [props as Field] : fields(props.children);
}

it("keeps email-only reset, clears codes on edits and never carries an old password into recovery", () => {
  const props: Parameters<typeof AuthModal>[0] = {
    authMode: "sign-in", authError: null, authMessage: null, visible: true, isAuthLoading: false,
    onClose: vi.fn(), onResetPassword: vi.fn(), onSetAuthMode: vi.fn(), onVerifyCode: vi.fn(),
    onSignIn: vi.fn(), onSignUp: vi.fn(), onUpdatePassword: vi.fn(),
  };
  const view = new AccountIsolationHookHarness(() => AuthModal(props));
  const field = (label: string) => {
    view.flush();
    const input = fields(view.result).find((item) => item.accessibilityLabel === label);
    expect(input, label).toBeDefined();
    return input!;
  };
  view.render();
  field("Пароль").onChangeText("old-password");
  props.authMode = "reset-password";
  view.render();
  field("Email").onChangeText("one@example.org");
  field("Email").onSubmitEditing();
  expect(props.onResetPassword).toHaveBeenCalledOnce();
  const code = () => field("Код из письма");
  code().onChangeText("123");
  code().onSubmitEditing();
  expect(props.onVerifyCode).not.toHaveBeenCalled();
  expect(props.onResetPassword).toHaveBeenCalledOnce();
  field("Email").onChangeText("two@example.org");
  expect(code().value).toBe("");
  code().onChangeText("012345");
  code().onSubmitEditing();
  expect(props.onVerifyCode).toHaveBeenCalledWith("two@example.org", "012345");
  expect(code().value).toBe("");
  code().onChangeText("012345");
  props.visible = false;
  view.render();
  props.visible = true;
  view.render();
  expect(code().value).toBe("");
  props.authMode = "update-password";
  view.render();
  expect(field("Новый пароль").value).toBe("");
  view.unmount();
});

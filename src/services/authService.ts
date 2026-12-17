import { AuthError, Session, User } from "@supabase/supabase-js";
import { Linking, Platform } from "react-native";
import { clearAccountCaches } from "./accountCache";

import {
  clearPersistedSupabaseSession,
  clearSupabaseSessionTransientMarker,
  clearTransientSupabaseSessionIfNeeded,
  markSupabaseSessionTransient,
  supabase,
} from "../lib/supabase";

export type AuthCommandResult = {
  error?: string;
  message?: string;
  recoveryUserId?: string;
};

const AUTH_REQUEST_TIMEOUT_MS = 15000;
const AUTH_REQUEST_TIMEOUT_MESSAGE =
  "Сервер не ответил за 15 секунд. Проверь интернет и настройки Supabase.";

async function withAuthTimeout<T>(request: Promise<T>) {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;

  const timeout = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => {
      reject(new Error(AUTH_REQUEST_TIMEOUT_MESSAGE));
    }, AUTH_REQUEST_TIMEOUT_MS);
  });

  try {
    return await Promise.race([request, timeout]);
  } finally {
    if (timeoutId) {
      clearTimeout(timeoutId);
    }
  }
}

function getAuthErrorMessage(error: AuthError) {
  const message = error.message.toLowerCase();

  if (message.includes("invalid login credentials")) {
    return "Неверная почта или пароль.";
  }

  if (message.includes("email not confirmed")) {
    return "Почта еще не подтверждена.";
  }

  if (message.includes("password")) {
    return "Проверь пароль: минимум 6 символов.";
  }

  return error.message;
}

function getAuthRedirectUrl() {
  if (Platform.OS !== "web") return "inmybar://auth/callback";
  if (
    typeof window === "undefined" ||
    typeof window.location?.origin !== "string"
  ) {
    return undefined;
  }

  return window.location.origin;
}

function getAccountDeletionErrorMessage(message: string) {
  if (message.toLowerCase().includes("no authenticated user")) {
    return "Сессия истекла. Войди заново и повтори удаление.";
  }

  return `Не удалось удалить аккаунт: ${message}`;
}

export function getUnexpectedAuthErrorMessage(error: unknown) {
  if (error instanceof Error && error.message) {
    return error.message;
  }

  return "Не удалось связаться с Supabase. Проверь интернет и попробуй еще раз.";
}

export function getSessionUser(session: Session | null) {
  return session?.user ?? null;
}

export async function loadInitialAuthSession(): Promise<{
  error?: string;
  user: User | null;
}> {
  if (!supabase) {
    return { user: null };
  }

  await clearTransientSupabaseSessionIfNeeded();
  const { data, error } = await supabase.auth.getSession();

  return {
    error: error?.message,
    user: getSessionUser(data.session),
  };
}

export async function signInWithEmail(
  email: string,
  password: string,
  rememberSession: boolean,
): Promise<AuthCommandResult> {
  if (!supabase) {
    return {};
  }

  const { error } = await withAuthTimeout(
    supabase.auth.signInWithPassword({ email, password }),
  );

  if (error) {
    return { error: getAuthErrorMessage(error) };
  }

  if (rememberSession) {
    await clearSupabaseSessionTransientMarker();
  } else {
    await markSupabaseSessionTransient();
  }

  return {};
}

export async function signUpWithEmail(
  email: string,
  password: string,
): Promise<AuthCommandResult> {
  if (!supabase) {
    return {};
  }

  const { data, error } = await withAuthTimeout(
    supabase.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: getAuthRedirectUrl(),
      },
    }),
  );

  if (error) {
    return { error: getAuthErrorMessage(error) };
  }

  return {
    message: data.session
      ? "Аккаунт создан. Бар и избранное синхронизируются."
      : "Проверь почту и подтверди регистрацию.",
  };
}

export async function sendPasswordReset(
  email: string,
): Promise<AuthCommandResult> {
  if (!supabase) {
    return {};
  }

  const failure = { error: "Не удалось отправить письмо. Проверь адрес и попробуй позже." };
  try {
    const { error } = await withAuthTimeout(
      supabase.auth.resetPasswordForEmail(email, { redirectTo: getAuthRedirectUrl() }),
    );
    return error ? failure : { message: "Отправили письмо для восстановления пароля." };
  } catch {
    return failure;
  }
}

export async function verifyRecoveryCode(
  address: string,
  token: string,
  isCurrent: () => boolean = () => true,
): Promise<AuthCommandResult & { verifiedUser?: User }> {
  const email = address.trim();
  if (!email || !/^\d{6,10}$/.test(token)) {
    return { error: "Укажи почту и код из письма (6–10 цифр)." };
  }
  const failure = { error: "Не удалось проверить код. Проверь почту и код или запроси новое письмо." };
  if (!supabase) return failure;
  try {
    const { data: { session }, error } = await supabase.auth.getSession();
    if (error || !isCurrent()) return failure;
    if (session && session.user.email?.toLowerCase() !== email.toLowerCase()) {
      return { error: "Сначала выйди из другого аккаунта." };
    }
    // Do not race a timer: verifyOtp itself commits a session and emits an auth event.
    const result = await supabase.auth.verifyOtp({ type: "recovery", email, token });
    const verified = result.data?.session;
    const user = verified?.user;
    if (result.error || !user?.id || user.email?.toLowerCase() !== email.toLowerCase() ||
        (session && session.user.id !== user.id) || !isCurrent()) {
      // verifyOtp persists before returning. Don't remove a newer or pre-existing login.
      if (verified?.access_token && verified.user.id !== session?.user.id) {
        const active = await supabase.auth.getSession();
        if (active.data.session?.access_token === verified.access_token) {
          await supabase.auth.signOut({ scope: "local" });
        }
      }
      return failure;
    }
    return { verifiedUser: user, recoveryUserId: user.id };
  } catch {
    return failure;
  }
}

export async function updateAccountPassword(
  password: string,
  recoveryUserId: string,
): Promise<AuthCommandResult> {
  const failure = { error: "Не удалось изменить пароль. Проверь соединение и попробуй ещё раз." };
  if (!supabase) return failure;
  try {
    const current = await supabase.auth.getSession();
    if (current.error || !recoveryUserId || current.data.session?.user.id !== recoveryUserId) {
      return { error: "Сессия восстановления закончилась. Запроси новое письмо." };
    }
    const { error } = await withAuthTimeout(supabase.auth.updateUser({ password }));
    if (error?.code === "same_password") return { error: "Выбери пароль, отличный от прежнего." };
    return error ? failure : { message: "Пароль обновлен." };
  } catch {
    return failure;
  }
}

export async function deleteCurrentAccount(): Promise<AuthCommandResult> {
  if (!supabase) {
    return {};
  }

  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.user?.id) return { error: "Сессия истекла. Войди заново и повтори удаление." };
  // supabase.rpc() returns a thenable builder, not a real Promise: wrap it before racing the timeout.
  const { error } = await withAuthTimeout(
    Promise.resolve(supabase.rpc("delete_current_user")),
  );

  if (error) {
    return { error: getAccountDeletionErrorMessage(error.message) };
  }

  // The account is gone server-side; drop the now-orphaned session and local copies.
  await supabase.auth.signOut().catch(() => undefined);
  try {
    try {
      await clearPersistedSupabaseSession();
    } finally {
      await clearAccountCaches(session.user.id);
    }
  } catch {
    const advice = Platform.OS === "web"
      ? "Очисти данные сайта в настройках браузера."
      : Platform.OS === "ios"
        ? "На iOS удали приложение вместе с данными, затем установи его снова."
        : "Очисти данные приложения в настройках Android.";
    return { error: `Аккаунт удалён на сервере, но данные на устройстве очистить не удалось. ${advice}` };
  }

  return { message: "Аккаунт и локальные данные аккаунта удалены." };
}

export async function signOutCurrentUser(): Promise<AuthCommandResult> {
  if (!supabase) {
    return {};
  }

  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.user?.id) return { error: "Сессия истекла. Перезапусти приложение." };
  const { error } = await withAuthTimeout(supabase.auth.signOut());

  if (error) {
    return { error: error.message };
  }

  try {
    await clearPersistedSupabaseSession();
  } finally {
    await clearAccountCaches(session.user.id);
  }
  return {};
}

const linkError = "Ссылка недействительна или устарела. Запроси новое письмо и открой его там же, где запросил сброс.";

async function exchangeCallback(url: URL): Promise<AuthCommandResult> {
  const fragment = new URLSearchParams(url.hash.slice(1));
  const invalid = [url.searchParams, fragment].some((params) =>
    ["error", "error_code", "error_description", "access_token", "refresh_token", "token_hash"]
      .some((key) => params.has(key)),
  );
  const codes = url.searchParams.getAll("code");
  if (!supabase || invalid || fragment.has("code") || codes.length !== 1 || !codes[0].trim()) {
    return { error: linkError };
  }
  try {
    const { data, error } = await supabase.auth.exchangeCodeForSession(codes[0]);
    if (error) return { error: linkError };
    // Trust the SDK's locally stored verifier type, never a URL type parameter.
    if (data && "redirectType" in data && data.redirectType === "recovery" && data.session?.user.id) {
      return { recoveryUserId: data.session.user.id };
    }
    return {};
  } catch {
    return { error: linkError };
  }
}

// Read before routing rewrites history; exchange only after session cleanup.
export function consumeWebAuthUrl() {
  if (Platform.OS !== "web" || !supabase || typeof window === "undefined") return null;
  const url = new URL(window.location.href);
  if (url.pathname !== "/" || url.origin !== window.location.origin || url.username || url.password) return null;
  const fragment = new URLSearchParams(url.hash.slice(1));
  if (!["code", "error", "error_description", "error_code", "access_token", "refresh_token", "token_hash"]
    .some((key) => url.searchParams.has(key) || fragment.has(key))) return null;
  window.history.replaceState(window.history.state, "", "/");
  return () => exchangeCallback(url);
}

export async function handleNativeAuthUrl(url: string): Promise<AuthCommandResult> {
  if (Platform.OS === "web" || !supabase || !/^inmybar:\/\/auth\/callback(?:[?#]|$)/.test(url)) return {};
  return exchangeCallback(new URL(url));
}

export function subscribeNativeAuthUrls(
  onResult: (result: AuthCommandResult) => void,
  ready?: Promise<void>,
) {
  if (Platform.OS === "web" || !supabase) return () => undefined;
  let active = true;
  // Retain pending and successful URLs; failed attempts may be retried.
  const handledUrls = new Set<string>();
  const processUrl = (url: string) => {
    if (!active || handledUrls.has(url)) return;
    handledUrls.add(url);
    const exchange = ready
      ? ready.then(() => active ? handleNativeAuthUrl(url) : undefined)
      : handleNativeAuthUrl(url);
    exchange.then((result) => {
      if (!result) return;
      if (result.error) handledUrls.delete(url);
      if (active) onResult(result);
    }).catch(() => {
      handledUrls.delete(url);
      if (active) onResult({ error: "Не удалось обработать ссылку. Запроси новое письмо." });
    });
  };
  const subscription = Linking.addEventListener("url", ({ url }) => processUrl(url));
  Linking.getInitialURL().then((url) => { if (url && active) processUrl(url); }).catch(() => undefined);
  return () => { active = false; subscription.remove(); };
}

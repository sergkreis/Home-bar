import { User } from "@supabase/supabase-js";
import { useEffect, useRef, useState } from "react";
import { activateAccountCache } from "../services/accountCache";

import {
  isSupabaseConfigured,
  markSupabaseSessionTransient,
  supabase,
} from "../lib/supabase";
import {
  AuthCommandResult,
  consumeWebAuthUrl,
  verifyRecoveryCode,
  deleteCurrentAccount,
  getSessionUser,
  getUnexpectedAuthErrorMessage,
  loadInitialAuthSession,
  subscribeNativeAuthUrls,
  sendPasswordReset,
  signInWithEmail,
  signOutCurrentUser,
  signUpWithEmail,
  updateAccountPassword,
} from "../services/authService";

export type AuthMode =
  | "sign-in"
  | "sign-up"
  | "reset-password"
  | "update-password";

type UseAuthResult = {
  isAuthModalVisible: boolean;
  closeAuthModal: () => void;
  openAuthModal: () => void;
  verifyCode: (email: string, token: string) => Promise<void>;
  authError: string | null;
  authMessage: string | null;
  authMode: AuthMode;
  authUser: User | null;
  deleteAccount: () => Promise<void>;
  isAuthReady: boolean;
  isAuthLoading: boolean;
  isSupabaseConfigured: boolean;
  resetPassword: (email: string) => Promise<void>;
  setAuthMode: (mode: AuthMode) => void;
  signIn: (
    email: string,
    password: string,
    rememberSession?: boolean,
  ) => Promise<void>;
  signOut: () => Promise<void>;
  signUp: (email: string, password: string) => Promise<void>;
  updatePassword: (password: string) => Promise<void>;
};

export function useAuth(): UseAuthResult {
  const [authMode, setAuthModeState] = useState<AuthMode>("sign-in");
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [isAuthReady, setIsAuthReady] = useState(!isSupabaseConfigured);
  const [isAuthLoading, setIsAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authMessage, setAuthMessage] = useState<string | null>(null);
  const [isAuthModalVisible, setIsAuthModalVisible] = useState(false);
  const recoveryUser = useRef<string | null>(null);
  const currentUser = useRef<string | undefined>(undefined);
  const checkingEmail = useRef<string | null>(null);
  const generation = useRef(0);
  const pendingWeb = useRef<ReturnType<typeof consumeWebAuthUrl>>(null);
  const shouldPersistSession = useRef(true);

  const setAuthMode = (mode: AuthMode) => {
    generation.current++;
    recoveryUser.current = null;
    setAuthModeState(mode);
    setAuthError(null);
    setAuthMessage(null);
  };

  const closeAuthModal = () => {
    setAuthMode("sign-in");
    setIsAuthModalVisible(false);
  };

  const openAuthModal = () => {
    setAuthMode("sign-in");
    setIsAuthModalVisible(true);
  };

  const showRecovery = (id: string) => {
    if (currentUser.current !== id || recoveryUser.current === id) return;
    setAuthMode("update-password");
    recoveryUser.current = id;
    setAuthMessage("Введи новый пароль для аккаунта.");
    setIsAuthModalVisible(true);
  };

  useEffect(() => {
    if (!supabase) {
      return;
    }

    let isMounted = true;
    let receivedSession = false;
    pendingWeb.current ??= consumeWebAuthUrl();
    async function loadInitialSession() {
      const { error, user } = await loadInitialAuthSession();

      if (!isMounted || receivedSession) {
        return;
      }

      if (error) {
        setAuthError(error);
      }

      currentUser.current = user?.id;
      activateAccountCache(user?.id);
      setAuthUser(user);
      setIsAuthReady(true);
    }

    const ready = loadInitialSession().catch(() => {
      if (isMounted && !receivedSession) {
        setAuthError("Не удалось загрузить сессию.");
        setIsAuthReady(true);
      }
    });

    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (!isMounted) return;
      if (event === "INITIAL_SESSION") return; // loadInitialSession runs after transient cleanup.
      // verifyOtp emits before it resolves. Wait for address and generation checks.
      if (checkingEmail.current && (event === "PASSWORD_RECOVERY" ||
          (event === "SIGNED_IN" && session?.user.email?.toLowerCase() === checkingEmail.current))) return;
      if (checkingEmail.current && (event === "SIGNED_OUT" || event === "SIGNED_IN")) generation.current++;
      receivedSession = true;
      currentUser.current = session?.user.id;
      if (recoveryUser.current && currentUser.current !== recoveryUser.current) closeAuthModal();
      if (event === "SIGNED_IN" || event === "PASSWORD_RECOVERY") {
        activateAccountCache(session?.user.id);
      }
      setAuthUser(getSessionUser(session));
      setIsAuthReady(true);

      if (session && !shouldPersistSession.current) {
        markSupabaseSessionTransient().catch((error) => {
          console.warn("Failed to mark transient auth session.", error);
        });
      }

      if (event === "PASSWORD_RECOVERY" && session) {
        showRecovery(session.user.id);
      } else if (event === "SIGNED_IN" && session && !recoveryUser.current) {
        setIsAuthModalVisible(false);
      }
    });

    const onCallback = (result: AuthCommandResult) => {
      if (!isMounted) return;
      if (result.recoveryUserId) showRecovery(result.recoveryUserId);
      if (result.error && !recoveryUser.current) {
        setAuthMode("reset-password");
        setAuthError(result.error);
        setIsAuthModalVisible(true);
      }
    };
    const unsubscribe = subscribeNativeAuthUrls(onCallback, ready);
    ready.then(() => {
      if (!isMounted || !pendingWeb.current) return;
      const exchange = pendingWeb.current;
      pendingWeb.current = null;
      void exchange().then(onCallback);
    });
    return () => {
      isMounted = false;
      generation.current++;
      unsubscribe();
      data.subscription.unsubscribe();
    };
  }, []);

  const runAuthCommand = async (
    command: () => Promise<AuthCommandResult>,
    onSuccess?: () => void,
  ) => {
    if (!supabase) {
      return false;
    }

    const version = ++generation.current;
    setIsAuthLoading(true);
    setAuthError(null);
    setAuthMessage(null);

    try {
      const result = await command();
      if (generation.current !== version) return false;
      if (result.recoveryUserId) showRecovery(result.recoveryUserId);

      if (result.error) {
        setAuthError(result.error);
        return false;
      }

      if (result.message) {
        setAuthMessage(result.message);
      }

      onSuccess?.();
      return true;
    } catch (error) {
      if (generation.current === version) setAuthError(getUnexpectedAuthErrorMessage(error));
      return false;
    } finally {
      setIsAuthLoading(false);
    }
  };

  const signIn = async (
    email: string,
    password: string,
    rememberSession = true,
  ) => {
    shouldPersistSession.current = rememberSession;
    const succeeded = await runAuthCommand(() =>
      signInWithEmail(email, password, rememberSession),
    );

    if (!succeeded) {
      shouldPersistSession.current = true;
    }
  };

  const signUp = async (email: string, password: string) => {
    await runAuthCommand(() => signUpWithEmail(email, password));
  };

  const resetPassword = async (email: string) => {
    await runAuthCommand(() => sendPasswordReset(email));
  };

  const verifyCode = async (email: string, token: string) => {
    if (checkingEmail.current) return;
    await runAuthCommand(async () => {
      const version = generation.current;
      checkingEmail.current = email.trim().toLowerCase();
      try {
        const result = await verifyRecoveryCode(email, token, () => version === generation.current);
        if (result.verifiedUser && version === generation.current) {
          currentUser.current = result.verifiedUser.id;
          activateAccountCache(result.verifiedUser.id);
          setAuthUser(result.verifiedUser);
        }
        return result;
      } finally {
        checkingEmail.current = null;
      }
    });
  };

  const updatePassword = async (password: string) => {
    const id = authUser?.id;
    if (authMode !== "update-password" || !id || id !== recoveryUser.current || id !== currentUser.current) return;
    await runAuthCommand(
      () => updateAccountPassword(password, id),
      closeAuthModal,
    );
  };

  const signOut = async () => {
    shouldPersistSession.current = true;
    await runAuthCommand(signOutCurrentUser);
  };

  const deleteAccount = async () => {
    shouldPersistSession.current = true;
    await runAuthCommand(deleteCurrentAccount);
  };

  return {
    isAuthModalVisible,
    closeAuthModal,
    openAuthModal,
    verifyCode,
    authError,
    authMessage,
    authMode,
    authUser,
    deleteAccount,
    isAuthReady,
    isAuthLoading,
    isSupabaseConfigured,
    resetPassword,
    setAuthMode,
    signIn,
    signOut,
    signUp,
    updatePassword,
  };
}

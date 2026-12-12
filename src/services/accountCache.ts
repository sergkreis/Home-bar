import AsyncStorage from "@react-native-async-storage/async-storage";
import { getScopedStorageKey } from "../utils/persistedIds";

// Guest keys and device-level age/onboarding flags are deliberately excluded.
const ACCOUNT_CACHE_KEYS = ["domashniy-bar:selected-ingredients", "domashniy-bar:favorites"] as const;
const blockedUsers = new Set<string>();
const pendingWrites = new Map<string | undefined, Promise<void>>();

export function pendingKey(baseKey: string) {
  return `${baseKey}:pending`;
}

export function isAccountCacheActive(userId: string) {
  return !blockedUsers.has(userId);
}

export function waitForAccountWrites(userId?: string) {
  return pendingWrites.get(userId)?.catch(() => undefined);
}

export function activateAccountCache(userId?: string) {
  if (userId) blockedUsers.delete(userId);
}

export async function writeAccountCache(baseKey: string, userId: string | undefined, value: string) {
  const key = getScopedStorageKey(baseKey, userId);
  if (userId && blockedUsers.has(userId)) return;
  const previous = pendingWrites.get(userId) ?? Promise.resolve();
  const write = previous.catch(() => undefined).then(async () => {
    if (!userId || !blockedUsers.has(userId)) await AsyncStorage.setItem(key, value);
  });
  pendingWrites.set(userId, write);
  try {
    await write;
  } finally {
    if (pendingWrites.get(userId) === write) pendingWrites.delete(userId);
  }
}

export async function clearAccountCaches(userId: string): Promise<void> {
  if (!userId) throw new Error("Неизвестен идентификатор аккаунта для очистки устройства.");
  blockedUsers.add(userId);
  await waitForAccountWrites(userId);
  const keys = ACCOUNT_CACHE_KEYS.map(key => getScopedStorageKey(key, userId));
  const journals = ACCOUNT_CACHE_KEYS.map(key => getScopedStorageKey(pendingKey(key), userId));
  if (AsyncStorage.multiRemove) {
    await AsyncStorage.multiRemove([...keys, ...journals]);
    return;
  }
  // Single-key adapters may only contain the original list keys.
  await Promise.all(keys.map(key => AsyncStorage.removeItem(key)));
  await Promise.all(journals.map(async key => {
    if (await AsyncStorage.getItem?.(key) != null) await AsyncStorage.removeItem(key);
  }));
}

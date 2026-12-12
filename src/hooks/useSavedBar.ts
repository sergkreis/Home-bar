import { useMemo, type Dispatch, type SetStateAction } from "react";
import type { Ingredient } from "../data/cocktails";
import { loadRemoteUserBar, saveRemoteUserBar, type RemoteUserBar } from "../services/userBarService";
import { type IdStore, useIdSync } from "./useIdSync";

function snapshot(row: RemoteUserBar | null) {
  return { ids: row?.ingredientIds ?? [], updatedAt: row?.updatedAt ?? null };
}

const store: IdStore = {
  key: "domashniy-bar:selected-ingredients",
  load: async user => snapshot(await loadRemoteUserBar(user)),
  save: async (user, ids, version) => {
    const result = await saveRemoteUserBar(user, ids, version);
    return result && { status: result.status, snapshot: snapshot(result.bar) };
  },
  failure: "Не удалось синхронизировать бар.",
  conflict: "Бар обновился на другом устройстве. Показали свежую версию из аккаунта.",
};

type UseSavedBarResult = {
  hasLoadedSavedBar: boolean;
  hasSavedBar: boolean;
  isSyncingBar: boolean;
  syncError: string | null;
  syncStatus: "local" | "remote" | "syncing" | "error";
  selectedIngredients: string[];
  setSelectedIngredients: Dispatch<SetStateAction<string[]>>;
};

export function useSavedBar(
  ingredients: Ingredient[],
  userId?: string,
  isAuthReady = true,
): UseSavedBarResult {
  const known = useMemo(() => new Set(ingredients.map(item => item.id)), [ingredients]);
  const sync = useIdSync(store, known, userId, isAuthReady);
  return {
    hasLoadedSavedBar: sync.loaded,
    hasSavedBar: sync.hadSavedIds,
    isSyncingBar: sync.status === "syncing",
    syncError: sync.error,
    syncStatus: sync.status,
    selectedIngredients: sync.ids,
    setSelectedIngredients: sync.edit,
  };
}

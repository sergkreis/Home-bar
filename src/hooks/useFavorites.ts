import { useCallback, useMemo } from "react";
import { loadRemoteUserFavorites, saveRemoteUserFavorites, type RemoteUserFavorites } from "../services/userFavoritesService";
import { type IdStore, useIdSync } from "./useIdSync";

function snapshot(row: RemoteUserFavorites | null) {
  return { ids: row?.cocktailIds ?? [], updatedAt: row?.updatedAt ?? null };
}

const store: IdStore = {
  key: "domashniy-bar:favorites",
  load: async user => snapshot(await loadRemoteUserFavorites(user)),
  save: async (user, ids, version) => {
    const result = await saveRemoteUserFavorites(user, ids, version);
    return result && { status: result.status, snapshot: snapshot(result.favorites) };
  },
  failure: "Не удалось синхронизировать избранное.",
  conflict: "Избранное обновилось на другом устройстве. Показали свежую версию из аккаунта.",
};

type SyncStatus = "local" | "remote" | "syncing" | "error";

type UseFavoritesResult = {
  hasLoadedFavorites: boolean;
  favorites: string[];
  isFavorite: (cocktailId: string) => boolean;
  isSyncingFavorites: boolean;
  favoritesSyncError: string | null;
  favoritesSyncStatus: SyncStatus;
  toggleFavorite: (cocktailId: string) => void;
};

export function useFavorites(
  knownCocktailIds: string[],
  userId?: string,
  isAuthReady = true,
): UseFavoritesResult {
  const known = useMemo(() => new Set(knownCocktailIds), [knownCocktailIds]);
  const { ids, edit, loaded, status, error } = useIdSync(store, known, userId, isAuthReady);
  const isFavorite = useCallback((id: string) => ids.includes(id), [ids]);
  const toggleFavorite = useCallback((id: string) => {
    edit(current => current.includes(id) ? current.filter(item => item !== id) : [...current, id]);
  }, [edit]);
  return {
    hasLoadedFavorites: loaded,
    favorites: ids,
    isFavorite,
    isSyncingFavorites: status === "syncing",
    favoritesSyncError: error,
    favoritesSyncStatus: status,
    toggleFavorite,
  };
}

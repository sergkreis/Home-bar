import { useCallback, useEffect, useMemo, useState } from "react";

import { cocktails as staticCocktails } from "../data/cocktails";
import { Cocktail } from "../data/types";
import {
  CocktailCatalogSource,
  loadRemoteCocktailCatalog,
} from "../services/cocktailCatalogService";

type UseCocktailCatalogResult = {
  catalogCocktails: Cocktail[];
  adminCatalogCocktails: Cocktail[];
  catalogError: string | null;
  catalogSource: CocktailCatalogSource;
  hasLoadedCatalog: boolean;
  isLoadingCatalog: boolean;
  reloadCatalog: () => Promise<void>;
};

export function splitCatalog(rows: Cocktail[], source: CocktailCatalogSource, isAdmin: boolean) {
  // Only bundled recipes may omit the publication flag.
  return {
    catalogCocktails: source === "remote" ? rows.filter(row => row.isPublished === true) : rows,
    adminCatalogCocktails: isAdmin ? rows : [],
  };
}

export function useCocktailCatalog(
  userId?: string,
  isAuthReady = true,
  isAdmin = false,
): UseCocktailCatalogResult {
  // Distinct even for A → guest → A. Old editor callbacks retain their old scope.
  const scope = useMemo(() => ({ active: false, request: 0 }), [userId, isAuthReady]);
  const [snapshot, setSnapshot] = useState<{
    scope: typeof scope;
    cocktails: Cocktail[];
    source: CocktailCatalogSource;
    error: string | null;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const current = snapshot?.scope === scope ? snapshot : null;

  const reloadCatalog = useCallback(async () => {
    if (!scope.active) return;
    const request = ++scope.request;
    const isCurrent = () => scope.active && request === scope.request;
    setLoading(true);
    try {
      const remote = await loadRemoteCocktailCatalog();
      if (!isCurrent()) return;
      setSnapshot({
        scope,
        cocktails: remote?.cocktails ?? staticCocktails,
        source: remote?.source ?? "static",
        error: null,
      });
    } catch {
      if (!isCurrent()) return;
      setSnapshot({
        scope, cocktails: staticCocktails, source: "static",
        error: "Не удалось загрузить облачную базу коктейлей. Используем локальную копию.",
      });
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [scope]);

  useEffect(() => {
    setSnapshot(null);
    scope.active = isAuthReady;
    void reloadCatalog();
    return () => {
      scope.active = false;
      scope.request++;
    };
  }, [isAuthReady, scope, reloadCatalog]);

  const catalogs = useMemo(() => splitCatalog(
    current?.cocktails ?? staticCocktails,
    current?.source ?? "static",
    !!userId && isAuthReady && isAdmin,
  ), [current, userId, isAuthReady, isAdmin]);

  return {
    ...catalogs,
    catalogError: loading ? null : current?.error ?? null,
    catalogSource: current?.source ?? "static",
    hasLoadedCatalog: !!current,
    isLoadingCatalog: isAuthReady && (loading || !current),
    reloadCatalog,
  };
}

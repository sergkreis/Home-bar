import { expect, it, vi } from "vitest";
import { splitCatalog, useCocktailCatalog } from "./useCocktailCatalog";
import { cocktails } from "../data/cocktails";

const lifecycle = vi.hoisted(() => ({
  effects: [] as Array<() => void | (() => void)>,
  write: vi.fn(), load: vi.fn(),
}));
vi.mock("react", () => ({
  useEffect: (effect: () => void) => lifecycle.effects.push(effect),
  useCallback: (callback: unknown) => callback,
  useMemo: (create: () => unknown) => create(),
  useState: (initial: unknown) => [initial, lifecycle.write],
}));
vi.mock("../services/cocktailCatalogService", () => ({ loadRemoteCocktailCatalog: lifecycle.load }));

it.each(["success", "error"])("ignores a late %s and a stale reload after logout", async (result) => {
  lifecycle.effects.length = 0;
  lifecycle.load.mockReset().mockResolvedValueOnce(null);
  const admin = useCocktailCatalog("admin");
  const cleanups = lifecycle.effects.map(effect => effect());
  await Promise.resolve();
  let finish!: () => void;
  lifecycle.load.mockReturnValueOnce(new Promise((resolve, reject) => {
    finish = () => result === "success"
      ? resolve({ cocktails: [{ isPublished: false }], source: "remote" })
      : reject(new Error("expired"));
  }));
  const reload = admin.reloadCatalog();
  cleanups.forEach(cleanup => cleanup?.());
  lifecycle.write.mockClear();
  finish();
  await reload;
  await admin.reloadCatalog();
  expect(lifecycle.write).not.toHaveBeenCalled();
  expect(lifecycle.load).toHaveBeenCalledTimes(2);
});

it("exposes drafts only to the admin editor, never to the normal catalog", () => {
  const published = { ...cocktails[0], isPublished: true };
  const draft = { ...cocktails[1], isPublished: false };
  const rows = [published, draft, { ...cocktails[2], isPublished: undefined }];
  expect(splitCatalog(rows, "remote", true)).toEqual({ catalogCocktails: [published], adminCatalogCocktails: rows });
  expect(splitCatalog(rows, "remote", false).adminCatalogCocktails).toEqual([]);
  expect(splitCatalog(cocktails, "remote-empty", false).catalogCocktails).toEqual(cocktails);
});

it("routes the full catalog only to the authorized editor", async () => {
  const { readFileSync } = await import("node:fs");
  const app = readFileSync(new URL("../../App.tsx", import.meta.url), "utf8");
  expect(app).toContain("useCocktailCatalog(authUser?.id, isAuthReady, hasLoadedAdminAccess && isAdmin)");
  expect(app.split("<AdminCocktailsTab")[1].split("/>")[0]).toContain("catalogCocktails={adminCatalogCocktails}");
  expect(app).toContain("rankCocktails(catalogCocktails,");
});

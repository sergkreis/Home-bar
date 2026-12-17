import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AccountIsolationHookHarness, accountIsolationDeferred } from "./accountIsolationHookHarness";
import { activateAccountCache, clearAccountCaches } from "../services/accountCache";
import { getScopedStorageKey } from "../utils/persistedIds";
import { useFavorites } from "./useFavorites";
import { useSavedBar } from "./useSavedBar";
import type { Ingredient } from "../data/cocktails";

vi.mock("react", async () => (await import("./accountIsolationHookHarness")).accountIsolationReact);
const storage = vi.hoisted(() => ({ getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() }));
const remote = vi.hoisted(() => ({ load: vi.fn(), save: vi.fn() }));
vi.mock("@react-native-async-storage/async-storage", () => ({ default: storage }));
vi.mock("../services/userFavoritesService", () => ({ loadRemoteUserFavorites: remote.load, saveRemoteUserFavorites: remote.save }));

vi.mock("../services/userBarService", () => ({ loadRemoteUserBar: remote.load, saveRemoteUserBar: remote.save }));
const barBase = "domashniy-bar:selected-ingredients";
const ingredients = [{ id: "a" }, { id: "b" }, { id: "guest" }] as Ingredient[];
const base = "domashniy-bar:favorites";
const ids = ["a", "b", "guest"];
const cache = new Map<string, string>();
const harnesses: AccountIsolationHookHarness<unknown>[] = [];
beforeEach(() => {
  vi.useFakeTimers();
  vi.resetAllMocks();
  activateAccountCache("A");
  cache.clear();
  storage.removeItem.mockImplementation(async (key: string) => { cache.delete(key); });
  cache.set(getScopedStorageKey(base, "A"), JSON.stringify(["a"]));
  storage.getItem.mockImplementation(async (key: string) => cache.get(key) ?? null);
  storage.setItem.mockImplementation(async (key: string, value: string) => { cache.set(key, value); });
  remote.load.mockImplementation(() => new Promise(() => {}));
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(async () => {
  harnesses.splice(0).forEach((harness) => harness.unmount());
  await Promise.resolve();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("does not replace unread guest lists with empty defaults", async () => {
  cache.set(base, '["a"]');
  cache.set(barBase, '["a"]');
  storage.getItem.mockRejectedValue(new Error("temporary"));
  const h = new AccountIsolationHookHarness(() => useSavedBar(ingredients));
  const f = new AccountIsolationHookHarness(() => useFavorites(ids));
  harnesses.push(h, f);
  h.render();
  f.render();
  await h.settle();
  await f.settle();
  await vi.advanceTimersByTimeAsync(500);
  expect([cache.get(barBase), cache.get(base)]).toEqual(['["a"]', '["a"]']);
});

it("keeps unseen guest favorites across edits and catalog refresh", async () => {
  cache.set(base, '["cloud","a"]');
  let catalog = ids;
  const f = new AccountIsolationHookHarness(() => useFavorites(catalog));
  harnesses.push(f);
  f.render();
  await f.settle();
  expect(f.result.favorites).toEqual(["a"]);
  f.result.toggleFavorite("b");
  await f.settle();
  expect(JSON.parse(cache.get(base)!)).toContain("cloud");
  catalog = [...ids, "cloud"];
  f.render();
  await f.settle();
  expect(f.result.favorites).toContain("cloud");
});

function row(values: string[], updatedAt = "v1") {
  return { cocktailIds: values, ingredientIds: values, updatedAt };
}
function saved(values: string[], version = "v2") {
  return { status: "saved", favorites: row(values, version), bar: row(values, version) };
}

describe.each(["favorites", "bar"])("%s sync", (kind) => {
  const key = getScopedStorageKey(kind === "bar" ? barBase : base, "A");
  beforeEach(() => {
    cache.set(key, '["a"]');
    remote.load.mockResolvedValue(row(["a"]));
    remote.save.mockImplementation(async (_, values) => saved(values));
  });
  function mount() {
    let user: string | undefined = "A";
    const h = new AccountIsolationHookHarness(() => {
      if (kind === "favorites") {
        const f = useFavorites(ids, user);
        return { values: f.favorites, edit: f.toggleFavorite, status: f.favoritesSyncStatus };
      }
      const b = useSavedBar(ingredients, user);
      return { values: b.selectedIngredients, status: b.syncStatus, edit: (id: string) =>
        b.setSelectedIngredients(list => list.includes(id) ? list.filter(i => i !== id) : [...list, id]) };
    });
    harnesses.push(h);
    h.render();
    return Object.assign(h, {
      switchTo(next?: string) { user = next; h.render(); },
      async tick(ms: number) { await h.settle(); await vi.advanceTimersByTimeAsync(ms); await h.settle(); },
    });
  }

  it("hydrates a second installation and returns its changes to the first", async () => {
    let cloud = row(["a"]);
    remote.load.mockImplementation(async () => cloud);
    remote.save.mockImplementation(async (_, values, version) => {
      if (version !== cloud.updatedAt) throw new Error("stale version");
      cloud = row([...values], version === "v1" ? "v2" : "v3");
      return saved(cloud.ingredientIds, cloud.updatedAt);
    });
    const first = mount();
    await first.settle();
    first.result.edit("b");
    await first.tick(1000);
    expect(first.result.status).toBe("remote");
    first.unmount();
    const firstCache = new Map(cache);
    cache.clear();
    const second = mount();
    await second.settle();
    expect(second.result.values).toEqual(["a", "b"]);
    second.result.edit("a");
    await second.tick(1000);
    expect(second.result.status).toBe("remote");
    second.unmount();
    cache.clear();
    firstCache.forEach((value, k) => cache.set(k, value));
    const reopened = mount();
    await reopened.settle();
    expect(reopened.result.values).toEqual(["b"]);
    expect(remote.save).toHaveBeenCalledTimes(2);
  });

  it("replays additions and removals over a late cloud snapshot", async () => {
    const read = accountIsolationDeferred<ReturnType<typeof row>>();
    remote.load.mockReturnValue(read.promise);
    const h = mount();
    await h.settle();
    h.result.edit("a");
    h.result.edit("b");
    await h.settle();
    expect(h.result.values).toEqual(["b"]);
    read.resolve(row(["a", "guest"]));
    await h.tick(1000);
    expect(h.result.values).toEqual(["guest", "b"]);
    expect(remote.save).toHaveBeenCalledWith("A", ["guest", "b"], "v1");
    expect(h.result.status).toBe("remote");
  });

  it("reports debounce and in-flight writes until the latest acknowledgement", async () => {
    const ack = accountIsolationDeferred<ReturnType<typeof saved>>();
    remote.save.mockReturnValueOnce(ack.promise);
    const h = mount();
    await h.settle();
    expect(h.result.status).toBe("remote");
    h.result.edit("b");
    await h.tick(400);
    expect(h.result.status).toBe("syncing");
    expect(remote.save).not.toHaveBeenCalled();
    await h.tick(500);
    expect(h.result.status).toBe("syncing");
    h.result.edit("a");
    await h.tick(900);
    expect(remote.save).toHaveBeenCalledTimes(1);
    ack.resolve(saved(["a", "b"]));
    await h.tick(1000);
    expect(remote.save).toHaveBeenLastCalledWith("A", ["b"], "v2");
    expect(h.result.status).toBe("remote");
  });

  it("retries offline hydration with backoff and applies edits once", async () => {
    remote.load.mockRejectedValueOnce(new Error("offline")).mockRejectedValueOnce(new Error("offline"));
    const h = mount();
    await h.settle();
    expect(h.result.status).toBe("error");
    h.result.edit("b");
    await h.tick(1500);
    expect(remote.load).toHaveBeenCalledTimes(2);
    await h.tick(1000);
    expect(remote.load).toHaveBeenCalledTimes(2);
    await h.tick(60000);
    expect(remote.load).toHaveBeenCalledTimes(3);
    expect(remote.save).toHaveBeenCalledExactlyOnceWith("A", ["a", "b"], "v1");
    expect(h.result.status).toBe("remote");
  });

  it("retries failed and unacknowledged writes without another edit", async () => {
    remote.save.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(null);
    const h = mount();
    await h.settle();
    h.result.edit("b");
    await h.tick(900);
    expect(h.result.status).toBe("error");
    await h.tick(1000);
    expect(remote.save).toHaveBeenCalledTimes(2);
    expect(h.result.status).toBe("error");
    await h.tick(60000);
    expect(remote.save).toHaveBeenCalledTimes(3);
    expect(remote.save).toHaveBeenLastCalledWith("A", ["a", "b"], "v1");
    expect(h.result.status).toBe("remote");
  });

  it.each(["read", "save", "debounce"])("restores pending changes after restart during %s", async phase => {
    if (phase === "read") remote.load.mockRejectedValueOnce(new Error("offline"));
    if (phase === "save") remote.save.mockRejectedValueOnce(new Error("offline"));
    const first = mount();
    await first.settle();
    first.result.edit("a");
    first.result.edit("b");
    await first.tick(phase === "save" ? 900 : 100);
    first.unmount();
    remote.save.mockClear();
    remote.load.mockResolvedValue(row(["a", "guest"], "new"));
    const second = mount();
    await second.tick(2000);
    expect(second.result.values).toEqual(["guest", "b"]);
    expect(remote.save).toHaveBeenCalledExactlyOnceWith("A", ["guest", "b"], "new");
    second.unmount();
    remote.load.mockResolvedValue(row(["a"], "latest"));
    const third = mount();
    await third.tick(2000);
    expect(third.result.values).toEqual(["a"]);
    expect(remote.save).toHaveBeenCalledTimes(1);
  });

  it("retries a transient local journal failure while offline", async () => {
    remote.load.mockRejectedValue(new Error("offline"));
    const h = mount();
    await h.settle();
    storage.setItem.mockRejectedValueOnce(new Error("storage busy"));
    h.result.edit("b");
    await h.tick(2500);
    h.unmount();
    remote.load.mockResolvedValue(row(["a"]));
    const next = mount();
    await next.tick(2000);
    expect(next.result.values).toEqual(["a", "b"]);
    expect(remote.save).toHaveBeenCalledExactlyOnceWith("A", ["a", "b"], "v1");
  });

  it("keeps edits after a lost acknowledgement", async () => {
    remote.save.mockRejectedValueOnce(new Error("ack lost"))
      .mockResolvedValueOnce({ ...saved(["a", "b"]), status: "conflict" });
    const h = mount();
    await h.settle();
    h.result.edit("b");
    await h.tick(900);
    h.result.edit("guest");
    await h.tick(3000);
    expect(h.result.values).toEqual(["a", "b", "guest"]);
    expect(remote.save).toHaveBeenLastCalledWith("A", ["a", "b", "guest"], "v2");
    expect(h.result.status).toBe("remote");
  });

  it("honors a version conflict and does not replay the rejected list", async () => {
    remote.save.mockResolvedValueOnce({ ...saved(["guest"]), status: "conflict" });
    const h = mount();
    await h.settle();
    h.result.edit("b");
    await h.tick(60000);
    expect(h.result.status).toBe("error");
    expect(h.result.values).toEqual(["guest"]);
    h.unmount();
    remote.load.mockResolvedValue(row(["guest"], "v2"));
    const next = mount();
    await next.tick(2000);
    expect(remote.save).toHaveBeenCalledTimes(1);
    expect(next.result.values).toEqual(["guest"]);
  });

  it("cancels the debounce when switching to guest", async () => {
    const h = mount();
    await h.settle();
    h.result.edit("b");
    await h.tick(400);
    expect(h.result.status).toBe("syncing");
    h.switchTo();
    await h.tick(60000);
    expect(h.result.status).toBe("local");
    expect(h.result.values).toEqual([]);
    expect(remote.save).not.toHaveBeenCalled();
  });

  it("does not resurrect a cleared account on a stale acknowledgement", async () => {
    const ack = accountIsolationDeferred<ReturnType<typeof saved>>();
    remote.save.mockReturnValueOnce(ack.promise);
    const h = mount();
    await h.settle();
    h.result.edit("b");
    await h.tick(900);
    h.switchTo();
    await clearAccountCaches("A");
    await h.settle();
    expect(h.result.status).toBe("local");
    ack.resolve(saved(["a", "b"]));
    await h.tick(65000);
    expect(cache.size).toBe(0);
    expect(remote.save).toHaveBeenCalledTimes(1);
  });
});

it("rebases guest edits on a recovered local read before persisting", async () => {
  cache.set(base, '["a"]');
  storage.getItem.mockRejectedValueOnce(new Error("temporary"));
  const h = new AccountIsolationHookHarness(() => useFavorites(ids));
  harnesses.push(h);
  h.render();
  await h.settle();
  h.result.toggleFavorite("b");
  await h.settle();
  expect(h.result.favoritesSyncStatus).toBe("local");
  expect(cache.get(base)).toBe('["a"]');
  await vi.advanceTimersByTimeAsync(2000);
  await h.settle();
  expect(h.result.favorites).toEqual(["a", "b"]);
  expect(cache.get(base)).toBe('["a","b"]');
});

it("does not skip onboarding when the user previews starter ingredients", async () => {
  const h = new AccountIsolationHookHarness(() => useSavedBar(ingredients));
  harnesses.push(h);
  h.render();
  await h.settle();
  expect(h.result.hasSavedBar).toBe(false);
  h.result.setSelectedIngredients(["a", "b"]);
  await h.settle();
  await vi.advanceTimersByTimeAsync(1000);
  await h.settle();
  expect(h.result.selectedIngredients).toEqual(["a", "b"]);
  expect(h.result.hasSavedBar).toBe(false);
  h.unmount();
  const next = new AccountIsolationHookHarness(() => useSavedBar(ingredients));
  harnesses.push(next);
  next.render();
  await next.settle();
  expect(next.result.hasSavedBar).toBe(true);
});

it("waits for guest writes before a catalog refresh reads the list", async () => {
  const write = accountIsolationDeferred<void>();
  storage.setItem.mockImplementationOnce(async (key, value) => {
    await write.promise;
    cache.set(key, value);
  });
  let catalog = ids;
  const h = new AccountIsolationHookHarness(() => useFavorites(catalog));
  harnesses.push(h);
  h.render();
  await h.settle();
  h.result.toggleFavorite("b");
  catalog = [...ids, "cloud"];
  h.render();
  await h.settle();
  write.resolve();
  await h.settle();
  expect(h.result.favorites).toEqual(["b"]);
});

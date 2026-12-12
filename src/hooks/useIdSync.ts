import AsyncStorage from "@react-native-async-storage/async-storage";
import { type SetStateAction, useEffect, useMemo, useState } from "react";
import { isAccountCacheActive, pendingKey, waitForAccountWrites, writeAccountCache } from "../services/accountCache";
import { getScopedStorageKey, uniqueKnownIds } from "../utils/persistedIds";

type Snapshot = { ids: string[]; updatedAt: string | null };
export type IdStore = {
  key: string;
  load: (user: string) => Promise<Snapshot>;
  save: (user: string, ids: string[], version: string | null) => Promise<{
    status: "saved" | "conflict";
    snapshot: Snapshot;
  } | null>;
  failure: string;
  conflict: string;
};

type Edit = (change: SetStateAction<string[]>) => void;
type View = {
  scope: { user?: string };
  ids: string[];
  edit: Edit;
  pending: boolean;
  hadSavedIds: boolean;
  error: string | null;
};

function parseIds(value: unknown): string[] {
  if (!Array.isArray(value)) throw new Error("Invalid list");
  return [...new Set(value.filter((id): id is string => typeof id === "string"))];
}

// Only replay intentional changes, never import a stale cache wholesale.
function rebase(base: string[], current: string[], incoming: string[]) {
  return [...incoming.filter(id => !base.includes(id) || current.includes(id)),
    ...current.filter(id => !base.includes(id) && !incoming.includes(id))];
}

export function useIdSync(store: IdStore, known: Set<string>, user: string | undefined, ready: boolean) {
  const scope = useMemo(() => ({ store, known, user, ready }), [store, known, user, ready]);
  const [view, setView] = useState<View | null>(null);

  useEffect(() => {
    setView(null);
    if (!ready) return;
    let active = true;
    let base: string[] = [];
    let ids: string[] = [];
    let dirty = false;
    // Onboarding depends on hydration, not the current starter selection.
    let hadSavedIds = false;
    let cacheReady = false;
    let loaded = false;
    let saving = false;
    let unconfirmed: string[] | undefined;
    let version: string | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;

    let delay = 1000;
    function retry(work: () => void) {
      publish(store.failure);
      timer = setTimeout(work, delay);
      delay = Math.min(delay * 2, 60000);
    }

    function publish(error: string | null = null) {
      setView({ scope, hadSavedIds, ids: uniqueKnownIds(ids, known), edit, pending: !loaded || dirty, error });
    }

    let localRetry: ReturnType<typeof setTimeout> | undefined;
    let revision = 0;
    function persist(updateJournal = false, retryDelay = 1000) {
      clearTimeout(localRetry);
      const attempt = ++revision;
      // Queue the complete edit before its plain-array display cache. A crash
      // between writes can leave an old display cache but not half an edit.
      const writes = [];
      if (user && updateJournal) {
        const journal = dirty ? { base, ids, unconfirmed } : null;
        writes.push(writeAccountCache(pendingKey(store.key), user, JSON.stringify(journal)));
      }
      writes.push(writeAccountCache(store.key, user, JSON.stringify(ids)));
      Promise.all(writes).catch(error => {
        if (!active || attempt !== revision) return;
        console.warn("Failed to persist list", error);
        localRetry = setTimeout(() => {
          persist(updateJournal, Math.min(60000, retryDelay * 2));
        }, retryDelay);
      });
    }

    function edit(change: SetStateAction<string[]>) {
      if (!active) return;
      const visible = uniqueKnownIds(ids, known);
      const next = typeof change === "function" ? change(visible) : change;
      ids = [...uniqueKnownIds(next, known), ...ids.filter(id => !known.has(id))];
      dirty = true;
      if (cacheReady) persist(true);
      publish();
      schedule();
    }

    function schedule() {
      if (!user || !loaded || !dirty || saving) return;
      clearTimeout(timer);
      timer = setTimeout(() => save(user), 800);
    }

    async function save(account: string) {
      if (!active || !isAccountCacheActive(account)) return;
      saving = true;
      // Retry the same versioned snapshot until its outcome is known. Newer
      // edits remain in ids and use the next version after acknowledgement.
      const sent = unconfirmed ?? ids;
      if (!unconfirmed) {
        unconfirmed = sent;
        persist(true);
      }
      try {
        const result = await store.save(account, sent, version);
        if (!active) return;
        if (!result) throw new Error("Missing acknowledgement");
        delay = 1000;
        version = result.snapshot.updatedAt;
        saving = false;
        unconfirmed = undefined;
        const matchesSent = result.snapshot.ids.length === sent.length &&
          result.snapshot.ids.every((id, i) => id === sent[i]);
        if (result.status === "conflict" && !matchesSent) {
          ids = result.snapshot.ids;
          hadSavedIds = ids.some(id => known.has(id));
          dirty = false;
          base = ids;
          persist(true);
          publish(store.conflict);
          return;
        }
        base = sent;
        dirty = ids !== sent;
        persist(true);
        publish();
        schedule();
      } catch {
        if (!active) return;
        saving = false;
        retry(() => save(account));
      }
    }

    async function hydrate(account: string) {
      try {
        const remote = await store.load(account);
        if (!active) return;
        // A restart may race a committed write whose response never arrived.
        const prior = unconfirmed;
        if (prior && prior.length === remote.ids.length && prior.every((id, i) => remote.ids[i] === id)) {
          base = prior;
        }
        unconfirmed = undefined;
        ids = dirty ? rebase(base, ids, remote.ids) : remote.ids;
        base = remote.ids;
        hadSavedIds = base.some(id => known.has(id));
        version = remote.updatedAt;
        delay = 1000;
        loaded = true;
        persist(dirty);
        publish();
        schedule();
      } catch {
        if (active) retry(() => hydrate(account));
      }
    }

    async function start() {
      try {
        const writing = waitForAccountWrites(user);
        if (writing) await writing;
        if (!active) return;
        const [raw, pending] = await Promise.all([
          AsyncStorage.getItem(getScopedStorageKey(store.key, user)),
          user ? AsyncStorage.getItem(getScopedStorageKey(pendingKey(store.key), user)) : null,
        ]);
        if (!active) return;
        const edits = dirty ? ids : null;
        const journal = pending && JSON.parse(pending);
        if (journal && Array.isArray(journal.base) && Array.isArray(journal.ids)) {
          base = parseIds(journal.base);
          ids = parseIds(journal.ids);
          unconfirmed = Array.isArray(journal.unconfirmed) ? parseIds(journal.unconfirmed) : undefined;
          dirty = true;
        } else {
          const parsed: unknown = raw === null ? [] : JSON.parse(raw);
          base = ids = parseIds(parsed);
        }
        hadSavedIds = ids.some(id => known.has(id));
        cacheReady = true;
        delay = 1000;
        if (edits) {
          ids = rebase([], edits, ids);
          persist(true);
        }
      } catch {
        // Never replace an unread cache (including a pending journal) with
        // defaults. Allow edits in memory until storage becomes readable.
        if (active) retry(start);
        return;
      }
      publish();
      if (user) void hydrate(user);
    }
    void start();
    return () => {
      active = false;
      clearTimeout(localRetry);
      clearTimeout(timer);
    };
  }, [scope, store, known, user, ready]);

  const current = view?.scope === scope ? view : null;
  const error = current?.error ?? null;
  const status = !user ? "local" : error ? "error" : !current || current.pending ? "syncing" : "remote";
  return {
    ids: (view?.scope.user ? current : view)?.ids ?? [],
    edit: current?.edit ?? (() => {}),
    loaded: !!current,
    hadSavedIds: current?.hadSavedIds ?? false,
    status,
    error,
  } as const;
}

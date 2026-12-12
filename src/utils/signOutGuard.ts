type SyncStatus = "local" | "remote" | "syncing" | "error";

export function signOutDecision(bar: SyncStatus, favorites: SyncStatus, busy: boolean, confirmed: boolean) {
  if (busy) return "wait";
  if (!confirmed && (bar !== "remote" || favorites !== "remote")) return "confirm";
  return "leave";
}

/**
 * The last synced public data, kept on the device (PRD P1: offline last-synced data).
 * What may still be shown from it is decided by lib/live, not here.
 */
import { createSyncStoragePersister } from "@tanstack/query-sync-storage-persister";
import type { QueryKey } from "@tanstack/react-query";
import { defaultShouldDehydrateQuery } from "@tanstack/react-query";
import type { PersistQueryClientOptions } from "@tanstack/react-query-persist-client";

const STORAGE_KEY = "campus-twin-offline";
const DAY_MS = 24 * 60 * 60_000;
export const OFFLINE_MAX_AGE_MS = 7 * DAY_MS;

/** Public answers only. Never accounts, uploads, or a chosen semester, which staff can open as a draft. */
export function isStoredOffline(key: QueryKey): boolean {
  switch (key[0]) {
    case "campuses":
    case "sections":
    case "routine":
      return true;
    case "semesters":
      return key[1] === false; // signed out
    case "availability":
      return key[2] === "now" && key[3] === null;
    case "schedule":
      return key[3] === null;
    default:
      return false;
  }
}

export const offlineCache: Omit<PersistQueryClientOptions, "queryClient"> = {
  persister: createSyncStoragePersister({ storage: window.localStorage, key: STORAGE_KEY }),
  maxAge: OFFLINE_MAX_AGE_MS,
  // The entry chunk's URL carries a content hash, so a new build never reads an old build's shapes.
  buster: import.meta.url,
  dehydrateOptions: {
    shouldDehydrateQuery: (query) => defaultShouldDehydrateQuery(query) && isStoredOffline(query.queryKey),
  },
};

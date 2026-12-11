/** The app's query client, and how it follows the signed-in session. */
import { QueryClient } from "@tanstack/react-query";

import { tokenSubject, useSession } from "../auth/session";
import { ApiError } from "./client";

const MAX_RETRIES = 2;

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        // A 4xx will not change on retry; network and 5xx errors get two more tries.
        retry: (failures, error) =>
          !(error instanceof ApiError && error.status >= 400 && error.status < 500) && failures < MAX_RETRIES,
        refetchOnWindowFocus: true,
        // Try even when the browser says it is offline: the failure is what tells the user that the
        // data on screen is old. Paused queries would stay silent.
        networkMode: "always",
        refetchOnReconnect: true,
      },
    },
  });
}

/**
 * Keep the cache and the session consistent:
 * - a request that fails with 401 signs the user out (expired or revoked token);
 * - signing out, or switching user, drops every cached response, so the next person on
 *   a shared device never sees the last one's uploads, users or audit log.
 * Returns a function that removes both subscriptions.
 */
export function bindSessionToCache(client: QueryClient): () => void {
  const stopCache = client.getQueryCache().subscribe((event) => {
    // Only a fresh failure counts: an old 401 still cached must not sign out a new session.
    if (event.type !== "updated" || event.action.type !== "error") return;
    if (event.action.error instanceof ApiError && event.action.error.status === 401) {
      useSession.getState().setToken(null);
    }
  });
  const stopSession = useSession.subscribe((state, previous) => {
    if (previous.token && tokenSubject(state.token) !== tokenSubject(previous.token)) void client.resetQueries();
  });
  return () => {
    stopCache();
    stopSession();
  };
}

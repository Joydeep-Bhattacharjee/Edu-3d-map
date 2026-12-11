import { QueryObserver } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, test } from "vitest";

import { useSession } from "../auth/session";
import { ApiError } from "./client";
import { isStoredOffline } from "./offlineCache";
import { bindSessionToCache, createQueryClient } from "./queryClient";

const unauthorized = () => Promise.reject(new ApiError(401, "invalid_token", "Your session has expired."));

describe("query cache and the session", () => {
  const client = createQueryClient();
  let unbind: () => void = () => {};

  beforeEach(() => {
    client.clear();
    useSession.getState().setToken(null);
    unbind = bindSessionToCache(client);
  });

  afterEach(() => unbind());

  test("a 401 from the API signs the user out", async () => {
    useSession.getState().setToken("expired");
    await client.fetchQuery({ queryKey: ["me"], queryFn: unauthorized }).catch(() => undefined);
    expect(useSession.getState().token).toBeNull();
  });

  test("an old 401 left in the cache does not sign out a fresh sign-in", async () => {
    await client.fetchQuery({ queryKey: ["uploads", "mine"], queryFn: unauthorized }).catch(() => undefined);
    useSession.getState().setToken("fresh");

    const observer = new QueryObserver(client, { queryKey: ["uploads", "mine"], enabled: false });
    const unsubscribe = observer.subscribe(() => {});
    unsubscribe();

    expect(useSession.getState().token).toBe("fresh");
  });

  test("signing out drops the previous user's cached data", () => {
    useSession.getState().setToken("someone");
    client.setQueryData(["uploads", "mine"], [{ id: 1 }]);
    useSession.getState().setToken(null);
    expect(client.getQueryData(["uploads", "mine"])).toBeUndefined();
  });

  test("a refreshed token for the same user keeps the cache, so open forms survive", () => {
    const token = (sub: string, exp: number) => `h.${btoa(JSON.stringify({ sub, exp }))}.s`;
    useSession.getState().setToken(token("user-1", 1));
    client.setQueryData(["uploads", "mine"], [{ id: 1 }]);
    useSession.getState().setToken(token("user-1", 2));
    expect(client.getQueryData(["uploads", "mine"])).toEqual([{ id: 1 }]);
    useSession.getState().setToken(token("user-2", 3));
    expect(client.getQueryData(["uploads", "mine"])).toBeUndefined();
  });

  test.each([
    [["campuses"], true],
    [["semesters", false], true],
    [["availability", "main", "now", null], true],
    [["schedule", 4, "2026-12-07", null], true],
    [["semesters", true], false], // staff also see drafts
    [["availability", "main", "now", 7], false],
    [["availability", "main", "2026-12-07T10:00:00+06:00", null], false],
    [["uploads", "mine"], false],
    [["me", "user-1"], false],
    [["audit"], false],
  ])("keeps only public data on the device: %j", (key, expected) => {
    expect(isStoredOffline(key)).toBe(expected);
  });

  test("4xx errors are not retried", () => {
    const retry = client.getDefaultOptions().queries?.retry;
    expect(typeof retry === "function" && retry(0, new ApiError(404, "not_found", "Not found"))).toBe(false);
    expect(typeof retry === "function" && retry(0, new Error("network"))).toBe(true);
  });
});

/** Keep the shareable part of map state (campus, building, floor, room, time) in the URL. */
import { useEffect, useRef } from "react";
import { useLocation, useNavigate, useNavigationType, useSearchParams } from "react-router";
import { useShallow } from "zustand/react/shallow";

import { useMapStore } from "./mapStore";

const SYNCED_PATHS = new Set(["/", "/list"]);
const SLUG = /^[a-z0-9-]{1,32}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** A real calendar date, not just the right shape: 2026-02-30 would crash Intl later. */
function isCalendarDate(value: string): boolean {
  if (!DATE.test(value)) return false;
  const [year = 0, month = 0, day = 0] = value.split("-").map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return year >= 1 && parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day;
}

function positiveInt(value: string | null): number | null {
  if (value === null) return null;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function placeFrom(params: URLSearchParams) {
  const campus = params.get("campus");
  return {
    campus: campus && SLUG.test(campus) ? campus : useMapStore.getState().campus,
    buildingId: positiveInt(params.get("b")),
    floorId: positiveInt(params.get("f")),
    roomId: positiveInt(params.get("r")),
  };
}

/** Called once before the first render, so the first paint already shows the shared view. */
export function hydrateMapStateFromUrl(search: string): void {
  const params = new URLSearchParams(search);
  const date = params.get("date");
  const time = params.get("time");
  useMapStore.setState({
    ...placeFrom(params),
    moment: date && time && isCalendarDate(date) && TIME.test(time) ? { date, time } : null,
  });
}

/** Back and Forward move between places. The chosen time stays, and so does the semester on the same campus. */
function returnToPlace(params: URLSearchParams): void {
  const place = placeFrom(params);
  useMapStore.setState((s) => ({ ...place, semesterId: place.campus === s.campus ? s.semesterId : null }));
}

/** The URL of what the store shows. Other parameters stay as they are. */
function currentView(params: URLSearchParams): URLSearchParams {
  const { campus, buildingId, floorId, roomId, moment } = useMapStore.getState();
  const values = { campus, b: buildingId, f: floorId, r: roomId, date: moment?.date, time: moment?.time };
  const next = new URLSearchParams(params);
  for (const [name, value] of Object.entries(values)) {
    if (value === null || value === undefined) next.delete(name);
    else next.set(name, String(value));
  }
  return next;
}

const isSameView = (a: URLSearchParams, b: URLSearchParams) => {
  const text = (params: URLSearchParams) => [...params].map((pair) => pair.join("=")).sort().join("&");
  return text(a) === text(b); // however it was reached
};

const placeKey = (params: URLSearchParams) => ["campus", "b", "f", "r"].map((name) => params.get(name) ?? "").join("/");

/** Entries opened from the map remember the place they came from. */
function cameFrom(state: unknown): string | null {
  const from = typeof state === "object" && state !== null ? (state as { from?: unknown }).from : null;
  return typeof from === "string" ? from : null;
}

/** A room already in the URL is only being completed with its building: that is not a step. */
function hasOpened(before: URLSearchParams, after: URLSearchParams): boolean {
  if (after.has("r")) return after.get("r") !== before.get("r");
  return after.has("b") && after.get("b") !== before.get("b") && !before.has("r");
}

/**
 * Store to URL, and back again for the browser's Back and Forward.
 *
 * Opening a building or a room is a step worth going back from, so it adds a history entry. The
 * floor, time and campus only update the current one. Closing what was opened goes back instead of
 * adding a copy, so Back never seems to do nothing.
 */
export function useUrlSync(): void {
  const { pathname, key, state: historyState } = useLocation();
  const navigationType = useNavigationType();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const syncedKey = useRef(key);
  const view = useMapStore(
    useShallow((s) => ({ campus: s.campus, b: s.buildingId, f: s.floorId, r: s.roomId, moment: s.moment })),
  );

  useEffect(() => {
    const isNewEntry = syncedKey.current !== key;
    syncedKey.current = key;
    if (!SYNCED_PATHS.has(pathname)) return;
    if (isNewEntry && navigationType === "POP") returnToPlace(params); // here the URL is right, not the store

    const next = currentView(params);
    if (isSameView(next, params)) return;
    const isOtherPlace = !isNewEntry && placeKey(next) !== placeKey(params);
    if (isOtherPlace && cameFrom(historyState) === placeKey(next)) navigate(-1);
    else if (isOtherPlace && hasOpened(params, next)) setParams(next, { state: { from: placeKey(params) } });
    else setParams(next, { replace: true, state: historyState });
  }, [pathname, key, historyState, navigationType, navigate, params, setParams, view]);
}

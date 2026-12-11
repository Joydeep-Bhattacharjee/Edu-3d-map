/**
 * The student's own section, remembered on this device only. Saved by name, not by id: every
 * semester has new section records, and "CSE 55 A" should still be found in the next one.
 */
import { useCallback, useState } from "react";

import type { ListedSection } from "../../api/types";

const STORAGE_KEY = "campus-twin-my-section";

export type SectionName = Pick<ListedSection, "department" | "batch" | "label">;

function isSectionName(value: unknown): value is SectionName {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return [v.department, v.batch, v.label].every((part) => typeof part === "string");
}

function read(): SectionName | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    return isSectionName(value) ? value : null;
  } catch {
    return null; // blocked storage or a damaged entry: ask again
  }
}

export function isSameSection(a: SectionName, b: SectionName): boolean {
  return a.department === b.department && a.batch === b.batch && a.label === b.label;
}

export function useSavedSection(): [SectionName | null, (section: SectionName | null) => void] {
  const [section, setSection] = useState(read);
  const save = useCallback((next: SectionName | null) => {
    setSection(next);
    try {
      if (next) localStorage.setItem(STORAGE_KEY, JSON.stringify({ department: next.department, batch: next.batch, label: next.label }));
      else localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Private browsing: the choice lasts until the page closes.
    }
  }, []);
  return [section, save];
}

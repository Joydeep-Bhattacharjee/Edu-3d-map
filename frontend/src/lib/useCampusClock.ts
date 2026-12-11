import { useEffect, useState } from "react";

import { useMapStore } from "../store/mapStore";
import type { CampusMoment, CampusParts } from "./time";
import { campusParts, msToNextMinute, weekdayOf } from "./time";

/** The current campus-local date and time. Ticks when the minute changes and when the tab wakes up. */
export function useCampusNow(): CampusParts {
  const [now, setNow] = useState(() => campusParts(new Date()));
  useEffect(() => {
    let timer = 0;
    const tick = () => {
      window.clearTimeout(timer);
      setNow(campusParts(new Date()));
      timer = window.setTimeout(tick, msToNextMinute());
    };
    timer = window.setTimeout(tick, msToNextMinute());
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);
  return now;
}

export interface ViewMoment extends CampusMoment {
  weekday: number;
  isNow: boolean;
}

/** The moment the map is showing: the picked day and time, or now. */
export function useViewMoment(): ViewMoment {
  const now = useCampusNow();
  const picked = useMapStore((s) => s.moment);
  if (!picked) return { ...now, isNow: true };
  return { ...picked, weekday: weekdayOf(picked.date), isNow: false };
}

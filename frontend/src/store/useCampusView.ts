/** Everything the map and the list share: the campus, its rooms, and their status at the chosen time. */
import { useEffect, useMemo } from "react";

import { availabilityProblem, useAvailability, useCampuses } from "../api/hooks";
import { liveAvailability } from "../lib/live";
import { flattenCampus, statusMap } from "../lib/rooms";
import { useViewMoment } from "../lib/useCampusClock";
import { useMapStore } from "./mapStore";
import { validSelection } from "./selection";

export function useCampusView() {
  const slug = useMapStore((s) => s.campus);
  const moment = useMapStore((s) => s.moment);
  const semesterId = useMapStore((s) => s.semesterId);
  const view = useViewMoment();

  const campuses = useCampuses();
  const campus = campuses.data?.find((c) => c.slug === slug) ?? campuses.data?.[0];
  const query = useAvailability(campus?.slug ?? slug, moment, semesterId);

  const { date, time, isNow } = view;
  const availability = useMemo(
    () => (query.data ? liveAvailability(query.data, { date, time, isNow }) : undefined),
    [query.data, date, time, isNow],
  );
  const statuses = useMemo(() => statusMap(availability?.rooms), [availability]);
  const entries = useMemo(() => (campus ? flattenCampus(campus) : []), [campus]);

  // Old or mistyped links: move to a campus and selection that exist.
  const buildingId = useMapStore((s) => s.buildingId);
  const floorId = useMapStore((s) => s.floorId);
  const roomId = useMapStore((s) => s.roomId);
  useEffect(() => {
    if (!campus) return;
    const current = { buildingId, floorId, roomId };
    const valid = validSelection(campus, current);
    if (valid !== current || campus.slug !== slug) useMapStore.setState({ ...valid, campus: campus.slug });
  }, [campus, slug, buildingId, floorId, roomId]);

  return {
    campus,
    campusFailed: campuses.isError && !campuses.data,
    entries,
    statuses,
    availability,
    calendar: campus?.calendar,
    semesterId,
    view,
    problem: availabilityProblem(query),
    /** When the server computed the answer on screen. */
    syncedAt: query.dataUpdatedAt,
    isFetching: query.isFetching,
    retry: (): void => {
      void query.refetch();
    },
  };
}

export type CampusView = ReturnType<typeof useCampusView>;

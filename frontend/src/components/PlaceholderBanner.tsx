/** On every page while the chosen campus holds made-up data (PRD section 0). It cannot be closed. */
import { useCampuses } from "../api/hooks";
import { placeholderNotice } from "../lib/placeholder";
import { useMapStore } from "../store/mapStore";

export function PlaceholderBanner() {
  const slug = useMapStore((s) => s.campus);
  const campuses = useCampuses();
  const campus = campuses.data?.find((c) => c.slug === slug) ?? campuses.data?.[0];
  const notice = campus ? placeholderNotice(campus) : null;
  if (notice === null) return null;
  return (
    <p role="note" aria-label="Placeholder data" className="flex items-stretch border-b border-rule bg-paper-3 text-xs">
      <span aria-hidden="true" className="hatch w-6 shrink-0" />
      <span className="px-3 py-1.5">
        <strong className="font-semibold">Placeholder data.</strong> {notice}
      </span>
    </p>
  );
}

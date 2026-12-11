/** What the app must say about campus data that is made up or not measured (PRD section 0). */
import type { Building, Campus } from "../api/types";

/** Why this campus must not be taken for the real one, or null when nothing on it is made up. */
export function placeholderNotice(campus: Campus): string | null {
  const madeUp = campus.buildings.filter((b) => b.is_placeholder).map((b) => b.code);
  if (madeUp.length === 0) return null;
  if (madeUp.length === campus.buildings.length) return "Buildings, rooms and classes here are made up.";
  const names = new Intl.ListFormat("en", { type: "conjunction" }).format(madeUp);
  return madeUp.length === 1 ? `${names} is made up, with its rooms and classes.` : `${names} are made up, with their rooms and classes.`;
}

/** No floor plan and no model: the map arranges the rooms itself. */
function hasUnknownRooms(building: Building): boolean {
  if (building.model_url) return false;
  const rooms = building.floors.flatMap((f) => f.rooms);
  return rooms.length > 0 && (building.footprint === null || rooms.some((r) => r.layout === null));
}

/** What the map shows, the campus or one building, that is not where it really is. */
export function layoutNote(campus: Campus, building: Building | undefined): string | null {
  if (building && hasUnknownRooms(building)) return "Rooms are drawn in a simple grid. Their real positions are not known yet.";
  if (!building && campus.buildings.some((b) => b.footprint === null)) return "Some buildings are drawn in a row. Their real positions are not known yet.";
  return campus.site?.note ?? null;
}

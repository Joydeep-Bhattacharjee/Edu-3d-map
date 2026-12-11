/** The list beside the map: find a place by name or kind, and go there. */
import { useState } from "react";

import type { Building, Campus, CampusSite, Landmark } from "../../api/types";
import { thumbnail } from "./photoTour";

const OUTDOORS = "Outdoors";
const BUILDINGS = "Buildings";

type Entry = { name: string; detail: string; go: () => void };

type Props = {
  campus: Campus;
  site: CampusSite;
  onBuilding: (building: Building, level: number) => void;
  onLandmark: (landmark: Landmark) => void;
  /** Opens the photo tour at a spot. */
  onPhotos: (stop: number) => void;
  onClose: () => void;
};

/** Every place on the campus, by kind. */
function groupPlaces({ campus, site, onBuilding, onLandmark, onPhotos }: Omit<Props, "onClose">): Map<string, Entry[]> {
  const groups = new Map<string, Entry[]>();
  const add = (kind: string, entry: Entry) => groups.set(kind, [...(groups.get(kind) ?? []), entry]);
  for (const building of campus.buildings) {
    const floors = building.floors.length;
    add(BUILDINGS, { name: building.name, detail: `${floors} floor${floors === 1 ? "" : "s"}`, go: () => onBuilding(building, 0) });
  }
  for (const place of site.places) {
    const building = campus.buildings.find((b) => b.code === place.building);
    if (!building) continue;
    const floor = place.level === 0 ? "ground floor" : `floor ${place.level}`;
    const stop = site.tour.findIndex(({ name }) => name === place.name);
    add(place.category, { name: place.name, detail: `${building.name}, ${floor}`, go: () => (stop >= 0 ? onPhotos(stop) : onBuilding(building, place.level)) });
  }
  for (const landmark of site.landmarks) add(OUTDOORS, { name: landmark.name, detail: "", go: () => onLandmark(landmark) });
  return groups;
}

export function PlacesPanel({ onClose, ...places }: Props) {
  const { campus, site, onPhotos } = places;
  const [query, setQuery] = useState("");
  const wanted = query.trim().toLowerCase();
  const groups = [...groupPlaces(places)]
    .map(([kind, entries]) => [kind, entries.filter((e) => `${e.name} ${e.detail} ${kind}`.toLowerCase().includes(wanted))] as const)
    .filter(([, entries]) => entries.length > 0);
  const spots = site.tour.flatMap((spot, stop) => (`${spot.name} ${spot.area}`.toLowerCase().includes(wanted) ? [{ spot, stop }] : []));

  return (
    <aside aria-label="Places" className="absolute inset-0 z-30 flex flex-col bg-paper md:static md:w-72 md:shrink-0 md:border-r md:border-rule">
      <header className="relative bg-brand text-paper">
        {site.photo && <img src={site.photo} alt="" width={640} height={360} className="h-32 w-full object-cover opacity-70" />}
        <div className={site.photo ? "absolute inset-x-0 bottom-0 bg-linear-to-t from-black/75 to-transparent px-4 pt-8 pb-3" : "px-4 py-3"}>
          <h2 className="text-lg leading-tight font-bold">{site.title ?? campus.name}</h2>
          {site.title && <p className="text-sm">{campus.name}</p>}
        </div>
        <button type="button" className="absolute top-2 right-2 grid size-9 place-items-center rounded-full bg-black/55 text-xl leading-none hover:bg-black/75" aria-label="Close places" onClick={onClose}>
          ×
        </button>
      </header>
      <div className="border-b border-rule p-3">
        <label className="sr-only" htmlFor="place-search">
          Search places
        </label>
        <input id="place-search" type="search" className="field" placeholder="Search places" value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto pb-4">
        {spots.length > 0 && (
          <section aria-label="See inside">
            <h3 className="px-4 pt-4 pb-1 text-sm font-bold text-brand">See inside</h3>
            <ul>
              {spots.map(({ spot, stop }) => (
                <li key={spot.name}>
                  <button type="button" className="flex w-full items-center gap-3 px-4 py-1.5 text-left hover:bg-paper-2" onClick={() => onPhotos(stop)}>
                    <img src={thumbnail(spot.photos[0] ?? "")} alt="" width={160} height={120} loading="lazy" className="h-12 w-16 shrink-0 rounded-[4px] object-cover" />
                    <span>
                      <span className="block text-sm leading-tight font-semibold">{spot.name}</span>
                      <span className="block text-xs text-ink-2">
                        {spot.area} · {spot.photos.length} photo{spot.photos.length === 1 ? "" : "s"}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
        {groups.map(([kind, entries]) => (
          <section key={kind} aria-label={kind}>
            <h3 className="px-4 pt-4 pb-1 text-sm font-bold text-brand">{kind}</h3>
            <ul>
              {entries.map((entry) => (
                <li key={entry.name}>
                  <button type="button" className="w-full px-4 py-2 text-left hover:bg-paper-2" onClick={entry.go}>
                    <span className="block font-semibold">{entry.name}</span>
                    {entry.detail && <span className="block text-xs text-ink-2">{entry.detail}</span>}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
        {groups.length === 0 && spots.length === 0 && <p className="p-4 text-sm text-ink-2">No place matches “{query.trim()}”.</p>}
      </div>
    </aside>
  );
}

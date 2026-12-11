import { lazy, Suspense, useCallback, useEffect, useMemo } from "react";
import { Navigate, useNavigate } from "react-router";
import { useShallow } from "zustand/react/shallow";

import type { Building, Floor, Room } from "../../api/types";
import { AvailabilityBar } from "../../components/AvailabilityBar";
import { ErrorBoundary } from "../../components/ErrorBoundary";
import { Legend } from "../../components/Legend";
import { RoomSearch } from "../../components/RoomSearch";
import type { RoomEntry } from "../../lib/rooms";
import { layoutNote } from "../../lib/placeholder";
import { floorLabel } from "../../lib/rooms";
import { useMapStore } from "../../store/mapStore";
import { defaultFloorId } from "../../store/selection";
import { useCampusView } from "../../store/useCampusView";
import { RoomPanel } from "../room/RoomPanel";
import { FreeNowStrip } from "./FreeNowStrip";
import type { FreeCounts } from "./labelPlacement";
import { countFree } from "./labelPlacement";
import { Breadcrumb, FloorStepper, SceneFallback } from "./MapOverlays";

const loadScene = () => import("./CampusScene");
const CampusScene = lazy(loadScene);
const LIST_FALLBACK = "/list?fallback=webgl";

let webGLSupport: boolean | null = null;

/** Probed once per page load, and the probe context is released: browsers cap live contexts. */
export function supportsWebGL(): boolean {
  if (webGLSupport !== null) return webGLSupport;
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    webGLSupport = Boolean(gl);
  } catch {
    webGLSupport = false;
  }
  return webGLSupport;
}

export function MapPage() {
  const navigate = useNavigate();
  const { campus, campusFailed, entries, statuses, ...view } = useCampusView();
  const { buildingId, floorId, roomId, cameraNonce, selectBuilding, selectFloor, selectRoom, focusRoom, resetView } = useMapStore(
    useShallow((s) => ({
      buildingId: s.buildingId,
      floorId: s.floorId,
      roomId: s.roomId,
      cameraNonce: s.cameraNonce,
      selectBuilding: s.selectBuilding,
      selectFloor: s.selectFloor,
      selectRoom: s.selectRoom,
      focusRoom: s.focusRoom,
      resetView: s.resetView,
    })),
  );
  const isWebGL = useMemo(supportsWebGL, []);
  useEffect(() => {
    // Fetch the 3D code together with the campus data, not after it. A failure shows when it is drawn.
    if (isWebGL) loadScene().catch(() => undefined);
  }, [isWebGL]);
  const openList = useCallback(() => void navigate(LIST_FALLBACK, { replace: true }), [navigate]);

  const building = campus?.buildings.find((b) => b.id === buildingId);
  const floor = building?.floors.find((f) => f.id === floorId);
  const selectedEntry = entries.find((e) => e.room.id === roomId);
  const freeByFloor = useMemo(
    () => new Map<number, FreeCounts | null>((building?.floors ?? []).map((f) => [f.id, countFree(f.rooms, statuses)])),
    [building, statuses],
  );

  if (!isWebGL) return <Navigate to={LIST_FALLBACK} replace />;
  if (campusFailed) return <SceneFallback reason="Campus data could not be loaded. Check your connection." />;

  const note = campus ? layoutNote(campus, building) : null;
  const openBuilding = (b: Building) => selectBuilding(b.id, defaultFloorId(b));
  const openRoom = (room: Room, f: Floor) => focusRoom({ buildingId: room.building_id, floorId: f.id, roomId: room.id });
  const openEntry = (e: RoomEntry) => focusRoom({ buildingId: e.building.id, floorId: e.floor.id, roomId: e.room.id });

  return (
    <div className="flex h-full flex-col">
      <h1 className="sr-only">{campus ? `${campus.name} map` : "Campus map"}</h1>
      <AvailabilityBar {...view}>
        <RoomSearch entries={entries} statuses={statuses} onSelect={openEntry} />
      </AvailabilityBar>

      <div className="relative min-h-0 flex-1">
        {campus ? (
          <ErrorBoundary fallback={<SceneFallback reason="Your device could not draw the 3D map." />}>
            <Suspense fallback={<p className="p-6 text-sm text-ink-3">Loading 3D map…</p>}>
              <CampusScene
                campus={campus}
                statuses={statuses}
                buildingId={buildingId}
                floorId={floorId}
                roomId={roomId}
                cameraNonce={cameraNonce}
                onSelectBuilding={openBuilding}
                onSelectRoom={openRoom}
                onClearRoom={() => selectRoom(null)}
                onContextLost={openList}
              />
            </Suspense>
          </ErrorBoundary>
        ) : (
          <p className="p-6 text-sm text-ink-3">Loading campus…</p>
        )}

        {campus && (
          <div className="pointer-events-none absolute inset-x-3 top-3 flex items-start justify-between gap-2">
            <div className="pointer-events-auto">
              <Breadcrumb campus={campus} building={building} floorName={floor ? floorLabel(floor) : null} onCampus={resetView} />
            </div>
            <button type="button" className="btn btn-line pointer-events-auto bg-paper" onClick={resetView}>
              Reset view
            </button>
          </div>
        )}

        {building && (
          // On phones the room sheet covers the lower 60%: the floors stay above it, and scroll.
          <div
            className={`absolute left-3 top-16 overflow-auto ${note ? "max-h-[calc(100%-12rem)]" : "max-h-[calc(100%-8rem)]"} ${selectedEntry ? "max-sm:max-h-[calc(40%-4.5rem)]" : ""}`}
          >
            <FloorStepper building={building} floorId={floorId} freeByFloor={freeByFloor} onSelect={selectFloor} />
          </div>
        )}

        <div className="pointer-events-none absolute inset-x-3 bottom-3 space-y-2 *:pointer-events-auto">
          {note && <p className="plate w-fit px-3 py-2 text-xs text-ink-2">{note}</p>}
          <div className="w-fit">
            <Legend />
          </div>
          {!building && !selectedEntry && <FreeNowStrip entries={entries} statuses={statuses} view={view.view} onSelect={openEntry} />}
        </div>

        {selectedEntry && (
          <RoomPanel
            key={selectedEntry.room.id}
            entry={selectedEntry}
            status={statuses.get(selectedEntry.room.id)}
            isStatusUnavailable={view.problem !== null}
            semesterId={view.semesterId}
            onClose={() => selectRoom(null)}
          />
        )}
      </div>
    </div>
  );
}

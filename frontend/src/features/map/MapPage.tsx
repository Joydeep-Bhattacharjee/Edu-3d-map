import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Navigate, useNavigate } from "react-router";
import { useShallow } from "zustand/react/shallow";

import type { Building, Floor, Landmark, Room, TourStop } from "../../api/types";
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
import type { FlightRequest, TurnRequest, ZoomRequest } from "./CameraRig";
import { Breadcrumb, FloorStepper, MapButtons, SceneFallback } from "./MapOverlays";
import type { TourPosition } from "./photoTour";
import { PhotoViewer } from "./PhotoViewer";
import { PlacesPanel } from "./PlacesPanel";
import { useFullScreen } from "./useFullScreen";
import { useWalk } from "./useWalk";
import { WalkHud } from "./WalkHud";

const loadScene = () => import("./CampusScene");
const CampusScene = lazy(loadScene);
/** Narrower than this, the list of places starts closed and the map gets the room. */
const PANEL_MIN_WIDTH = 1280;
const PHONE_WIDTH = 768;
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
  const [zoom, setZoom] = useState<ZoomRequest>({ id: 0, direction: 1 });
  const [flight, setFlight] = useState<FlightRequest>({ id: 0, to: [0, 0, 0] });
  const [isPanelOpen, setPanelOpen] = useState(() => window.innerWidth >= PANEL_MIN_WIDTH);
  const [isFlat, setFlat] = useState(true); // the plain map first, the 3D one a press away
  const [photo, setPhoto] = useState<TourPosition | null>(null);
  const [turn, setTurn] = useState<TurnRequest>({ id: 0, direction: 0 });
  const walk = useWalk(campus?.site, photo !== null);
  const map = useRef<HTMLDivElement>(null);
  const needle = useRef<HTMLSpanElement>(null);
  const { isFullScreen, toggle: toggleFullScreen } = useFullScreen(map);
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
  const site = campus?.site;
  const tour: readonly TourStop[] = site?.tour ?? [];
  const { entrance, isWalking } = walk;
  const closePanelOnPhone = () => {
    if (window.innerWidth < PHONE_WIDTH) setPanelOpen(false);
  };
  const openPhotos = (stop: number) => setPhoto({ stop, photo: 0 });
  const walkFrom = (stop: TourStop) => {
    resetView();
    setPhoto(null);
    closePanelOnPhone();
    walk.go(stop, true);
  };
  const openPlace = (b: Building, level: number) => {
    walk.stop();
    selectBuilding(b.id, b.floors.find((f) => f.level === level)?.id ?? defaultFloorId(b));
    closePanelOnPhone();
  };
  const flyTo = ({ x, y, z }: Landmark) => {
    walk.stop();
    resetView();
    setFlight(({ id }) => ({ id: id + 1, to: [x, Math.max(0, y - 3), z] }));
    closePanelOnPhone();
  };
  const openRoom = (room: Room, f: Floor) => focusRoom({ buildingId: room.building_id, floorId: f.id, roomId: room.id });
  const openEntry = (e: RoomEntry) => {
    walk.stop();
    focusRoom({ buildingId: e.building.id, floorId: e.floor.id, roomId: e.room.id });
  };

  return (
    <div className="flex h-full flex-col">
      <h1 className="sr-only">{campus ? `${campus.name} map` : "Campus map"}</h1>
      <AvailabilityBar {...view}>
        <RoomSearch entries={entries} statuses={statuses} onSelect={openEntry} />
      </AvailabilityBar>

      <div className="relative flex min-h-0 flex-1">
      {campus && site && isPanelOpen && <PlacesPanel campus={campus} site={site} onBuilding={openPlace} onLandmark={flyTo} onPhotos={openPhotos} onClose={() => setPanelOpen(false)} />}
      <div ref={map} className="relative min-h-0 min-w-0 flex-1 bg-paper">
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
                zoom={zoom}
                flight={flight}
                turn={turn}
                isFlat={Boolean(site) && isFlat}
                walk={walk.scene}
                needle={needle}
                onPhoto={openPhotos}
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

        {campus && !isWalking && (
          <div className="pointer-events-none absolute inset-x-3 top-3 flex items-start justify-between gap-2">
            <div className="pointer-events-auto flex flex-wrap items-center gap-2">
              {site && !isPanelOpen && (
                <button type="button" className="btn btn-ink" onClick={() => setPanelOpen(true)}>
                  Places
                </button>
              )}
              {entrance && (
                <button type="button" className="btn btn-ink" onClick={() => walkFrom(entrance)}>
                  Walk inside
                </button>
              )}
              <Breadcrumb campus={campus} building={building} floorName={floor ? floorLabel(floor) : null} onCampus={resetView} />
            </div>
            <MapButtons
              onReset={resetView}
              onZoom={(direction) => setZoom(({ id }) => ({ id: id + 1, direction }))}
              onFullScreen={toggleFullScreen}
              isFullScreen={isFullScreen}
              onFlat={site ? () => setFlat((flat) => !flat) : undefined}
              isFlat={Boolean(site) && isFlat}
              onTurn={(direction) => setTurn(({ id }) => ({ id: id + 1, direction }))}
              needle={needle}
            />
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

        <div className={`pointer-events-none absolute inset-x-3 bottom-3 space-y-2 *:pointer-events-auto ${isWalking ? "hidden" : ""}`}>
          {note && <p className="plate w-fit px-3 py-2 text-xs text-ink-2">{note}</p>}
          <div className="w-fit">
            <Legend />
          </div>
          {!building && !selectedEntry && <FreeNowStrip entries={entries} statuses={statuses} view={view.view} onSelect={openEntry} />}
        </div>

        {isWalking && (
          <WalkHud
            tour={tour}
            place={walk.place}
            message={walk.message}
            isPaused={photo !== null}
            onHold={walk.hold}
            onGo={(stop) => walk.go(stop, false)}
            onPhotos={(stop) => openPhotos(tour.indexOf(stop))}
            onExit={walk.stop}
          />
        )}
        {photo && <PhotoViewer stops={tour} at={photo} from={isWalking ? "walk" : "map"} onMove={setPhoto} onWalk={entrance ? walkFrom : undefined} onClose={() => setPhoto(null)} />}

        {site?.attribution && (
          <p className="pointer-events-none absolute right-2 bottom-1 text-[10px] text-ink-2">{site.attribution}</p>
        )}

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
    </div>
  );
}

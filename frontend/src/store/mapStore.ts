/** Map navigation state: campus, then building, then floor, then room (PRD F1). */
import { create } from "zustand";

import type { CampusMoment } from "../lib/time";

export interface RoomFocus {
  buildingId: number;
  floorId: number;
  roomId: number;
}

interface MapState {
  campus: string;
  buildingId: number | null;
  floorId: number | null;
  roomId: number | null;
  /** null means "now"; otherwise a chosen campus-local day and time. */
  moment: CampusMoment | null;
  semesterId: number | null;
  /** Bumped to ask the camera to return to the campus overview. */
  cameraNonce: number;
  setCampus: (slug: string) => void;
  selectBuilding: (buildingId: number | null, defaultFloorId?: number | null) => void;
  selectFloor: (floorId: number) => void;
  selectRoom: (roomId: number | null) => void;
  focusRoom: (focus: RoomFocus) => void;
  setMoment: (moment: CampusMoment | null) => void;
  setSemester: (semesterId: number | null) => void;
  resetView: () => void;
}

export const useMapStore = create<MapState>()((set) => ({
  campus: "main",
  buildingId: null,
  floorId: null,
  roomId: null,
  moment: null,
  semesterId: null,
  cameraNonce: 0,
  setCampus: (slug) =>
    set((s) => (s.campus === slug ? s : { campus: slug, buildingId: null, floorId: null, roomId: null, semesterId: null })),
  selectBuilding: (buildingId, defaultFloorId = null) =>
    set({ buildingId, floorId: buildingId === null ? null : defaultFloorId, roomId: null }),
  selectFloor: (floorId) => set({ floorId, roomId: null }),
  selectRoom: (roomId) => set({ roomId }),
  focusRoom: ({ buildingId, floorId, roomId }) => set({ buildingId, floorId, roomId }),
  setMoment: (moment) => set({ moment }),
  setSemester: (semesterId) => set({ semesterId }),
  resetView: () => set((s) => ({ buildingId: null, floorId: null, roomId: null, cameraNonce: s.cameraNonce + 1 })),
}));

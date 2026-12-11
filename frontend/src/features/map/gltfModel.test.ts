import { BoxGeometry, Group, Mesh, MeshStandardMaterial } from "three";
import { describe, expect, test, vi } from "vitest";

import { STATUS_META } from "../../lib/status";
import { statusMap } from "../../lib/rooms";
import { CAMPUS, STATUSES } from "../../test/fixtures";
import type { ModelView } from "./gltfModel";
import { findRoom, paintModel, roomsByMesh } from "./gltfModel";

const [ab1] = CAMPUS.buildings;
if (!ab1) throw new Error("fixture");
const byMesh = roomsByMesh(ab1);
const view: ModelView = { mode: "focused", statuses: statusMap(STATUSES), roomId: null, selectedLevel: 0 };

function mesh(name: string) {
  const made = new Mesh(new BoxGeometry(), new MeshStandardMaterial({ color: "#ffffff" }));
  made.name = name;
  return made;
}

/** Like a Blender export: floors as groups, room 101 as one mesh, room 102 with two materials. */
function model() {
  const root = new Group();
  const ground = new Group();
  ground.name = "MAIN_AB1_F0";
  const first = new Group();
  first.name = "MAIN_AB1_F1";
  const multi = new Group();
  multi.name = "MESH_102";
  const single = mesh("MESH_101");
  const walls = mesh("MESH_102_1");
  const door = mesh("MESH_102_2");
  const shell = mesh("SHELL");
  multi.add(walls, door);
  ground.add(single, multi, shell);
  first.add(mesh("MESH_201"));
  root.add(ground, first);
  return { root, ground, first, single, walls, door, shell };
}

const colorOf = (m: Mesh) => `#${(m.material as MeshStandardMaterial).color.getHexString()}`;

describe("paintModel", () => {
  test("colours a room by its mesh name", () => {
    const m = model();
    paintModel(m.root, byMesh, view);
    expect(colorOf(m.single)).toBe(STATUS_META.free.scene);
    expect(colorOf(m.shell)).toBe("#ffffff");
  });

  test("colours every part of a room that has several materials", () => {
    const m = model();
    paintModel(m.root, byMesh, view);
    expect(colorOf(m.walls)).toBe(STATUS_META.occupied.scene);
    expect(colorOf(m.door)).toBe(STATUS_META.occupied.scene);
    expect(findRoom(m.door, byMesh)?.room.code).toBe("102");
    expect(findRoom(m.shell, byMesh)).toBeNull();
  });

  test("a room without an answer is never painted free", () => {
    const m = model();
    paintModel(m.root, byMesh, { ...view, statuses: new Map() });
    expect(colorOf(m.single)).toBe(STATUS_META.pending.scene);
  });

  test("shows only the chosen floor of the focused building", () => {
    const m = model();
    paintModel(m.root, byMesh, { ...view, selectedLevel: 1 });
    expect([m.ground.visible, m.first.visible]).toEqual([false, true]);
    paintModel(m.root, byMesh, { ...view, mode: "overview" });
    expect([m.ground.visible, m.first.visible]).toEqual([true, true]);
  });

  test("fades the whole building out of focus, then restores its own materials", () => {
    const m = model();
    const original = m.shell.material as MeshStandardMaterial;
    const undo = paintModel(m.root, byMesh, { ...view, mode: "dimmed" });
    const faded = m.shell.material as MeshStandardMaterial;
    expect(faded).not.toBe(original);
    expect(faded.opacity).toBeCloseTo(0.35);
    const disposed = vi.fn();
    faded.addEventListener("dispose", disposed);
    undo();
    expect(m.shell.material).toBe(original);
    expect(original.opacity).toBe(1);
    expect(disposed).toHaveBeenCalledTimes(1);
  });
});

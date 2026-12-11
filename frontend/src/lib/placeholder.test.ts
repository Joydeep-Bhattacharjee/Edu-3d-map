import { describe, expect, test } from "vitest";

import type { Building, Campus } from "../api/types";
import { CAMPUS } from "../test/fixtures";
import { layoutNote, placeholderNotice } from "./placeholder";

function withPlaceholders(...codes: string[]): Campus {
  return { ...CAMPUS, buildings: CAMPUS.buildings.map((b) => ({ ...b, is_placeholder: codes.includes(b.code) })) };
}

describe("placeholder notice", () => {
  test("says nothing about a real campus, or one without buildings", () => {
    expect(placeholderNotice(CAMPUS)).toBeNull();
    expect(placeholderNotice({ ...CAMPUS, buildings: [] })).toBeNull();
  });

  test("covers the whole campus when every building is made up", () => {
    expect(placeholderNotice(withPlaceholders("AB1", "AB2"))).toBe("Buildings, rooms and classes here are made up.");
  });

  test("names the made-up buildings among real ones", () => {
    expect(placeholderNotice(withPlaceholders("AB2"))).toBe("AB2 is made up, with its rooms and classes.");
    const third = { ...CAMPUS.buildings[0], id: 12, code: "AB3", is_placeholder: false } as Building;
    const mixed = withPlaceholders("AB1", "AB2");
    expect(placeholderNotice({ ...mixed, buildings: [...mixed.buildings, third] })).toBe("AB1 and AB2 are made up, with their rooms and classes.");
  });
});

describe("layout note", () => {
  const [ab1] = CAMPUS.buildings;
  if (!ab1) throw new Error("fixture");
  const surveyed: Building = {
    ...ab1,
    floors: ab1.floors.map((f) => ({ ...f, rooms: f.rooms.map((r) => ({ ...r, layout: { x: 0, z: 0, w: 4, d: 4 } })) })),
  };

  test("is unknown while the map has to arrange the rooms itself", () => {
    expect(layoutNote(CAMPUS, ab1)).toMatch(/simple grid/);
    expect(layoutNote(CAMPUS, { ...surveyed, footprint: null })).toMatch(/simple grid/);
  });

  test("is known from measured rooms or a Blender model", () => {
    expect(layoutNote(CAMPUS, surveyed)).toBeNull();
    expect(layoutNote(CAMPUS, { ...ab1, model_url: "/models/ab1.glb" })).toBeNull();
  });

  test("a building without rooms has nothing to arrange", () => {
    expect(layoutNote(CAMPUS, { ...ab1, floors: [] })).toBeNull();
  });

  test("otherwise passes on what the campus file says about its model", () => {
    const site = { model_url: "/models/edu/site.glb", note: "First draft.", view: null, title: null, photo: null, attribution: null, places: [], tour: [], landmarks: [] };
    const campus = { ...CAMPUS, site, buildings: [surveyed] };
    expect(layoutNote(campus, undefined)).toBe("First draft.");
    expect(layoutNote(campus, surveyed)).toBe("First draft.");
  });

  test("on the campus, says when buildings have no known place", () => {
    expect(layoutNote(CAMPUS, undefined)).toMatch(/positions are not known/); // AB2 has no footprint
    expect(layoutNote({ ...CAMPUS, buildings: [ab1] }, undefined)).toBeNull();
  });
});

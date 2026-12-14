/// <reference types="node" />
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, test } from "vitest";

const FOLDER = "public/models/edu";
const MAX_CAMPUS_BYTES = 5 * 1024 * 1024; // PRD 9

interface Gltf {
  nodes: { name?: string }[];
  materials: { name: string }[];
  meshes: { primitives: { attributes: Record<string, number>; material: number }[] }[];
}

/** The JSON part of a .glb file. */
function gltfOf(file: string): Gltf {
  const data = readFileSync(`${FOLDER}/${file}`);
  return JSON.parse(data.subarray(20, 20 + data.readUInt32LE(12)).toString("utf8")) as Gltf;
}

/** Node names from the JSON part of a .glb file. */
function nodeNames(file: string): string[] {
  return gltfOf(file).nodes.flatMap((node) => node.name ?? []);
}

/** The materials surfaces.ts lays a texture on, as the model build reads them. */
const TEXTURED = new Set(JSON.parse(readFileSync("scripts/campus-model/textured.json", "utf8")) as string[]);

describe("campus models", () => {
  test("load within the size the PRD allows for a campus", () => {
    const bytes = readdirSync(FOLDER).reduce((sum, file) => sum + readFileSync(`${FOLDER}/${file}`).byteLength, 0);
    expect(bytes).toBeGreaterThan(0);
    expect(bytes).toBeLessThanOrEqual(MAX_CAMPUS_BYTES);
  });

  test.each([
    ["academic.glb", ["ACAD_F0", "ACAD_F1", "ACAD_F2", "ACAD_F3"]],
    ["admissions.glb", ["ADM_F0", "ADM_F1", "ADM_F2"]],
    ["cafeteria.glb", ["CAF_F0", "CAF_F1"]],
    ["site.glb", ["SITE_GROUND", "SITE_TALL"]],
  ])("%s has the parts the map shows and hides", (file, parts) => {
    expect(nodeNames(file)).toEqual(expect.arrayContaining(parts));
  });

  test.each(readdirSync(FOLDER).filter((file) => file.endsWith(".glb")))("%s keeps texture coordinates only where a texture is laid", (file) => {
    const gltf = gltfOf(file);
    const primitives = gltf.meshes.flatMap((mesh) => mesh.primitives);
    const wrong = primitives.flatMap(({ attributes, material }) => {
      const name = gltf.materials[material]?.name ?? "";
      return TEXTURED.has(name) === "TEXCOORD_0" in attributes ? [] : [name];
    });
    expect(primitives.length).toBeGreaterThan(0);
    expect(wrong).toEqual([]);
  });
});

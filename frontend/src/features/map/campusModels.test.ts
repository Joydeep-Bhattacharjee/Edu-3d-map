/// <reference types="node" />
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, test } from "vitest";

const FOLDER = "public/models/edu";
const MAX_CAMPUS_BYTES = 5 * 1024 * 1024; // PRD 9

/** Node names from the JSON part of a .glb file. */
function nodeNames(file: string): string[] {
  const data = readFileSync(`${FOLDER}/${file}`);
  const json = JSON.parse(data.subarray(20, 20 + data.readUInt32LE(12)).toString("utf8")) as { nodes: { name?: string }[] };
  return json.nodes.flatMap((node) => node.name ?? []);
}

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
});

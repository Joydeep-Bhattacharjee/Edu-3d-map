/** Writes the campus models, and where one can walk in them, to public/models/edu. Run with: npm run build:campus */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { academicBuilding } from "./academic.mjs";
import { admissionsBuilding } from "./admissions.mjs";
import { cafeteriaBuilding } from "./cafeteria.mjs";
import { saveModel } from "./kit.mjs";
import { OUTLINE as NOVUS, novusBuilding } from "./novus.mjs";
import { APPROACH, CAMPUS, campusSite } from "./site.mjs";
import { bakeWalk } from "./walkable.mjs";

const DATA = new URL("../../../backend/data/edu_main.json", import.meta.url);
const EYE_HEIGHT = 1.6; // EYE_HEIGHT in src/features/map/walker.ts
const OUT = fileURLToPath(new URL("../../public/models/edu/", import.meta.url));
const MODELS = { academic: academicBuilding, admissions: admissionsBuilding, cafeteria: cafeteriaBuilding, novus: novusBuilding, site: campusSite };

mkdirSync(OUT, { recursive: true });
const allParts = [];
for (const [name, build] of Object.entries(MODELS)) {
  const parts = build();
  allParts.push(...parts);
  const bytes = await saveModel(parts, `${OUT}${name}.glb`);
  process.stdout.write(`${name}.glb ${Math.round(bytes / 1024)} kB\n`);
}

const { tour, walk } = JSON.parse(readFileSync(DATA, "utf8")).site;
const stops = [...tour].sort((a, b) => Number(b.name === walk.start) - Number(a.name === walk.start));
const { file, report } = bakeWalk(allParts, stops, [CAMPUS, APPROACH, NOVUS], EYE_HEIGHT);
const json = JSON.stringify(file);
writeFileSync(`${OUT}walk.json`, json);
process.stdout.write(`walk.json ${Math.round(json.length / 1024)} kB\n${report.map((line) => `  ${line}\n`).join("")}`);

/** What each material named in scripts/campus-model/kit.mjs looks like in daylight. */
import { useTexture } from "@react-three/drei";
import type { Material, Object3D, Texture } from "three";
import { DoubleSide, Mesh, MeshStandardMaterial, RepeatWrapping, SRGBColorSpace, Vector2 } from "three";

import { leafTexture, louvreTexture, marbleTexture, muralTexture, octagonTexture, plankTexture, ribNormals, tileTexture } from "./paintedTextures";
import { TEXTURE_METRES } from "./textureMetres";

const FILES = {
  brick: "/textures/brick.jpg",
  brickNormal: "/textures/brick_normal.jpg",
  grass: "/textures/grass.jpg",
  grassNormal: "/textures/grass_normal.jpg",
  concrete: "/textures/concrete.jpg",
  wood: "/textures/wood.jpg",
};
type Photos = Record<keyof typeof FILES, Texture>;
export type Surfaces = ReadonlyMap<string, MeshStandardMaterial>;

/** The models' texture coordinates are in metres, so one copy of a texture is `metres` wide. */
function covering(texture: Texture, metres: number, isColor = true): Texture {
  const copy = texture.clone();
  copy.wrapS = RepeatWrapping;
  copy.wrapT = RepeatWrapping;
  copy.repeat.set(1 / metres, 1 / metres);
  copy.anisotropy = 8;
  if (isColor) copy.colorSpace = SRGBColorSpace;
  copy.needsUpdate = true;
  return copy;
}

/** Novus stands turned 12° from north (scripts/campus-model/novusFrame.mjs): its floors are laid along its walls. */
const NOVUS_TURN = -Math.atan2(0.2124, 0.9771);

function alongNovus(texture: Texture): Texture {
  texture.rotation = NOVUS_TURN;
  return texture;
}

type Look = ConstructorParameters<typeof MeshStandardMaterial>[0];

/** A look with a texture needs its material named in scripts/campus-model/textured.json, or the model has no texture coordinates for it. */
function masonry(photos: Photos): Record<string, Look> {
  const brick = covering(photos.brick, TEXTURE_METRES.brick);
  const brickNormal = covering(photos.brickNormal, TEXTURE_METRES.brick, false);
  const concrete = covering(photos.concrete, TEXTURE_METRES.concrete);
  const ribs = { normalMap: covering(ribNormals(6), 1.8, false), normalScale: new Vector2(0.9, 0.9), roughness: 0.5, metalness: 0.15 };
  return {
    brick: { map: brick, normalMap: brickNormal, roughness: 0.9 },
    roof: { ...ribs, color: "#c4614a" },
    roofLight: { ...ribs, color: "#d07c63" },
    roofSeam: { color: "#a94f3a", roughness: 0.6 },
    concrete: { map: concrete, color: "#ebe6da", roughness: 0.95 },
    road: { map: concrete, color: "#eadfca", roughness: 1 },
    cream: { color: "#efe6d2", roughness: 0.85 },
    white: { color: "#f3f2ee", roughness: 0.55 },
    curb: { color: "#f3efe4", roughness: 0.9 },
    stone: { map: covering(tileTexture(40, 3, 66, 8, 0.05), 4.8), roughness: 0.45 },
    stoneDark: { map: concrete, color: "#7f8082", roughness: 0.8 },
    tile: { map: covering(tileTexture(33, 40, 70, 6, 0), 2.6), roughness: 0.6 },
    court: { map: covering(tileTexture(12, 32, 58, 8, 0), 2.4), roughness: 0.85 },
    wood: { map: covering(photos.wood, TEXTURE_METRES.wood), roughness: 0.6 },
    louvre: { map: covering(louvreTexture(8), 1.2), roughness: 0.6 }, // a slat every 15 cm
    planks: { map: alongNovus(covering(plankTexture(8), 1.2)), roughness: 0.65 }, // 15 cm by 60 cm
    octagon: { map: alongNovus(covering(octagonTexture(4), 2.4)), roughness: 0.3 }, // 60 cm tiles
    marble: { map: alongNovus(covering(marbleTexture(4), 3.2)), roughness: 0.25 }, // 80 cm tiles
    mural: { map: covering(muralTexture(), 2.4), roughness: 0.2, metalness: 0.1 },
  };
}

function greenery(photos: Photos): Record<string, Look> {
  const grass = { map: covering(photos.grass, 5), normalMap: covering(photos.grassNormal, 5, false), roughness: 1 };
  const hanging = { map: covering(leafTexture("#55763a", 3600), 1.1), roughness: 0.95 };
  return {
    lawn: { ...grass },
    field: { ...grass, color: "#f6ffdd" },
    hedge: { ...hanging, color: "#e4f2cf" },
    vine: { ...hanging, color: "#e6f0b8" },
    leaf: { ...hanging, color: "#eef8d8" },
    leafDark: { ...hanging, color: "#cfe2b4" },
    trunk: { color: "#7a6048", roughness: 1 },
    land: { color: "#ebe6da", roughness: 1 },
    street: { color: "#ffffff", roughness: 1 },
    block: { color: "#ddd7ca", roughness: 1 },
    water: { color: "#a5d0e8", roughness: 0.3 },
  };
}

const FITTINGS: Record<string, Look> = {
  steel: { color: "#262c33", roughness: 0.45, metalness: 0.5 },
  black: { color: "#1c1f23", roughness: 0.55 },
  screen: { color: "#0f1316", roughness: 0.2, metalness: 0.3 },
  gold: { color: "#c2932f", roughness: 0.4, metalness: 0.5 },
  solar: { color: "#0f1c33", roughness: 0.15, metalness: 0.7 },
  glass: { color: "#c6dde4", roughness: 0.08, metalness: 0.35, transparent: true, opacity: 0.4 },
  glassDark: { color: "#51707f", roughness: 0.06, metalness: 0.9 },
  canopy: { color: "#e2eff3", roughness: 0.1, metalness: 0.2, transparent: true, opacity: 0.25 },
};

function leafClump(): MeshStandardMaterial {
  const map = leafTexture(null, 900);
  map.colorSpace = SRGBColorSpace;
  return new MeshStandardMaterial({ name: "leafClump", map, alphaTest: 0.35, side: DoubleSide, roughness: 0.95 });
}

let surfaces: Surfaces | null = null;

/** Loads the photographed textures once, then shares one material per name between all models. */
export function useSurfaces(): Surfaces {
  const photos = useTexture(FILES);
  if (!surfaces) {
    const looks = { ...masonry(photos), ...greenery(photos), ...FITTINGS };
    const made = Object.entries(looks).map(([name, look]) => [name, new MeshStandardMaterial({ name, ...look })] as const);
    surfaces = new Map([...made, ["leafClump", leafClump()]]);
  }
  return surfaces;
}

/** Puts the real surfaces on a model. Materials with other names keep what the modeller gave them. */
export function dressModel(model: Object3D, looks: Surfaces): void {
  model.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    const look = looks.get((node.material as Material).name);
    if (look) node.material = look;
    const isClear = (node.material as Material).transparent;
    node.castShadow = !isClear;
    node.receiveShadow = !isClear;
  });
}

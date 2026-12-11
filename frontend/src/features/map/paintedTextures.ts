/** Textures drawn in the browser: leaves, floor tiles and the ribs of a metal roof. */
import { CanvasTexture } from "three";

const SIZE = 512;

/** The same "random" numbers every time, so the campus does not change between visits. */
export function seeded(start: number): () => number {
  let seed = start;
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

function paint(draw: (pen: CanvasRenderingContext2D) => void): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  const pen = canvas.getContext("2d");
  if (pen) draw(pen);
  return new CanvasTexture(canvas);
}

/** A clump of leaves. Without a background it is see-through between them. */
export function leafTexture(background: string | null, count: number): CanvasTexture {
  const random = seeded(11);
  return paint((pen) => {
    if (background) {
      pen.fillStyle = background;
      pen.fillRect(0, 0, SIZE, SIZE);
    }
    for (let i = 0; i < count; i += 1) {
      const angle = random() * Math.PI * 2;
      const reach = background ? 0 : Math.sqrt(random()) * SIZE * 0.42;
      const x = background ? random() * SIZE : SIZE / 2 + Math.cos(angle) * reach;
      const y = background ? random() * SIZE : SIZE / 2 + Math.sin(angle) * reach;
      const length = SIZE * (0.026 + random() * 0.026);
      pen.save();
      pen.translate(x, y);
      pen.rotate(random() * Math.PI * 2);
      pen.fillStyle = `hsl(${84 + random() * 30} ${36 + random() * 16}% ${30 + random() * 24}%)`;
      pen.beginPath();
      pen.moveTo(-length, 0);
      pen.quadraticCurveTo(0, -length * 0.62, length, 0);
      pen.quadraticCurveTo(0, length * 0.62, -length, 0);
      pen.fill();
      pen.strokeStyle = "hsl(85 40% 48% / 0.25)";
      pen.lineWidth = 1;
      pen.beginPath();
      pen.moveTo(-length, 0);
      pen.lineTo(length, 0);
      pen.stroke();
      pen.restore();
    }
  });
}

/** Floor tiles. The campus floors are grey with a few dark tiles here and there. */
export function tileTexture(hue: number, saturation: number, lightness: number, perSide: number, darkShare: number): CanvasTexture {
  const random = seeded(5);
  const side = SIZE / perSide;
  return paint((pen) => {
    for (let row = 0; row < perSide; row += 1) {
      for (let column = 0; column < perSide; column += 1) {
        const isDark = random() < darkShare;
        pen.fillStyle = `hsl(${hue} ${saturation}% ${isDark ? 30 : lightness + (random() - 0.5) * 6}%)`;
        pen.fillRect(column * side, row * side, side, side);
        pen.strokeStyle = "rgb(0 0 0 / 0.22)";
        pen.strokeRect(column * side, row * side, side, side);
      }
    }
  });
}

/** Normal map of a ribbed metal sheet: ribs run along v. */
export function ribNormals(ribs: number): CanvasTexture {
  const pitch = SIZE / ribs;
  return paint((pen) => {
    pen.fillStyle = "rgb(128 128 255)";
    pen.fillRect(0, 0, SIZE, SIZE);
    for (let i = 0; i < ribs; i += 1) {
      pen.fillStyle = "rgb(40 128 190)";
      pen.fillRect(i * pitch, 0, pitch * 0.14, SIZE);
      pen.fillStyle = "rgb(216 128 190)";
      pen.fillRect(i * pitch + pitch * 0.2, 0, pitch * 0.14, SIZE);
    }
  });
}

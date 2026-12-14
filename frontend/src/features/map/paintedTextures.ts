/** Textures drawn in the browser: leaves, floor tiles, marble and planks, window louvres, a glass mural and the ribs of a metal roof. */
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

/** Window louvres seen from outside: pale slats across v, with the dark window showing between them. */
export function louvreTexture(slats: number): CanvasTexture {
  const pitch = SIZE / slats;
  return paint((pen) => {
    pen.fillStyle = "#4b5a61";
    pen.fillRect(0, 0, SIZE, SIZE);
    for (let i = 0; i < slats; i += 1) {
      pen.fillStyle = "#e6e5df";
      pen.fillRect(0, i * pitch, SIZE, pitch * 0.6);
      pen.fillStyle = "#b8b7b0"; // the slat's shaded edge
      pen.fillRect(0, i * pitch + pitch * 0.6, SIZE, pitch * 0.12);
    }
  });
}

/** Grey wood-look floor planks (Novus 4th floor, pics 53, 58, 61): `columns` across, two long planks to a column. */
export function plankTexture(columns: number): CanvasTexture {
  const random = seeded(7);
  const width = SIZE / columns;
  return paint((pen) => {
    for (let column = 0; column < columns; column += 1) {
      const shift = ((column * 3) % 4) * (SIZE / 8); // joints never line up with the next column's
      for (let plank = -1; plank < 2; plank += 1) {
        const [x, y] = [column * width, shift + (plank * SIZE) / 2];
        pen.fillStyle = `hsl(36 7% ${62 + (random() - 0.5) * 10}%)`;
        pen.fillRect(x, y, width, SIZE / 2);
        pen.strokeStyle = "rgb(60 55 50 / 0.18)"; // the grain
        for (let line = 0; line < 4; line += 1) {
          const along = x + width * (0.15 + random() * 0.7);
          pen.beginPath();
          pen.moveTo(along, y);
          pen.lineTo(along + (random() - 0.5) * 6, y + SIZE / 2);
          pen.stroke();
        }
        pen.strokeStyle = "rgb(0 0 0 / 0.35)";
        pen.strokeRect(x, y, width, SIZE / 2);
      }
    }
  });
}

/** Cream octagon floor tiles with small dark squares where four of them meet (Novus 4th floor, pics 60, 62). */
export function octagonTexture(perSide: number): CanvasTexture {
  const random = seeded(3);
  const side = SIZE / perSide;
  const dot = side * 0.17;
  return paint((pen) => {
    for (let row = 0; row < perSide; row += 1) {
      for (let column = 0; column < perSide; column += 1) {
        pen.fillStyle = `hsl(42 38% ${86 + (random() - 0.5) * 4}%)`;
        pen.fillRect(column * side, row * side, side, side);
      }
    }
    pen.fillStyle = "#2a2a2c";
    pen.strokeStyle = "rgb(0 0 0 / 0.25)";
    for (let row = 0; row <= perSide; row += 1) {
      for (let column = 0; column <= perSide; column += 1) {
        const [x, y] = [column * side, row * side];
        pen.beginPath();
        pen.moveTo(x - dot, y);
        pen.lineTo(x, y - dot);
        pen.lineTo(x + dot, y);
        pen.lineTo(x, y + dot);
        pen.closePath();
        pen.fill();
        if (column < perSide) pen.strokeRect(x + dot, y, side - 2 * dot, 0);
        if (row < perSide) pen.strokeRect(x, y + dot, 0, side - 2 * dot);
      }
    }
  });
}

/** Beige marble floor tiles with grey veins (Novus 6th floor, pics 90-92). */
export function marbleTexture(perSide: number): CanvasTexture {
  const random = seeded(17);
  const side = SIZE / perSide;
  const within = (value: number, start: number) => Math.min(start + side, Math.max(start, value));
  return paint((pen) => {
    for (let row = 0; row < perSide; row += 1) {
      for (let column = 0; column < perSide; column += 1) {
        const [x, y] = [column * side, row * side];
        pen.fillStyle = `hsl(38 28% ${85 + (random() - 0.5) * 4}%)`;
        pen.fillRect(x, y, side, side);
        pen.strokeStyle = "rgb(120 115 105 / 0.35)";
        for (let vein = 0; vein < 3; vein += 1) {
          let [veinX, veinY] = [x + random() * side, y + random() * side];
          pen.beginPath();
          pen.moveTo(veinX, veinY);
          for (let bend = 0; bend < 4; bend += 1) {
            veinX = within(veinX + (random() - 0.3) * side * 0.4, x);
            veinY = within(veinY + (random() - 0.5) * side * 0.4, y);
            pen.lineTo(veinX, veinY);
          }
          pen.stroke();
        }
        pen.strokeStyle = "rgb(0 0 0 / 0.18)";
        pen.strokeRect(x, y, side, side);
      }
    }
  });
}

/** The blue abstract print on the glass beside the Novus 4th-floor lounge (pics 58, 61): sweeping curves. */
export function muralTexture(): CanvasTexture {
  const random = seeded(13);
  const colours = ["#1f3f7a", "#3f7cc0", "#8ec3e8", "#6b5aa6", "#2f9fb0", "#d9ecf7"];
  return paint((pen) => {
    pen.fillStyle = "#5d93cf";
    pen.fillRect(0, 0, SIZE, SIZE);
    pen.lineCap = "round";
    for (let i = 0; i < 26; i += 1) {
      pen.strokeStyle = colours[i % colours.length] ?? "#1f3f7a";
      pen.lineWidth = 4 + random() * 22;
      pen.beginPath();
      pen.arc(random() * SIZE, random() * SIZE, SIZE * (0.08 + random() * 0.4), random() * Math.PI * 2, random() * Math.PI * 2);
      pen.stroke();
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

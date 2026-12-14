import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import { Vector3 } from "three";

import { StatusIcon } from "../../components/StatusBadge";
import { STATUS_META } from "../../lib/status";
import type { LabelBox, RoomLabel, SceneLabel } from "./labelPlacement";
import { byImportance, uncrowded, zoomTier } from "./labelPlacement";

/** Shared between the canvas (which moves labels) and the DOM layer (which owns them). */
export type LabelElements = Map<string, HTMLElement>;

const EDGE = 1.15; // a little past the screen edge before a label hides

/** Inside the Canvas: after each rendered frame, move every label over its 3D anchor. Names that would cover others wait for a closer look. */
export function LabelProjector({ labels, elements }: { labels: readonly SceneLabel[]; elements: LabelElements }) {
  const invalidate = useThree((s) => s.invalidate);
  const point = useMemo(() => new Vector3(), []);
  const centre = useMemo(() => new Vector3(), []);
  const ordered = useMemo(() => byImportance(labels), [labels]);

  useEffect(() => {
    invalidate();
  }, [labels, invalidate]);

  useFrame(({ camera, size }) => {
    // Measure all, then move all: turn by turn, each measurement would make the browser restyle the page.
    const inView = ordered.flatMap((label): LabelBox[] => {
      const element = elements.get(label.id);
      // A building's name from afar, its floors nearer, its places up close.
      if (label.zoom && zoomTier(camera.position.distanceTo(centre.set(...label.zoom.centre))) !== label.zoom.tier) return [];
      point.set(...label.position).project(camera);
      if (!element || point.z >= 1 || Math.abs(point.x) >= EDGE || Math.abs(point.y) >= EDGE) return [];
      const [x, y] = [((point.x + 1) / 2) * size.width, ((1 - point.y) / 2) * size.height];
      const isFixed = label.kind === "room" || label.kind === "building";
      return [{ id: label.id, x, y, width: element.offsetWidth, height: element.offsetHeight, isFixed }];
    });
    const shown = new Map(uncrowded(inView, size.width).map((box) => [box.id, box]));
    for (const { id } of ordered) {
      const element = elements.get(id);
      if (!element) continue;
      const box = shown.get(id);
      element.style.visibility = box ? "visible" : "hidden";
      if (box) element.style.transform = `translate(${box.x.toFixed(1)}px, ${box.y.toFixed(1)}px) translate(-50%, -100%)`;
    }
  });
  return null;
}

type LayerProps = {
  labels: readonly SceneLabel[];
  elements: LabelElements;
  onBuilding: (buildingId: number) => void;
  onRoom: (label: RoomLabel) => void;
  onPhoto: (stop: number) => void;
};

const FOCUS_RING = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

/** Outside the Canvas: real buttons, so labels are clickable, focusable and read aloud. */
export function LabelLayer({ labels, elements, onBuilding, onRoom, onPhoto }: LayerProps) {
  const bind = (id: string) => (element: HTMLElement | null) => {
    if (element) elements.set(id, element);
    else elements.delete(id);
  };

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" role="group" aria-label="Map labels">
      {labels.map((label) => {
        if (label.kind === "building") {
          return (
            <button
              key={label.id}
              ref={bind(label.id)}
              type="button"
              style={{ visibility: "hidden" }}
              onClick={() => onBuilding(label.buildingId)}
              className={`group pointer-events-auto absolute top-0 left-0 flex flex-col items-center ${FOCUS_RING}`}
            >
              <span className="flex items-center gap-1.5 rounded-full bg-white/95 px-2.5 py-1 text-xs font-bold whitespace-nowrap text-ink shadow-md group-hover:bg-brand group-hover:text-paper">
                {label.isPlaceholder ? `${label.code} placeholder` : label.name}
                {label.counts && <span className="text-free group-hover:text-paper">{label.counts.free} free</span>}
                {label.counts && label.counts.probably > 0 && <span className="text-probably-ink group-hover:text-paper">+{label.counts.probably} probably</span>}
              </span>
              <svg viewBox="0 0 24 30" className="h-8 w-6 text-brand drop-shadow" aria-hidden="true">
                <path d="M12 0a11 11 0 0 1 11 11c0 8-11 19-11 19S1 19 1 11A11 11 0 0 1 12 0z" fill="currentColor" />
                <path d="M7 16V7h10v9h-3.5v-3h-3v3z" fill="#fff" />
              </svg>
            </button>
          );
        }
        if (label.kind === "photo") {
          return (
            <button
              key={label.id}
              ref={bind(label.id)}
              type="button"
              title="See the photos"
              style={{ visibility: "hidden" }}
              onClick={() => onPhoto(label.stop)}
              className={`pointer-events-auto absolute top-0 left-0 min-h-6 rounded-full bg-white/95 px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap text-ink shadow hover:bg-brand hover:text-paper ${FOCUS_RING}`}
            >
              {label.name}
            </button>
          );
        }
        if (label.kind === "landmark" || label.kind === "floor") {
          return (
            <span
              key={label.id}
              ref={bind(label.id)}
              style={{ visibility: "hidden" }}
              className="map-name absolute top-0 left-0 text-xs whitespace-nowrap"
            >
              {label.name}
            </span>
          );
        }
        const meta = STATUS_META[label.state];
        return (
          <button
            key={label.id}
            ref={bind(label.id)}
            type="button"
            aria-pressed={label.isSelected}
            aria-label={`Room ${label.code}, ${meta.label}`}
            style={{ visibility: "hidden", background: meta.color, color: meta.ink }}
            onClick={() => onRoom(label)}
            className={`pointer-events-auto absolute top-0 left-0 flex min-h-6 items-center gap-1 rounded-[3px] px-1.5 py-0.5 font-mono text-[11px] font-semibold whitespace-nowrap shadow ${FOCUS_RING} ${label.isSelected ? "z-10 outline-2 outline-ink" : ""}`}
          >
            <StatusIcon name={meta.icon} className="size-2.5" />
            {label.code}
          </button>
        );
      })}
    </div>
  );
}

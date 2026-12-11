import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import { Vector3 } from "three";

import { StatusIcon } from "../../components/StatusBadge";
import { STATUS_META } from "../../lib/status";
import type { RoomLabel, SceneLabel } from "./labelPlacement";

/** Shared between the canvas (which moves labels) and the DOM layer (which owns them). */
export type LabelElements = Map<string, HTMLElement>;

const EDGE = 1.15; // a little past the screen edge before a label hides

/** Inside the Canvas: after each rendered frame, move every label over its 3D anchor. */
export function LabelProjector({ labels, elements }: { labels: readonly SceneLabel[]; elements: LabelElements }) {
  const invalidate = useThree((s) => s.invalidate);
  const point = useMemo(() => new Vector3(), []);

  useEffect(() => {
    invalidate();
  }, [labels, invalidate]);

  useFrame(({ camera, size }) => {
    for (const label of labels) {
      const element = elements.get(label.id);
      if (!element) continue;
      point.set(...label.position).project(camera);
      const isVisible = point.z < 1 && Math.abs(point.x) < EDGE && Math.abs(point.y) < EDGE;
      element.style.visibility = isVisible ? "visible" : "hidden";
      const x = ((point.x + 1) / 2) * size.width;
      const y = ((1 - point.y) / 2) * size.height;
      element.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
    }
  });
  return null;
}

type LayerProps = {
  labels: readonly SceneLabel[];
  elements: LabelElements;
  onBuilding: (buildingId: number) => void;
  onRoom: (label: RoomLabel) => void;
};

const FOCUS_RING = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

/** Outside the Canvas: real buttons, so labels are clickable, focusable and read aloud. */
export function LabelLayer({ labels, elements, onBuilding, onRoom }: LayerProps) {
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
              className={`pointer-events-auto absolute top-0 left-0 flex items-center gap-2 rounded-[4px] bg-ink px-2 py-1 text-xs font-semibold whitespace-nowrap text-paper shadow-lg hover:bg-[#2b2e35] ${FOCUS_RING}`}
            >
              <span className="font-mono">{label.code}</span>
              {label.isPlaceholder && <span className="font-normal text-paper-3">placeholder</span>}
              {label.counts && <span className="text-[#7fd3a3]">{label.counts.free} free</span>}
              {label.counts && label.counts.probably > 0 && <span className="text-[#f0c460]">+{label.counts.probably} probably</span>}
            </button>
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

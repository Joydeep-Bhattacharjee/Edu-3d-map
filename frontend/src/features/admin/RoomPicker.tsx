import { useId, useMemo, useState } from "react";

import { useCampuses } from "../../api/hooks";
import { normalizeRoomQuery, roomLabelMap } from "../../lib/rooms";

type Props = {
  label: string;
  onChange: (roomId: number | null) => void;
};

/** Type "AB1-301" (or pick from the list) and get a room id; unknown text gives null. */
export function RoomPicker({ label, onChange }: Props) {
  const listId = useId();
  const campuses = useCampuses();
  const labels = useMemo(() => roomLabelMap(campuses.data), [campuses.data]);
  const byKey = useMemo(
    () => new Map([...labels].map(([id, text]) => [normalizeRoomQuery(text), id])),
    [labels],
  );
  const [text, setText] = useState("");
  const match = byKey.get(normalizeRoomQuery(text)) ?? null;

  const handleChange = (value: string) => {
    setText(value);
    onChange(byKey.get(normalizeRoomQuery(value)) ?? null);
  };

  return (
    <label className="space-y-1 text-sm">
      <span className="block font-semibold">{label}</span>
      <input
        className="field font-mono"
        list={listId}
        placeholder="AB1-301"
        value={text}
        onChange={(e) => handleChange(e.target.value)}
        aria-invalid={text !== "" && match === null}
      />
      <datalist id={listId}>
        {[...labels.values()].sort().map((l) => (
          <option key={l} value={l} />
        ))}
      </datalist>
      {text !== "" && match === null && <span className="block text-xs text-occupied">No room with that code</span>}
    </label>
  );
}

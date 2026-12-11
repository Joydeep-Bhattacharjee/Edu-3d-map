import { useEffect, useRef, useState } from "react";

type Props = {
  label: string;
  /** What happens, asked before it does. */
  question: string;
  confirmLabel: string;
  isBusy?: boolean;
  className?: string;
  onConfirm: () => void;
};

/**
 * For actions that are hard to take back: the first press asks, the second one acts.
 * The action often removes this button. The focus then goes to the nearest parent with tabIndex={-1}.
 */
export function ConfirmButton({ label, question, confirmLabel, isBusy = false, className = "btn btn-line h-9", onConfirm }: Props) {
  const [isAsking, setAsking] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const wasAsking = useRef(false);
  const parent = useRef<HTMLElement | null>(null);

  useEffect(() => {
    // The button that had the focus is gone in both directions.
    if (isAsking) cancel.current?.focus();
    else if (wasAsking.current) (parent.current ?? trigger.current)?.focus();
    parent.current = null;
    wasAsking.current = isAsking;
  }, [isAsking]);

  if (!isAsking) {
    return (
      <button ref={trigger} type="button" className={className} disabled={isBusy} onClick={() => setAsking(true)}>
        {label}
      </button>
    );
  }
  return (
    <div role="group" aria-label={question} className="max-w-sm space-y-2 rounded-[4px] border border-probably bg-probably/10 p-3 text-left text-sm">
      <p>{question}</p>
      <div className="flex gap-2">
        <button
          type="button"
          className="btn btn-ink h-9"
          disabled={isBusy}
          onClick={(e) => {
            parent.current = e.currentTarget.closest<HTMLElement>('[tabindex="-1"]');
            setAsking(false);
            onConfirm();
          }}
        >
          {confirmLabel}
        </button>
        <button ref={cancel} type="button" className="btn btn-line h-9" onClick={() => setAsking(false)}>
          Cancel
        </button>
      </div>
    </div>
  );
}

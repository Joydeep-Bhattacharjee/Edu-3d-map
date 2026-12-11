import type { DisplayState, StatusIconName } from "../lib/status";
import { STATUS_META } from "../lib/status";

type IconProps = {
  name: StatusIconName;
  className?: string;
};

/** Shape carries the status too, so colour is never the only signal (PRD 9, accessibility). */
export function StatusIcon({ name, className = "size-3.5" }: IconProps) {
  const common = { className, viewBox: "0 0 16 16", "aria-hidden": true, fill: "none" } as const;
  switch (name) {
    case "check":
      return (
        <svg {...common}>
          <path d="M3 8.5 6.5 12 13 4.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "question":
      return (
        <svg {...common}>
          <path d="M5.5 6a2.5 2.5 0 1 1 3.6 2.2c-.7.4-1.1.9-1.1 1.8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          <circle cx="8" cy="13" r="1.2" fill="currentColor" />
        </svg>
      );
    case "filled":
      return (
        <svg {...common}>
          <circle cx="8" cy="8" r="5" fill="currentColor" />
        </svg>
      );
    case "dash":
      return (
        <svg {...common}>
          <path d="M3.5 8h9" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      );
    case "dots":
      return (
        <svg {...common}>
          <path d="M3.5 8h.01M8 8h.01M12.5 8h.01" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
        </svg>
      );
    case "lock":
      return (
        <svg {...common}>
          <rect x="3" y="7" width="10" height="7" rx="1.5" fill="currentColor" />
          <path d="M5.5 7V5.5a2.5 2.5 0 0 1 5 0V7" stroke="currentColor" strokeWidth="1.8" />
        </svg>
      );
  }
}

type BadgeProps = {
  state: DisplayState;
  size?: "sm" | "lg";
  suffix?: string;
};

export function StatusBadge({ state, size = "sm", suffix }: BadgeProps) {
  const meta = STATUS_META[state];
  const sizing = size === "lg" ? "gap-2 px-3 py-1.5 text-base" : "gap-1.5 px-2 py-0.5 text-xs";
  return (
    <span
      className={`inline-flex items-center rounded-[4px] font-semibold whitespace-nowrap ${sizing}`}
      style={{ background: meta.color, color: meta.ink }}
    >
      <StatusIcon name={meta.icon} className={size === "lg" ? "size-4" : "size-3"} />
      {meta.label}
      {suffix && <span className="font-mono font-medium opacity-90">{suffix}</span>}
    </span>
  );
}

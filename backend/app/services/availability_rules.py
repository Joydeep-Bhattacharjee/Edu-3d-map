"""Pure room-availability rules (PRD F2 and section 4). No database access here.

Times are minutes since local midnight (Asia/Dhaka by default). Intervals are
half-open [start, end), so a class ending at 10:00 does not block 10:00.

Precedence, highest first: closure, then makeup class or booking, then
cancellation, then the weekly routine. Overrides apply to one date only, and a
cancellation frees the room only for that date and that class.

"Free" means no scheduled class. It never promises the room is empty.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import date, time
from enum import StrEnum

from app.domain import OverrideKind, RoomState

MINUTES_PER_DAY = 24 * 60


def to_minutes(value: time) -> int:
    return value.hour * 60 + value.minute


def format_minutes(minutes: int) -> str:
    return f"{minutes // 60:02d}:{minutes % 60:02d}"


class BlockKind(StrEnum):
    CLASS = "class"
    MAKEUP = "makeup"
    BOOKING = "booking"
    CLOSURE = "closure"


OCCUPYING_KINDS = frozenset({BlockKind.CLASS, BlockKind.MAKEUP, BlockKind.BOOKING})
CLOSING_KINDS = frozenset({BlockKind.CLOSURE})
_PRECEDENCE = {BlockKind.CLOSURE: 0, BlockKind.MAKEUP: 1, BlockKind.BOOKING: 1, BlockKind.CLASS: 2}


@dataclass(frozen=True)
class CalendarRules:
    """Per-semester calendar: date range, weekend days, opening hours, holidays."""

    starts_on: date
    ends_on: date
    weekend_days: frozenset[int]
    opens_at: int
    closes_at: int
    holidays: Mapping[date, str] = field(default_factory=dict)

    def covers(self, day: date) -> bool:
        return self.starts_on <= day <= self.ends_on

    def closed_reason(self, day: date) -> str | None:
        if day in self.holidays:
            return f"Holiday: {self.holidays[day]}"
        if day.weekday() in self.weekend_days:
            return "Weekend"
        return None


@dataclass(frozen=True)
class WeeklySession:
    id: int
    weekday: int
    start: int
    end: int
    course_code: str
    teacher: str | None = None
    disputed: bool = False


@dataclass(frozen=True)
class DateOverride:
    id: int
    on_date: date
    kind: OverrideKind
    start: int | None = None
    end: int | None = None
    session_id: int | None = None
    course_code: str | None = None
    note: str | None = None


@dataclass(frozen=True)
class Block:
    start: int
    end: int
    kind: BlockKind
    course_code: str | None = None
    teacher: str | None = None
    session_id: int | None = None
    override_id: int | None = None
    disputed: bool = False
    cancelled: bool = False
    note: str | None = None

    def covers(self, minute: int) -> bool:
        return not self.cancelled and self.start <= minute < self.end


@dataclass(frozen=True)
class RoomStatus:
    state: RoomState
    until: int | None = None
    current: Block | None = None
    next: Block | None = None
    disputed: bool = False
    reason: str | None = None


def resolve_day(
    day: date, sessions: Iterable[WeeklySession], overrides: Iterable[DateOverride]
) -> list[Block]:
    """All blocks for one room on one date. Cancelled classes stay, flagged, for the timeline."""
    todays = [o for o in overrides if o.on_date == day]
    cancelled_ids = {
        o.session_id
        for o in todays
        if o.kind == OverrideKind.CANCELLATION and o.session_id is not None
    }
    blocks = [
        Block(
            start=s.start,
            end=s.end,
            kind=BlockKind.CLASS,
            course_code=s.course_code,
            teacher=s.teacher,
            session_id=s.id,
            disputed=s.disputed,
            cancelled=s.id in cancelled_ids,
        )
        for s in sessions
        if s.weekday == day.weekday()
    ]
    for o in todays:
        if o.kind == OverrideKind.CANCELLATION:
            continue
        blocks.append(
            Block(
                start=0 if o.start is None else o.start,
                end=MINUTES_PER_DAY if o.end is None else o.end,
                kind=BlockKind(o.kind.value),
                course_code=o.course_code,
                session_id=o.session_id,
                override_id=o.id,
                note=o.note,
            )
        )
    return sorted(blocks, key=lambda b: (b.start, _PRECEDENCE[b.kind], b.end))


def evaluate(
    *,
    day: date,
    minute: int,
    rules: CalendarRules | None,
    has_data: bool,
    confident: bool,
    blocks: Sequence[Block],
) -> RoomStatus:
    """State of one room at one moment.

    has_data: the room's building has any published class this semester.
    confident: the building's coverage is at or above the threshold. A room two routines
    disagree about that day is still only "probably free": the losing claim may be the true one.
    """
    if rules is None or not rules.covers(day):
        return RoomStatus(RoomState.UNKNOWN, reason="No active semester for this date")

    calendar_reason = rules.closed_reason(day)
    if calendar_reason:
        return RoomStatus(RoomState.CLOSED, reason=calendar_reason)

    active = [b for b in blocks if not b.cancelled]
    disputed = any(b.disputed for b in blocks)  # cancelled ones too: the other claim still stands

    if minute < rules.opens_at:
        return RoomStatus(
            RoomState.CLOSED, until=rules.opens_at, reason="Before opening hours", disputed=disputed
        )
    if minute >= rules.closes_at:
        return RoomStatus(RoomState.CLOSED, reason="After closing hours", disputed=disputed)

    closure = _top_covering(active, minute, CLOSING_KINDS)
    if closure:
        end = _chain_end(active, closure.end, CLOSING_KINDS)
        return RoomStatus(
            RoomState.CLOSED,
            until=end if end < rules.closes_at else None,
            current=closure,
            reason=closure.note or "Closed",
            disputed=disputed,
        )

    current = _top_covering(active, minute, OCCUPYING_KINDS)
    upcoming = _next_after(active, minute, OCCUPYING_KINDS, exclude=current)
    if current:
        closing = _next_after(active, minute, CLOSING_KINDS)
        until = min(
            _chain_end(active, current.end, OCCUPYING_KINDS),
            closing.start if closing else rules.closes_at,
            rules.closes_at,
        )
        return RoomStatus(
            RoomState.OCCUPIED, until=until, current=current, next=upcoming, disputed=disputed
        )

    if not has_data:
        return RoomStatus(
            RoomState.UNKNOWN,
            next=upcoming,
            reason="No published routine for this building yet",
            disputed=disputed,
        )

    boundary = _next_after(active, minute, OCCUPYING_KINDS | CLOSING_KINDS)
    until = min(boundary.start, rules.closes_at) if boundary else rules.closes_at
    if confident and not disputed:
        return RoomStatus(RoomState.FREE, until=until, next=upcoming)
    return RoomStatus(
        RoomState.PROBABLY_FREE,
        until=until,
        next=upcoming,
        disputed=disputed,
        reason=(
            "Two routines disagree about this room today"
            if disputed
            else "Routine coverage is below the threshold: a class may be missing"
        ),
    )


def _top_covering(blocks: Sequence[Block], minute: int, kinds: frozenset[BlockKind]) -> Block | None:
    covering = [b for b in blocks if b.kind in kinds and b.covers(minute)]
    return min(covering, key=lambda b: (_PRECEDENCE[b.kind], b.start), default=None)


def _next_after(
    blocks: Sequence[Block],
    minute: int,
    kinds: frozenset[BlockKind],
    exclude: Block | None = None,
) -> Block | None:
    later = [b for b in blocks if b.kind in kinds and b.start > minute and b is not exclude]
    return min(later, key=lambda b: (b.start, _PRECEDENCE[b.kind]), default=None)


def _chain_end(blocks: Sequence[Block], end: int, kinds: frozenset[BlockKind]) -> int:
    """Extend an end time across back-to-back or overlapping blocks of the given kinds."""
    extended = True
    while extended:
        extended = False
        for b in blocks:
            if b.kind in kinds and b.start <= end < b.end:
                end = b.end
                extended = True
    return end

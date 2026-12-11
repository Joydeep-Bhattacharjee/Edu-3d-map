"""PRD F2 done-when: boundaries, back-to-back classes, weekends, holidays and overrides."""

from __future__ import annotations

from datetime import date

import pytest

from app.domain import OverrideKind, RoomState
from app.services.availability_rules import (
    BlockKind,
    CalendarRules,
    DateOverride,
    WeeklySession,
    evaluate,
    format_minutes,
    resolve_day,
)

MONDAY = date(2026, 12, 7)
NEXT_MONDAY = date(2026, 12, 14)
FRIDAY = date(2026, 12, 11)
VICTORY_DAY = date(2026, 12, 16)

RULES = CalendarRules(
    starts_on=date(2026, 9, 1),
    ends_on=date(2026, 12, 31),
    weekend_days=frozenset({4, 5}),
    opens_at=8 * 60,
    closes_at=18 * 60,
    holidays={VICTORY_DAY: "Victory Day"},
)


def m(hhmm: str) -> int:
    hours, minutes = hhmm.split(":")
    return int(hours) * 60 + int(minutes)


def cls(session_id: int, start: str, end: str, weekday: int = 0, disputed: bool = False) -> WeeklySession:
    return WeeklySession(session_id, weekday, m(start), m(end), f"CSE{100 + session_id}", disputed=disputed)


def override(kind: OverrideKind, day: date = MONDAY, start: str | None = None, end: str | None = None,
             session_id: int | None = None, override_id: int = 1) -> DateOverride:
    return DateOverride(override_id, day, kind, m(start) if start else None, m(end) if end else None, session_id)


def status(at: str, sessions=(), overrides=(), day: date = MONDAY, has_data: bool = True,
           confident: bool = True, rules: CalendarRules | None = RULES):
    blocks = resolve_day(day, sessions, overrides)
    return evaluate(day=day, minute=m(at), rules=rules, has_data=has_data, confident=confident, blocks=blocks)


class TestIntervalBoundaries:
    def test_class_ending_at_ten_does_not_block_ten(self) -> None:
        assert status("10:00", [cls(1, "08:30", "10:00")]).state == RoomState.FREE

    def test_start_minute_is_occupied(self) -> None:
        result = status("08:30", [cls(1, "08:30", "10:00")])
        assert result.state == RoomState.OCCUPIED
        assert format_minutes(result.until or 0) == "10:00"

    def test_last_minute_of_class_is_occupied(self) -> None:
        assert status("09:59", [cls(1, "08:30", "10:00")]).state == RoomState.OCCUPIED

    def test_minute_before_start_is_free_until_start(self) -> None:
        result = status("08:29", [cls(1, "08:30", "10:00")])
        assert result.state == RoomState.FREE
        assert result.until == m("08:30")


def test_occupied_stops_where_a_closure_starts() -> None:
    result = status("10:30", [cls(1, "10:00", "12:00")], [override(OverrideKind.CLOSURE, start="11:00", end="13:00")])
    assert result.state == RoomState.OCCUPIED
    assert result.until == m("11:00")


class TestBackToBack:
    def test_occupied_until_end_of_chain(self) -> None:
        sessions = [cls(1, "08:30", "10:00"), cls(2, "10:00", "11:30"), cls(3, "11:30", "13:00")]
        result = status("09:00", sessions)
        assert result.state == RoomState.OCCUPIED
        assert result.until == m("13:00")
        assert result.next is not None and result.next.session_id == 2

    def test_gap_breaks_the_chain(self) -> None:
        result = status("09:00", [cls(1, "08:30", "10:00"), cls(2, "10:15", "11:00")])
        assert result.until == m("10:00")

    def test_free_inside_gap_until_next_class(self) -> None:
        result = status("10:05", [cls(1, "08:30", "10:00"), cls(2, "10:15", "11:00")])
        assert result.state == RoomState.FREE
        assert result.until == m("10:15")

    def test_free_until_closing_when_no_more_classes(self) -> None:
        result = status("16:00", [cls(1, "08:30", "10:00")])
        assert result.until == m("18:00")
        assert result.next is None


class TestCalendar:
    def test_weekend_is_closed(self) -> None:
        result = status("10:00", [cls(1, "08:30", "11:00", weekday=4)], day=FRIDAY)
        assert result.state == RoomState.CLOSED
        assert result.reason == "Weekend"

    def test_holiday_is_closed(self) -> None:
        result = status("10:00", [cls(1, "08:30", "11:00", weekday=2)], day=VICTORY_DAY)
        assert result.state == RoomState.CLOSED
        assert result.reason == "Holiday: Victory Day"

    def test_before_opening_is_closed_until_opening(self) -> None:
        result = status("07:59")
        assert result.state == RoomState.CLOSED
        assert result.until == m("08:00")

    @pytest.mark.parametrize("at", ["18:00", "21:30"])
    def test_after_closing_is_closed(self, at: str) -> None:
        assert status(at).state == RoomState.CLOSED

    def test_last_open_minute_is_free(self) -> None:
        assert status("17:59").state == RoomState.FREE

    def test_outside_semester_is_unknown(self) -> None:
        assert status("10:00", day=date(2027, 1, 4)).state == RoomState.UNKNOWN

    def test_no_semester_is_unknown(self) -> None:
        assert status("10:00", rules=None).state == RoomState.UNKNOWN


class TestConfidence:
    def test_no_published_data_is_unknown(self) -> None:
        assert status("10:00", has_data=False).state == RoomState.UNKNOWN

    def test_low_coverage_is_probably_free(self) -> None:
        result = status("10:00", confident=False)
        assert result.state == RoomState.PROBABLY_FREE
        assert result.until == m("18:00")

    def test_low_coverage_still_shows_known_classes_as_occupied(self) -> None:
        assert status("09:00", [cls(1, "08:30", "10:00")], confident=False).state == RoomState.OCCUPIED


class TestOverrides:
    def test_cancellation_frees_that_date(self) -> None:
        sessions = [cls(1, "08:30", "10:00")]
        cancel = [override(OverrideKind.CANCELLATION, session_id=1)]
        assert status("09:00", sessions, cancel).state == RoomState.FREE

    def test_cancellation_does_not_apply_to_other_dates(self) -> None:
        sessions = [cls(1, "08:30", "10:00")]
        cancel = [override(OverrideKind.CANCELLATION, session_id=1)]
        assert status("09:00", sessions, cancel, day=NEXT_MONDAY).state == RoomState.OCCUPIED

    def test_cancellation_frees_only_that_class(self) -> None:
        sessions = [cls(1, "08:30", "10:00"), cls(2, "10:00", "11:30")]
        cancel = [override(OverrideKind.CANCELLATION, session_id=1)]
        assert status("09:00", sessions, cancel).state == RoomState.FREE
        assert status("09:00", sessions, cancel).until == m("10:00")
        assert status("10:30", sessions, cancel).state == RoomState.OCCUPIED

    def test_cancelled_class_stays_on_timeline_flagged(self) -> None:
        blocks = resolve_day(MONDAY, [cls(1, "08:30", "10:00")], [override(OverrideKind.CANCELLATION, session_id=1)])
        assert len(blocks) == 1 and blocks[0].cancelled

    def test_makeup_beats_cancellation(self) -> None:
        sessions = [cls(1, "08:30", "10:00")]
        overrides = [
            override(OverrideKind.CANCELLATION, session_id=1, override_id=1),
            override(OverrideKind.MAKEUP, start="08:30", end="10:00", override_id=2),
        ]
        result = status("09:00", sessions, overrides)
        assert result.state == RoomState.OCCUPIED
        assert result.current is not None and result.current.kind == BlockKind.MAKEUP

    def test_makeup_occupies_a_free_room(self) -> None:
        result = status("14:00", [], [override(OverrideKind.MAKEUP, start="13:30", end="15:00")])
        assert result.state == RoomState.OCCUPIED

    def test_booking_occupies(self) -> None:
        assert status("14:00", [], [override(OverrideKind.BOOKING, start="13:30", end="15:00")]).state == RoomState.OCCUPIED

    def test_closure_beats_makeup_and_class(self) -> None:
        sessions = [cls(1, "09:00", "10:00")]
        overrides = [
            override(OverrideKind.CLOSURE, start="09:00", end="12:00", override_id=1),
            override(OverrideKind.MAKEUP, start="10:00", end="11:00", override_id=2),
        ]
        result = status("10:30", sessions, overrides)
        assert result.state == RoomState.CLOSED
        assert result.until == m("12:00")

    def test_whole_day_closure(self) -> None:
        result = status("10:00", [cls(1, "08:30", "10:00")], [override(OverrideKind.CLOSURE)])
        assert result.state == RoomState.CLOSED
        assert result.until is None

    def test_free_until_stops_at_closure(self) -> None:
        result = status("11:00", [], [override(OverrideKind.CLOSURE, start="12:00", end="13:00")])
        assert result.state == RoomState.FREE
        assert result.until == m("12:00")

    def test_override_on_other_date_is_ignored(self) -> None:
        result = status("14:00", [], [override(OverrideKind.MAKEUP, day=NEXT_MONDAY, start="13:30", end="15:00")])
        assert result.state == RoomState.FREE


def test_disputed_class_is_flagged() -> None:
    result = status("09:00", [cls(1, "08:30", "10:00", disputed=True)])
    assert result.state == RoomState.OCCUPIED
    assert result.disputed


def test_cancelling_one_claim_does_not_promise_the_room() -> None:
    """The routine that lost the slot may be the true one, and nobody cancelled its class."""
    cancel = [override(OverrideKind.CANCELLATION, session_id=1)]
    result = status("09:00", [cls(1, "08:30", "10:00", disputed=True)], cancel)
    assert (result.state, result.disputed) == (RoomState.PROBABLY_FREE, True)


def test_class_on_other_weekday_is_ignored() -> None:
    assert status("09:00", [cls(1, "08:30", "10:00", weekday=1)]).state == RoomState.FREE

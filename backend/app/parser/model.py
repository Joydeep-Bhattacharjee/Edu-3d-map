"""What the parser hands over: one class row, with the PDF text it came from."""

from __future__ import annotations

from dataclasses import asdict, dataclass
from typing import Any

from app.parser.normalize import Span, minutes_to_hhmm, scrub_personal_data

MAX_RAW_TEXT = 1000


@dataclass(frozen=True)
class ParsedRoutineRow:
    raw_text: str
    weekday: int | None
    start: str | None
    end: str | None
    course_code: str | None
    section: str | None
    room_text: str | None
    teacher: str | None

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass(frozen=True)
class ClassText:
    """The parts of a class that are written in its own cell, without day and time."""

    course_code: str | None = None
    section: str | None = None
    room_text: str | None = None
    teacher: str | None = None


def make_row(raw: str, weekday: int | None, span: Span | None, found: ClassText) -> ParsedRoutineRow:
    return ParsedRoutineRow(
        raw_text=scrub_personal_data(raw)[:MAX_RAW_TEXT],
        weekday=weekday,
        start=minutes_to_hhmm(span[0]) if span else None,
        end=minutes_to_hhmm(span[1]) if span else None,
        course_code=found.course_code,
        section=found.section,
        room_text=found.room_text,
        teacher=found.teacher,
    )

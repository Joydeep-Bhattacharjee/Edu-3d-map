"""Validate one routine row and find its room, for parsed PDFs and manual entry alike."""

from __future__ import annotations

import re
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import time
from typing import Any

from app.domain import RowIssue
from app.parser.normalize import normalize_course_code
from app.services.publishing import parse_hhmm
from app.services.room_resolver import RoomResolver


@dataclass(frozen=True)
class RoomMatch:
    room_id: int | None
    issue: RowIssue | None = None
    candidates: tuple[int, ...] = ()


def match_room(resolver: RoomResolver, text: str | None, requested: object, department: str | None) -> RoomMatch:
    """A room the person chose wins over the text. A room picked by department is flagged
    even then: the text fits other rooms too, and the reviewer should know."""
    matches = resolver.candidates(text)
    fitting = resolver.used_by(matches, department) if len(matches) > 1 else matches
    inferred = fitting[0] if len(matches) > 1 and len(fitting) == 1 else None
    chosen = requested if isinstance(requested, int) and resolver.knows(requested) else None

    room_id = chosen if chosen is not None else (matches[0] if len(matches) == 1 else inferred)
    if room_id is not None:
        return RoomMatch(room_id, RowIssue.ROOM_INFERRED if room_id == inferred else None)
    if matches:
        return RoomMatch(None, RowIssue.AMBIGUOUS_ROOM, tuple(fitting or matches))
    return RoomMatch(None, RowIssue.UNMATCHED_ROOM)


@dataclass(frozen=True)
class RowContext:
    """What the upload says about itself, to check its rows against."""

    department: str | None = None
    section_label: str | None = None
    opens_at: time | None = None
    closes_at: time | None = None


def _is_other_section(row_section: str | None, label: str | None) -> bool:
    """ "A" in the PDF is section "55A" or "CSE-A" too; "B" is not."""
    ours, theirs = (re.sub(r"[^A-Z0-9]", "", (x or "").upper()) for x in (label, row_section))
    return bool(ours and theirs) and not (ours.endswith(theirs) or theirs.endswith(ours))


def _second_look(fields: Mapping[str, Any], start: time, end: time, context: RowContext) -> RowIssue | None:
    if (context.opens_at and start < context.opens_at) or (context.closes_at and end > context.closes_at):
        return RowIssue.OUTSIDE_HOURS
    return RowIssue.OTHER_SECTION if _is_other_section(fields["section"], context.section_label) else None


def _clean_text(value: Any, limit: int) -> str | None:
    if value is None:
        return None
    text = " ".join(str(value).split())[:limit]
    return text or None


def map_row_fields(
    raw: Mapping[str, Any], resolver: RoomResolver, context: RowContext
) -> tuple[dict[str, Any], RowIssue | None]:
    weekday = raw.get("weekday")
    weekday = weekday if isinstance(weekday, int) and 0 <= weekday <= 6 else None
    start, end = parse_hhmm(raw.get("start")), parse_hhmm(raw.get("end"))
    course = normalize_course_code(str(raw.get("course_code") or ""))
    room_text = _clean_text(raw.get("room_text"), 64)
    room = match_room(resolver, room_text, raw.get("room_id"), context.department)

    fields = {
        "weekday": weekday,
        "start": start.strftime("%H:%M") if start else None,
        "end": end.strftime("%H:%M") if end else None,
        "course_code": course,
        "section": _clean_text(raw.get("section"), 32),
        "room_text": room_text,
        "room_id": room.room_id,
        "room_candidates": list(room.candidates),
        "teacher": _clean_text(raw.get("teacher"), 120),
    }
    if weekday is None:
        return fields, RowIssue.INVALID_DAY
    if start is None or end is None or start >= end:
        return fields, RowIssue.INVALID_TIME
    if not course:
        return fields, RowIssue.MISSING_FIELD
    return fields, room.issue or _second_look(fields, start, end, context)

"""Read the classes written in one piece of text, such as the grid cell "CSE101 (A) R-301 MRK".

A cell can hold several classes. Each course code starts a new one; a class left without a
room is flagged by the row check later, so a wrong split is never published unseen.
"""

from __future__ import annotations

import re
from collections.abc import Collection
from itertools import pairwise

from app.parser.model import ClassText
from app.parser.normalize import COURSE_RE, NOT_COURSE_PREFIXES

_ROOM_WORDS = frozenset({"R", "RM", "ROOM"})
_ROOM_THEN_BUILDING_RE = re.compile(r"\b(\d{2,4}[A-Z]?)\s*(?:\(\s*([A-Z]{1,4}\d{0,2})\s*\)|-\s*([A-Z]{1,4}\d{1,2})\b)")
_BUILDING_THEN_ROOM_RE = re.compile(r"\b([A-Z]{1,4}\d{0,2})(\s*-\s*|\s+)(\d{2,4}[A-Z]?)\b")
_ROOM_RE = re.compile(r"\b(?:ROOM|RM|R)\s*[-:#.]?\s*(\d{2,4}[A-Z]?)\b")
_LAB_ROOM_RE = re.compile(r"\bLAB\s*[-:#.]?\s*(\d{1,2})\b")
_BARE_ROOM_RE = re.compile(r"(?<![\d.:])\b(\d{3,4}[A-Z]?)\b(?![.:]\d)")
_SECTION_RE = re.compile(r"\bSEC(?:TION)?\s*[-:.]?\s*([A-Z0-9]{1,4})\b|\(([A-Z]\d?)\)")
_LONE_SECTION_RE = re.compile(r"\s*([A-Z]\d?)(?=\s)")

# Initials are written in capitals ("MRK"). These are capitals too, but not a person.
_INITIALS_RE = re.compile(r"\b[A-Z]{2,5}\b")
_NOT_INITIALS = frozenset({"DR", "MD", "MR", "MS", "MRS", "PROF", "LAB", "SEC", "ROOM", "RM", "II", "III", "IV", "VI", "VII"})

Place = tuple[int, int]


def _blank(text: str, place: Place) -> str:
    """Remove a part but keep every other character where it was."""
    start, end = place
    return text[:start] + " " * (end - start) + text[end:]


def _locate_room(upper: str, building_codes: Collection[str]) -> tuple[str, Place] | None:
    """Room text and its place, from the clearest way of writing it to the least clear.

    The building is kept whenever it is written: "AB2 304" cut down to "304" could match a
    room in another building without anyone noticing.
    """

    def is_building(code: str) -> bool:
        return code in building_codes or any(c.isdigit() for c in code)

    for match in _ROOM_THEN_BUILDING_RE.finditer(upper):  # 301 (AB1)
        code = match.group(2) or match.group(3)
        if is_building(code):
            return f"{code}-{match.group(1)}", match.span()
    for match in _BUILDING_THEN_ROOM_RE.finditer(upper):  # AB1-301, AB1 301
        code, joint, number = match.groups()
        if code not in _ROOM_WORDS and (joint.strip() or is_building(code)):
            return f"{code}-{number}", match.span()
    if match := _ROOM_RE.search(upper):  # R-301, Room 301
        return match.group(1), match.span()
    if match := _LAB_ROOM_RE.search(upper):  # Lab 2
        return f"LAB {match.group(1)}", match.span()
    numbers = list(_BARE_ROOM_RE.finditer(upper))  # 301, when it is the only number left
    return (numbers[0].group(1), numbers[0].span()) if len(numbers) == 1 else None


def find_room(text: str, building_codes: Collection[str] = ()) -> str | None:
    found = _locate_room(text.upper(), building_codes)
    return found[0] if found else None


def _last_initials(text: str, start: int, stop: int) -> re.Match[str] | None:
    names = [m for m in _INITIALS_RE.finditer(text, start, stop) if m.group(0) not in _NOT_INITIALS]
    return names[-1] if names else None


def _read_class(
    text: str, course: re.Match[str], building_codes: Collection[str], has_lone_section: bool
) -> tuple[ClassText, int]:
    """The class whose text starts at its course code, and where its last known part ends."""
    rest = _blank(text.upper(), course.span())
    end = course.end()

    section_match = _SECTION_RE.search(rest)
    if section_match is None and has_lone_section:
        section_match = _LONE_SECTION_RE.match(rest, course.end())
    section = None
    if section_match:
        section = next(g for g in section_match.groups() if g)
        rest = _blank(rest, section_match.span())
        end = max(end, section_match.end())

    room = _locate_room(rest, building_codes)
    if room:
        rest = _blank(rest, room[1])
        end = max(end, room[1][1])

    # Capitals count only if the PDF wrote them, so title words ("Data") are not initials.
    original = "".join(o if r != " " else " " for o, r in zip(text, rest, strict=True))
    teacher = _last_initials(original, end, len(original))
    if teacher is None and section_match and room:
        teacher = _last_initials(original, section_match.end(), max(section_match.end(), room[1][0]))  # (A) MRK R-301
    if teacher:
        end = max(end, teacher.end())
    found = ClassText(
        course_code=course.group(1) + course.group(2),
        section=section,
        room_text=room[0] if room else None,
        teacher=teacher.group(0) if teacher else None,
    )
    return found, end


def _class_starts(upper: str, building_codes: Collection[str]) -> list[int]:
    """Where each class begins: at its course code."""
    codes = [m for m in COURSE_RE.finditer(upper) if m.group(1) not in NOT_COURSE_PREFIXES]
    # "NT-301" looks like a course code, but NT is a building.
    courses = [m for m in codes if m.group(1) not in building_codes] or codes[:1]
    starts: list[re.Match[str]] = []
    for index, match in enumerate(courses):
        stop = courses[index + 1].start() if index + 1 < len(courses) else len(upper)
        previous = starts[-1] if starts else None
        # A building nobody entered yet: "CSE101 (A) UB-301" is one class in room UB-301.
        is_room_of_previous = (
            previous is not None
            and "-" in match.group(0)
            and match.group(1) != previous.group(1)
            and find_room(upper[previous.end() : match.start()], building_codes) is None
            and find_room(upper[match.end() : stop], building_codes) is None
        )
        if not is_room_of_previous:
            starts.append(match)
    return [m.start() for m in starts]


def read_classes(
    text: str, building_codes: Collection[str] = (), *, has_lone_section: bool = False
) -> list[tuple[ClassText, str]]:
    """Every class in the text, each with the part of the text it was read from."""
    upper = text.upper()
    if len(upper) != len(text):  # a few letters grow in upper case, which would shift every position
        text = upper
    starts = _class_starts(upper, building_codes)
    classes = []
    for start, stop in pairwise([*starts, len(text)]):
        own = text[start:stop]
        course = COURSE_RE.match(own.upper())
        assert course is not None
        found, end = _read_class(own, course, building_codes, has_lone_section)
        classes.append((found, own[:end]))
    return classes

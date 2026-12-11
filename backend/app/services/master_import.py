"""Admin CSV imports (PRD F5): the master routine and the expected section list.

Master routine CSV header (case-insensitive, any column order):
    campus,day,start,end,course_code,department,batch,section,room,teacher
batch and teacher are optional. The import is all-or-nothing: any invalid row
rejects the whole file with line-numbered errors.

A file speaks for the departments in it and no others: it replaces their official classes,
or their list of expected sections, and leaves the rest of the university alone. Rooms are
looked up on the row's campus, and a room that fits two buildings is an error, not a guess.
"""

from __future__ import annotations

import csv
import io
from collections import defaultdict
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import time

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.domain import ACTIVE_SESSION_STATUSES, SessionSource, SessionStatus
from app.errors import AppError
from app.models import Campus, ClassSession, Section, Semester, SessionSection, User
from app.parser.normalize import normalize_course_code, parse_day, parse_time
from app.services import audit
from app.services.conflicts import settle_conflicts, supersede_conflicts
from app.services.publishing import (
    CandidateRow,
    hold_publishing,
    is_same_class,
    link_sections,
    overlapping_sessions,
    publish_session,
)
from app.services.room_resolver import RoomResolver
from app.services.uploads import clean_label, find_or_create_section

MASTER_REQUIRED = ("campus", "day", "start", "end", "course_code", "department", "section", "room")
SECTION_REQUIRED = ("department", "label")
MAX_IMPORT_ROWS = 5000
MAX_REPORTED_ERRORS = 100
# Column sizes in models.py. Longer values would fail on Postgres with a 500 instead of a
# line-numbered error.
FIELD_LIMITS = {"course_code": 32, "department": 32, "batch": 32, "section": 32, "label": 32, "teacher": 120}


def _length_errors(line: int, rec: dict[str, str]) -> list[str]:
    return [
        f"line {line}: {field} is longer than {limit} characters"
        for field, limit in FIELD_LIMITS.items()
        if len(rec.get(field, "")) > limit
    ]


@dataclass(frozen=True)
class MasterRow:
    line: int
    room_id: int
    weekday: int
    start_minutes: int
    end_minutes: int
    course_code: str
    teacher: str | None
    department: str
    batch: str
    label: str


def _read_csv(text: str, required: tuple[str, ...]) -> list[tuple[int, dict[str, str]]]:
    reader = csv.DictReader(io.StringIO(text.lstrip("﻿")))
    if reader.fieldnames is None:
        raise AppError(422, "import_invalid", "The CSV file is empty")
    header = [h.strip().lower() for h in reader.fieldnames]
    missing = [col for col in required if col not in header]
    if missing:
        raise AppError(422, "import_invalid", f"Missing columns: {', '.join(missing)}")
    rows: list[tuple[int, dict[str, str]]] = []
    for line, record in enumerate(reader, start=2):
        if len(rows) >= MAX_IMPORT_ROWS:
            raise AppError(422, "import_invalid", f"At most {MAX_IMPORT_ROWS} rows per import")
        cleaned = {k.strip().lower(): (v or "").strip() for k, v in record.items() if k}
        if any(cleaned.values()):
            rows.append((line, cleaned))
    return rows


def _parse_master_row(
    line: int, rec: dict[str, str], resolvers: dict[str, RoomResolver]
) -> tuple[MasterRow | None, list[str]]:
    errors: list[str] = []
    resolver = resolvers.get(rec["campus"].lower())
    weekday = parse_day(rec["day"])
    start, end = parse_time(rec["start"]), parse_time(rec["end"])
    course = normalize_course_code(rec["course_code"])
    matches = resolver.candidates(rec["room"]) if resolver else []
    if resolver is None:
        errors.append(f"line {line}: unknown campus '{rec['campus']}' for this semester's calendar")
    elif not matches:
        errors.append(f"line {line}: unknown room '{rec['room']}'")
    elif len(matches) > 1:
        choices = " or ".join(resolver.label(r) for r in matches)
        errors.append(f"line {line}: room '{rec['room']}' can be {choices}. Add the building code.")
    if weekday is None:
        errors.append(f"line {line}: unknown day '{rec['day']}'")
    if start is None or end is None or start >= end:
        errors.append(f"line {line}: invalid time '{rec['start']}-{rec['end']}'")
    if not course:
        errors.append(f"line {line}: missing course code")
    if not rec["department"] or not rec["section"]:
        errors.append(f"line {line}: department and section are required")
    errors.extend(_length_errors(line, rec))
    if errors:
        return None, errors
    assert weekday is not None and start is not None and end is not None and course
    return (
        MasterRow(
            line=line,
            room_id=matches[0],
            weekday=weekday,
            start_minutes=start,
            end_minutes=end,
            course_code=course,
            teacher=rec.get("teacher") or None,
            department=clean_label(rec["department"]),
            batch=clean_label(rec.get("batch", "")),
            label=clean_label(rec["section"]),
        ),
        [],
    )


def _internal_conflicts(rows: list[MasterRow]) -> list[str]:
    by_slot: dict[tuple[int, int], list[MasterRow]] = defaultdict(list)
    for row in rows:
        by_slot[(row.room_id, row.weekday)].append(row)
    errors: list[str] = []
    for group in by_slot.values():
        group.sort(key=lambda r: r.start_minutes)
        for a, b in zip(group, group[1:]):
            same = (a.start_minutes, a.end_minutes, a.course_code) == (
                b.start_minutes,
                b.end_minutes,
                b.course_code,
            )
            if not same and b.start_minutes < a.end_minutes:
                errors.append(f"lines {a.line} and {b.line}: same room and overlapping time")
    return errors


class _Sections:
    """Finds or creates each section once, and marks it expected: an official list names it."""

    def __init__(self, db: Session, semester_id: int) -> None:
        self._db = db
        self._semester_id = semester_id
        self._known: dict[tuple[str, str, str], Section] = {}

    def get(self, department: str, batch: str, label: str) -> Section:
        key = (department, batch, label)
        if key not in self._known:
            section = find_or_create_section(self._db, self._semester_id, *key)
            section.is_expected = True
            self._known[key] = section
        return self._known[key]

    @property
    def ids(self) -> set[int]:
        return {s.id for s in self._known.values()}


def _to_time(minutes: int) -> time:
    return time(minutes // 60, minutes % 60)


def _read_master_rows(db: Session, semester: Semester, text: str) -> list[MasterRow]:
    records = _read_csv(text, MASTER_REQUIRED)
    campuses = db.scalars(select(Campus).where(Campus.calendar == semester.calendar)).all()
    resolvers = {c.slug.lower(): RoomResolver(db, [c.id]) for c in campuses}
    rows: list[MasterRow] = []
    errors: list[str] = []
    for line, rec in records:
        row, row_errors = _parse_master_row(line, rec, resolvers)
        errors.extend(row_errors)
        if row:
            rows.append(row)
    errors.extend(_internal_conflicts(rows))
    if not rows and not errors:
        errors.append("The CSV has no rows")
    _refuse(errors, "The routine was not imported")
    return rows


def _refuse(errors: list[str], message: str) -> None:
    if errors:
        raise AppError(422, "import_invalid", message, errors=errors[:MAX_REPORTED_ERRORS])


def _withdraw_departments(db: Session, semester_id: int, departments: set[str]) -> None:
    """Take these departments out of the official routine. A class shared with another
    department stays for that department."""
    leaving = select(Section.id).where(Section.semester_id == semester_id, Section.department.in_(departments))
    official = db.scalars(
        select(ClassSession)
        .join(SessionSection, SessionSection.session_id == ClassSession.id)
        .where(
            ClassSession.semester_id == semester_id,
            ClassSession.source == SessionSource.MASTER,
            ClassSession.status.in_(ACTIVE_SESSION_STATUSES),
            SessionSection.section_id.in_(leaving),
        )
        .distinct()
    ).all()
    ids = [s.id for s in official]
    db.execute(
        delete(SessionSection).where(SessionSection.session_id.in_(ids), SessionSection.section_id.in_(leaving)),
        execution_options={"synchronize_session": False},
    )
    still_used = set(db.scalars(select(SessionSection.session_id).where(SessionSection.session_id.in_(ids))))
    for session in official:
        if session.id not in still_used:
            session.status = SessionStatus.RETIRED
    db.flush()
    db.expire_all()


def _candidate(group: list[MasterRow], section_ids: Iterable[int]) -> CandidateRow:
    first = group[0]
    return CandidateRow(
        room_id=first.room_id,
        weekday=first.weekday,
        start=_to_time(first.start_minutes),
        end=_to_time(first.end_minutes),
        course_code=first.course_code,
        teacher=next((r.teacher for r in group if r.teacher), None),
        section_ids=tuple(section_ids),
    )


def _clash_error(line: int, session: ClassSession) -> str:
    departments = ", ".join(sorted({s.department for s in session.sections}))
    return (
        f"line {line}: this room already has {session.course_code} ({departments}) at "
        f"{session.start_time:%H:%M}-{session.end_time:%H:%M} in the official routine"
    )


def _publish_official(db: Session, semester_id: int, row: CandidateRow, departments: set[str]) -> tuple[int, list[ClassSession]]:
    """Publish one class. Returns how many uploaded classes it replaced, and any official
    classes of other departments in its way."""
    overlapping = overlapping_sessions(db, semester_id, row)
    official = [s for s in overlapping if s.source == SessionSource.MASTER]
    if official and not is_same_class(official[0], row):
        return 0, official
    if official:
        link_sections(db, official[0], row.section_ids)
        official[0].teacher = official[0].teacher or row.teacher
        return 0, []
    # The master routine is authoritative: overlapping crowd-sourced classes retire. For the
    # same class, sections of departments this file does not speak for stay attached.
    guests = {
        s.id for x in overlapping if is_same_class(x, row) for s in x.sections if s.department not in departments
    }
    for session in overlapping:
        session.status = SessionStatus.RETIRED
    db.flush()
    session = publish_session(db, semester_id, row, SessionSource.MASTER)
    link_sections(db, session, {*row.section_ids, *guests})
    return len(overlapping), []


def import_master_routine(db: Session, semester: Semester, text: str, actor: User) -> dict[str, int]:
    rows = _read_master_rows(db, semester, text)
    hold_publishing(db, semester.id)
    departments = {r.department for r in rows}
    _withdraw_departments(db, semester.id, departments)

    grouped: dict[tuple[int, int, int, int, str], list[MasterRow]] = defaultdict(list)
    for row in rows:
        grouped[(row.room_id, row.weekday, row.start_minutes, row.end_minutes, row.course_code)].append(row)

    sections = _Sections(db, semester.id)
    replaced = 0
    errors: list[str] = []
    for group in grouped.values():
        section_ids = {sections.get(r.department, r.batch, r.label).id for r in group}
        retired, clashes = _publish_official(db, semester.id, _candidate(group, section_ids), departments)
        replaced += retired
        errors.extend(_clash_error(group[0].line, s) for s in clashes)
    _refuse(errors, "The routine was not imported")  # nothing is committed

    counts = {"sessions": len(grouped), "replaced_uploads": replaced, "sections": len(sections.ids)}
    for section_id in sections.ids:
        supersede_conflicts(db, semester.id, section_id)  # the official routine speaks for them now
    settle_conflicts(db, semester.id)
    semester.has_master_routine = True
    audit.record(
        db, actor, "master.import", f"semester:{semester.id}", {**counts, "departments": sorted(departments)}
    )
    return counts


def import_expected_sections(db: Session, semester: Semester, text: str, actor: User) -> dict[str, int]:
    records = _read_csv(text, SECTION_REQUIRED)
    errors = [f"line {line}: department and label are required" for line, r in records if not (r["department"] and r["label"])]
    errors += [e for line, r in records for e in _length_errors(line, r)]
    if not records:
        errors.append("The CSV has no rows")
    _refuse(errors, "The section list was not imported")

    sections = _Sections(db, semester.id)
    for _line, rec in records:
        sections.get(clean_label(rec["department"]), clean_label(rec.get("batch", "")), clean_label(rec["label"]))
    departments = {clean_label(rec["department"]) for _line, rec in records}
    dropped = db.scalars(
        select(Section).where(
            Section.semester_id == semester.id,
            Section.department.in_(departments),
            Section.is_expected.is_(True),
            Section.id.not_in(sections.ids),
        )
    ).all()
    for section in dropped:
        section.is_expected = False  # its published classes stay
    counts = {"sections": len(sections.ids), "removed": len(dropped)}
    audit.record(
        db, actor, "sections.import", f"semester:{semester.id}", {**counts, "departments": sorted(departments)}
    )
    return counts

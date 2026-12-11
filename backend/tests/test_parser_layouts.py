"""Accuracy of the PDF parser per layout (PRD F3). A row may be flagged for the student to fix,
but it may never be lost or quietly wrong: approving an upload replaces the section's classes."""

from __future__ import annotations

from datetime import time
from pathlib import Path

import pytest
from sqlalchemy.orm import Session

from app.domain import RowIssue
from app.models import Building, Campus, Floor, Room
from app.parser.cells import read_classes
from app.parser.model import ClassText
from app.parser.normalize import parse_days, parse_time_range
from app.parser.routine_pdf import parse_routine_pdf
from app.services.room_resolver import RoomResolver
from app.services.row_mapping import RowContext, map_row_fields
from tests.conftest import ROUTINE_HEADER, make_table_pdf
from tests.routine_layouts import CLASS_REP, LAYOUTS, ROOMS, STUDENT_ID, STUDENT_NAME

CONTEXT = RowContext(department="CSE", section_label="A", opens_at=time(8), closes_at=time(21))
CODES = frozenset({"AB1", "AB2", "NT"})


@pytest.fixture
def resolver(db: Session) -> RoomResolver:
    campus = Campus(slug="main", name="Main Campus")
    buildings = {code: Building(campus=campus, code=code, name=code) for code in CODES}
    floors = {code: Floor(building=b, level=0) for code, b in buildings.items()}
    # 304 is in AB1 only and 301 in two buildings, so a lost building code shows.
    for label in {*ROOMS, "AB2-301"}:
        code, number = label.split("-")
        db.add(Room(floor=floors[code], building=buildings[code], code=number, mesh_name=label))
    db.flush()
    return RoomResolver(db, [campus.id])


@pytest.mark.parametrize("name", LAYOUTS)
def test_every_class_is_read_exactly(name: str, tmp_path: Path, resolver: RoomResolver) -> None:
    expected = LAYOUTS[name](tmp_path / "routine.pdf")
    rows = parse_routine_pdf(tmp_path / "routine.pdf", max_pages=10, building_codes=CODES)

    mapped = [map_row_fields(r.to_dict(), resolver, CONTEXT)[0] for r in rows]
    got = [
        (f["weekday"], f["start"], f["end"], f["course_code"], f["section"],
         resolver.label(f["room_id"]) if f["room_id"] else None, f["teacher"])
        for f in mapped
    ]
    assert sorted(got, key=str) == sorted((c.key for c in expected), key=str)


@pytest.mark.parametrize("name", ["row_table_with_names", "lines_with_student_names"])
def test_names_and_ids_are_never_kept(name: str, tmp_path: Path) -> None:
    LAYOUTS[name](tmp_path / "routine.pdf")
    kept = " ".join(str(r.to_dict()) for r in parse_routine_pdf(tmp_path / "routine.pdf", 10, CODES)).upper()
    for secret in (*STUDENT_NAME.split(), *CLASS_REP.split(), STUDENT_ID):
        assert secret.upper() not in kept


def one_row(tmp_path: Path, resolver: RoomResolver, **cells: str) -> tuple[list[dict], list[RowIssue | None]]:
    values = {"Day": "Sun", "Time": "08:30-10:00", "Course Code": "CSE101", "Section": "A", "Room": "AB1-302", "Teacher": "MRK"} | cells
    pdf = make_table_pdf(tmp_path / "routine.pdf", [ROUTINE_HEADER, [values[h] for h in ROUTINE_HEADER]])
    mapped = [map_row_fields(r.to_dict(), resolver, CONTEXT) for r in parse_routine_pdf(pdf, 10, CODES)]
    return [fields for fields, _ in mapped], [issue for _, issue in mapped]


def test_day_letters_are_asked_not_guessed(tmp_path: Path, resolver: RoomResolver) -> None:
    """ "ST" is Sunday and Tuesday at one university, Saturday and Tuesday at the next."""
    fields, issues = one_row(tmp_path, resolver, Day="ST")
    assert [f["weekday"] for f in fields] == [None, None]
    assert issues == [RowIssue.INVALID_DAY] * 2


def test_a_class_outside_opening_hours_asks_for_a_look(tmp_path: Path, resolver: RoomResolver) -> None:
    assert one_row(tmp_path, resolver, Time="7:00-8:30")[1] == [RowIssue.OUTSIDE_HOURS]


def test_a_row_of_another_section_asks_for_a_look(tmp_path: Path, resolver: RoomResolver) -> None:
    assert one_row(tmp_path, resolver, Section="B")[1] == [RowIssue.OTHER_SECTION]
    assert one_row(tmp_path, resolver, Section="55-A")[1] == [None]


def test_a_grid_cell_without_a_course_is_flagged_not_dropped(tmp_path: Path, resolver: RoomResolver) -> None:
    pdf = make_table_pdf(tmp_path / "grid.pdf", [
        ["Day", "08:30-10:00", "10:00-11:30"], ["Sun", "Thesis AB1-302", "Break"], ["Mon", "CSE101 (A) AB1-302 MRK", ""],
    ])
    mapped = [map_row_fields(r.to_dict(), resolver, CONTEXT) for r in parse_routine_pdf(pdf, 10, CODES)]
    assert [(f["weekday"], f["course_code"], issue) for f, issue in mapped] == [
        (6, None, RowIssue.MISSING_FIELD), (0, "CSE101", None),
    ]


@pytest.mark.parametrize(
    ("cell", "expected"),
    [
        ("CSE101 (A) R-301 ABC", [ClassText("CSE101", "A", "301", "ABC")]),
        ("CSE 101 Data Structures (A) 301 MRK", [ClassText("CSE101", "A", "301", "MRK")]),
        ("CSE101 (A) AB2 304", [ClassText("CSE101", "A", "AB2-304", None)]),
        ("CSE101 (A) NT-301 MRK", [ClassText("CSE101", "A", "NT-301", "MRK")]),
        ("CSE101 (A) UB-301 MRK", [ClassText("CSE101", "A", "UB-301", "MRK")]),  # a building nobody entered
        ("CSE1102 Lab (A) Lab 2 Dr. Rahim", [ClassText("CSE1102", "A", "LAB 2", None)]),
        ("CSE101 (A) R-301 MRK CSE102 (B) R-302 SAH", [ClassText("CSE101", "A", "301", "MRK"), ClassText("CSE102", "B", "302", "SAH")]),
        ("CSE101 (A) 301 (MRK)", [ClassText("CSE101", "A", "301", "MRK")]),
        ("Lunch break", []),
    ],
)
def test_read_classes(cell: str, expected: list[ClassText]) -> None:
    assert [found for found, _ in read_classes(cell, CODES)] == expected


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("6:30-8:00", (1110, 1200)), ("5:30 - 7:00", (1050, 1140)), ("8:00-9:30 PM", (1200, 1290)),
        ("11:30-1:00 PM", (690, 780)), ("8:30-9:50", (510, 590)), ("10:00-9:00", None),
    ],
)
def test_times_without_am_or_pm(text: str, expected: tuple[int, int] | None) -> None:
    assert parse_time_range(text) == expected


@pytest.mark.parametrize(
    ("text", "expected"),
    [("Sun", [6]), ("Sun & Tue", [6, 1]), ("Sunday/Tuesday", [6, 1]), ("Mon, Wed and Thu", [0, 2, 3]), ("Mon Wed", [0, 2]), ("SunTue", [6, 1]), ("Tu Th", [1, 3]), ("Sun-Tue", [None, None]), ("Sun + lab Tue", [None, None]), ("MW", [None, None]), ("Lab day", [None])],
)
def test_parse_days(text: str, expected: list[int | None]) -> None:
    assert parse_days(text) == expected

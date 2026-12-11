"""Read ruled tables: one class per row, or a grid of days and time slots either way round.

Nothing may go missing in silence: an approved upload replaces the section's old classes, so a
lost row would show an occupied room as free. A cell that clearly says something but cannot be
read becomes a row without a course, which the student has to fix or remove.
"""

from __future__ import annotations

import re
from collections.abc import Collection, Sequence
from dataclasses import dataclass, field, replace
from typing import Any

from app.parser.cells import read_classes
from app.parser.model import ClassText, ParsedRoutineRow, make_row
from app.parser.normalize import (
    NOON,
    RANGE_RE,
    Span,
    clean_cell,
    find_course,
    parse_day,
    parse_days,
    parse_start_end,
    parse_time_range,
)

HEADER_ROWS = 4  # a title or a logo row can come before the header
MIN_GRID_DAYS = 3
MIN_GRID_SLOTS = 2
EDGE = 2.0  # points; ruling lines of one cell border are rarely exactly aligned

Box = tuple[float, float, float, float]  # x0, top, x1, bottom

_HEADER_ALIASES: dict[str, frozenset[str]] = {
    "day": frozenset({"DAY", "DAYS", "WEEKDAY"}),
    "time": frozenset({"TIME", "SLOT", "TIMESLOT", "PERIOD", "TIMING", "CLASSTIME"}),
    "start": frozenset({"START", "STARTTIME", "FROM", "BEGIN"}),
    "end": frozenset({"END", "ENDTIME", "UNTIL", "TO"}),
    "course": frozenset({"COURSE", "COURSECODE", "CODE", "COURSENO", "SUBJECT", "SUBJECTCODE"}),
    "section": frozenset({"SECTION", "SEC"}),
    "room": frozenset({"ROOM", "ROOMNO", "ROOMNUMBER", "VENUE", "CLASSROOM"}),
    "teacher": frozenset(
        {"TEACHER", "FACULTY", "INSTRUCTOR", "INITIAL", "FACULTYINITIAL", "TEACHERINITIAL", "COURSETEACHER"}
    ),
}
_ONE_WORD = re.compile(r"[A-Za-z][A-Za-z0-9&-]{1,15}")  # "Thesis"; never "Prepared by: ..."


@dataclass(frozen=True)
class Cell:
    text: str
    box: Box | None  # None: covered by a merged cell beside or above it


Table = list[list[Cell]]


@dataclass(frozen=True)
class Layout:
    """How a table is read. Kept for the next page, where the header is often not repeated."""

    kind: str  # "rows", "days_down" or "days_across"
    width: int
    columns: dict[str, int] = field(default_factory=dict)  # rows
    slots: dict[int, Span] = field(default_factory=dict)  # days_down: column -> time
    days: dict[int, int] = field(default_factory=dict)  # days_across: column -> weekday


@dataclass(frozen=True)
class Reading:
    """What has been read so far, carried from table to table."""

    rows: tuple[ParsedRoutineRow, ...] = ()
    layout: Layout | None = None
    days: tuple[int | None, ...] = (None,)  # a day cell counts until the next one


def table_cells(table: Any) -> Table:
    """A pdfplumber table as cells that know where they are."""
    return [
        [Cell(clean_cell(text), box) for text, box in zip(texts, row.cells, strict=True)]
        for texts, row in zip(table.extract(), table.rows, strict=True)
    ]


# ------------------------------------------------------------------ which layout


def _header_columns(cells: Sequence[Cell]) -> dict[str, int]:
    columns: dict[str, int] = {}
    for index, cell in enumerate(cells):
        key = re.sub(r"[^A-Z]", "", cell.text.upper())
        for name, aliases in _HEADER_ALIASES.items():
            if key in aliases and name not in columns:
                columns[name] = index
    return columns


def _in_order(slots: dict[int, Span]) -> dict[int, Span]:
    """Slots run left to right, so "7:00" after "5:30" is 19:00."""
    ordered: dict[int, Span] = {}
    previous = 0
    for index, (start, end) in sorted(slots.items()):
        if start < previous and start < NOON:
            start, end = start + NOON, end + NOON if end < NOON else end
        ordered[index] = (start, end)
        previous = start
    return ordered


def _layout_of(table: Table) -> tuple[Layout, int] | None:
    """The layout and the first row after the header."""
    for index, cells in enumerate(table[:HEADER_ROWS]):
        columns = _header_columns(cells)
        has_time = "time" in columns or {"start", "end"} <= columns.keys()
        if {"day", "room", "course"} <= columns.keys() and has_time:
            return Layout("rows", len(cells), columns=columns), index + 1
        slots = {i: span for i, c in enumerate(cells) if i > 0 and (span := parse_time_range(c.text))}
        if len(slots) >= MIN_GRID_SLOTS:
            return Layout("days_down", len(cells), slots=_in_order(slots)), index + 1
        days = {i: day for i, c in enumerate(cells) if i > 0 and (day := parse_day(c.text)) is not None}
        times = sum(1 for row in table[index + 1 :] if row and parse_time_range(row[0].text))
        if len(set(days.values())) >= MIN_GRID_DAYS and times >= MIN_GRID_SLOTS:
            return Layout("days_across", len(cells), days=days), index + 1
    return None


def _continues(table: Table, layout: Layout) -> bool:
    """The rest of the previous table: as wide, with days and times in the same places. A legend
    of course names under the routine has neither."""
    body = [cells for cells in table if any(c.text for c in cells)]
    if not body or any(len(cells) != layout.width for cells in body):
        return False
    if layout.kind == "rows":
        fits = [_row_span(_texts(cells), layout.columns) is not None for cells in body]
    elif layout.kind == "days_down":
        fits = [parse_day(cells[0].text) is not None or not cells[0].text for cells in body]
        if not any(cells[0].text for cells in body):
            return False
    else:
        fits = [parse_time_range(cells[0].text) is not None for cells in body]
    return sum(fits) * 2 >= len(fits)


# ------------------------------------------------------------------ one class per row


def _texts(cells: Sequence[Cell]) -> list[str]:
    return [c.text for c in cells]


def _row_span(texts: Sequence[str], columns: dict[str, int]) -> Span | None:
    if "time" in columns:
        return parse_time_range(texts[columns["time"]])
    return parse_start_end(texts[columns["start"]], texts[columns["end"]])


def _fill_merged(table: Table) -> list[list[str]]:
    """Cell texts, with a cell merged over several rows repeated in each of them."""
    owners: dict[int, Cell] = {}
    filled = []
    for cells in table:
        top = min((c.box[1] for c in cells if c.box), default=0.0)
        texts = []
        for index, cell in enumerate(cells):
            owner = owners.get(index)
            if cell.box:
                owners[index] = cell
                texts.append(cell.text)
            elif owner and owner.box and owner.box[3] > top + EDGE:
                texts.append(owner.text)
            else:  # merged with the cell beside it, such as a note across the whole table
                texts.append("")
        filled.append(texts)
    return filled


def _course_of(text: str) -> str | None:
    found = find_course(text)
    if found:
        return found[0]
    return text if _ONE_WORD.fullmatch(text) else None


def _read_rows(table: Table, layout: Layout, reading: Reading) -> Reading:
    rows: list[ParsedRoutineRow] = []
    days = reading.days
    columns = layout.columns
    for texts in _fill_merged(table):

        def cell(name: str, texts: list[str] = texts) -> str:
            return texts[columns[name]] if name in columns else ""

        if cell("day"):
            days = tuple(parse_days(cell("day")))
        course, room = cell("course"), cell("room")
        if not course and not room:
            continue
        found = ClassText(
            course_code=_course_of(course),
            section=cell("section") or next((c.section for c, _ in read_classes(course)), None),
            room_text=room or None,
            teacher=cell("teacher") or None,
        )
        known = [texts[i] for i in sorted(columns.values()) if texts[i]]  # never a "class rep" column
        rows += [make_row(" | ".join(known), day, _row_span(texts, columns), found) for day in days]
    return replace(reading, rows=(*reading.rows, *rows), days=days)


# ------------------------------------------------------------------ grids


def _cell_rows(
    text: str, context: Sequence[str], day: int | None, span: Span | None, building_codes: Collection[str]
) -> list[ParsedRoutineRow]:
    classes = read_classes(text, building_codes)
    if classes:
        return [make_row(" | ".join([*context, own]), day, span, found) for found, own in classes]
    # "Thesis R-301" is something to check; "Break" and "Break 1:00-2:00" are not.
    if any(c.isdigit() for c in RANGE_RE.sub(" ", text)):
        return [make_row(" | ".join([*context, text]), day, span, ClassText())]
    return []


def _column_edges(table: Table) -> dict[int, float]:
    """Right edge of each column: where its narrowest cell ends. The header has one per slot."""
    edges: dict[int, float] = {}
    for cells in table:
        for index, cell in enumerate(cells):
            if cell.box:
                edges[index] = min(edges.get(index, cell.box[2]), cell.box[2])
    return edges


def _read_days_down(
    body: Table, edges: dict[int, float], layout: Layout, reading: Reading, building_codes: Collection[str]
) -> Reading:
    rows: list[ParsedRoutineRow] = []
    days = reading.days
    for cells in body:
        if cells[0].text:
            days = (parse_day(cells[0].text),)
        for index, (start, end) in layout.slots.items():
            if not cells[index].text:
                continue
            # A two-hour lab is one cell across two slots: it ends with the last one.
            box = cells[index].box
            reached = [
                slot_end
                for i, (_, slot_end) in layout.slots.items()
                if box and i > index and i in edges and edges[i] <= box[2] + EDGE
            ]
            span = (start, max([end, *reached]))
            rows += _cell_rows(cells[index].text, [cells[0].text], days[0], span, building_codes)
    return replace(reading, rows=(*reading.rows, *rows), days=days)


def _read_days_across(table: Table, layout: Layout, reading: Reading, building_codes: Collection[str]) -> Reading:
    rows: list[ParsedRoutineRow] = []
    spans = _in_order({i: span for i, cells in enumerate(table) if (span := parse_time_range(cells[0].text))})
    bottoms = {i: min(c.box[3] for c in cells if c.box) for i, cells in enumerate(table) if any(c.box for c in cells)}
    for row_index, cells in enumerate(table):
        span = spans.get(row_index)
        for index, day in layout.days.items():
            if not cells[index].text:
                continue
            box = cells[index].box
            reached = [spans[i][1] for i in spans if box and i > row_index and bottoms[i] <= box[3] + EDGE]
            whole = (span[0], max([span[1], *reached])) if span else None
            rows += _cell_rows(cells[index].text, [cells[0].text], day, whole, building_codes)
    return replace(reading, rows=(*reading.rows, *rows))


# ------------------------------------------------------------------ entry point


def _read_unknown(table: Table, reading: Reading, building_codes: Collection[str]) -> Reading:
    """A table without a known header. A row with one time and a course is still a class. Several
    times in one row (a frame around the whole page) cannot be told apart here: the page is then
    read as text."""
    rows: list[ParsedRoutineRow] = []
    for texts in _fill_merged(table):
        line = " | ".join(t for t in texts if t)
        if len(RANGE_RE.findall(line)) != 1:
            continue
        day = next((d for t in texts if (d := parse_day(t)) is not None), None)
        rest = RANGE_RE.sub(" ", line)
        rows += [make_row(own, day, parse_time_range(line), found) for found, own in read_classes(rest, building_codes)]
    return replace(reading, rows=(*reading.rows, *rows))


def read_table(table: Table, reading: Reading, building_codes: Collection[str]) -> Reading:
    """Add one table's classes to what was read before it."""
    detected = _layout_of(table)
    if detected:
        layout, first = detected
        body = table[first:]
        # The same header again is the same table on a new page: an empty day cell still means
        # the day that page ended with.
        days = reading.days if layout == reading.layout else (None,)
        reading = replace(reading, layout=layout, days=days)
    elif reading.layout and _continues(table, reading.layout):
        layout, body = reading.layout, table
    else:
        return _read_unknown(table, reading, building_codes)

    if layout.kind == "rows":
        return _read_rows(body, layout, reading)
    if layout.kind == "days_down":
        return _read_days_down(body, _column_edges(table), layout, reading, building_codes)
    return _read_days_across(body, layout, reading, building_codes)

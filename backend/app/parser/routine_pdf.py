"""Template parser for routine PDFs (PRD F3, parser strategy), built on pdfplumber.

Supported layouts:
1. Row table: one class per row, with a header such as
   Day | Time | Course | Section | Room | Teacher  (or Start and End columns).
2. Grid: days down and time slots across, or the other way round, with cells like
   "CSE101 (A) R-301 ABC". Cells may be merged or hold several classes.
3. Text lines: "Sunday 08:30-10:00 CSE101 Sec A Room 301".

Scanned PDFs (no text layer) are rejected: OCR is P1. Every result goes to the
student's review table and then to a moderator; nothing publishes from here.
tests/test_parser_layouts.py measures accuracy on invented routines. Real ones must replace
them before the PRD's 95% target means anything (milestone 1-2).
"""

from __future__ import annotations

from collections.abc import Collection
from dataclasses import replace
from pathlib import Path

import pdfplumber

from app.parser.cells import read_classes
from app.parser.model import ParsedRoutineRow, make_row
from app.parser.normalize import RANGE_RE, clean_cell, parse_day, parse_time_range, scrub_personal_data
from app.parser.tables import Reading, read_table, table_cells

MIN_TEXT_CHARS = 20


class ParseError(Exception):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


def _read_line(line: str, day: int | None, building_codes: Collection[str]) -> tuple[list[ParsedRoutineRow], int | None]:
    """The classes on one line of text, and the day that counts from here on."""
    words = line.split()
    leading_day = parse_day(words[0]) if words else None
    time_match = RANGE_RE.search(line)
    if leading_day is None and time_match:  # "... Sun 8:30-9:50": the day is right before the time
        before = line[: time_match.start()].split()
        leading_day = parse_day(before[-1]) if before else None
    day = day if leading_day is None else leading_day
    if not time_match:
        return [], day
    span = parse_time_range(time_match.group(0))
    # The text around the class is left out: it can be a student's name.
    without_time = line[: time_match.start()] + " | " + line[time_match.end() :]
    rows = [
        make_row(f"{time_match.group(0)} | {own}", day, span, found)
        for found, own in read_classes(without_time, building_codes, has_lone_section=True)
    ]
    return rows, day


def read_text(text: str, reading: Reading, building_codes: Collection[str]) -> Reading:
    """A page without ruled tables, line by line."""
    rows: list[ParsedRoutineRow] = []
    day = reading.days[0]
    for raw_line in text.splitlines():
        # IDs go first: "Uddin 221-15-4567" would otherwise read as course UDDIN221.
        line_rows, day = _read_line(scrub_personal_data(clean_cell(raw_line)), day, building_codes)
        rows += line_rows
    return replace(reading, rows=(*reading.rows, *rows), days=(day,))


def parse_routine_pdf(path: Path, max_pages: int, building_codes: Collection[str] = ()) -> list[ParsedRoutineRow]:
    """building_codes: the campus's own ("AB1", "NT"), to tell room NT-301 from a course code."""
    try:
        pdf = pdfplumber.open(path)
    except Exception as exc:  # pdfminer raises several unrelated types for broken files
        raise ParseError("unreadable_pdf", "This PDF could not be opened. Is it damaged?") from exc
    with pdf:
        if len(pdf.pages) > max_pages:
            raise ParseError("too_many_pages", f"The routine PDF can have at most {max_pages} pages")
        texts = [page.extract_text() or "" for page in pdf.pages]
        if sum(len(t.strip()) for t in texts) < MIN_TEXT_CHARS:
            raise ParseError(
                "scanned_pdf",
                "This PDF has no selectable text, so it looks scanned. Scanned routines are not "
                "supported yet: please enter your classes manually.",
            )
        reading = Reading()
        for page, text in zip(pdf.pages, texts, strict=True):
            before = len(reading.rows)
            for table in page.find_tables():
                reading = read_table(table_cells(table), reading, building_codes)
            if len(reading.rows) == before:
                reading = read_text(text, reading, building_codes)
    if not reading.rows:
        raise ParseError(
            "no_rows",
            "No class rows were found. This may not be the official routine layout: you can enter "
            "your classes manually.",
        )
    return list(reading.rows)

"""Parser (PRD F3): row tables, grids, text lines, scanned and broken PDFs, sandbox."""

from __future__ import annotations

from pathlib import Path

import pytest
from reportlab.pdfgen import canvas

from app.parser.cells import find_room
from app.parser.normalize import (
    normalize_course_code,
    parse_day,
    parse_time,
    parse_time_range,
    scrub_personal_data,
)
from app.parser.routine_pdf import ParseError, parse_routine_pdf
from app.parser.sandbox import run_parser
from app.services.room_resolver import normalize_alias
from tests.conftest import ROUTINE_HEADER, make_table_pdf


class TestNormalize:
    @pytest.mark.parametrize(
        ("text", "expected"),
        [("Sunday", 6), ("SUN", 6), ("Tues", 1), ("thu", 3), ("Sat.", 5), ("Money", None), ("", None)],
    )
    def test_parse_day(self, text: str, expected: int | None) -> None:
        assert parse_day(text) == expected

    @pytest.mark.parametrize(
        ("text", "expected"),
        [
            ("08:30 - 10:00", (510, 600)),
            ("8.30-10.00", (510, 600)),
            ("1:00 - 2:30", (780, 870)),
            ("11:30 AM - 1:00 PM", (690, 780)),
            ("12:30-2:00", (750, 840)),
            ("10:00 to 9:00", None),
            ("no time here", None),
        ],
    )
    def test_parse_time_range(self, text: str, expected: tuple[int, int] | None) -> None:
        assert parse_time_range(text) == expected

    def test_parse_time_rejects_bad_minutes(self) -> None:
        assert parse_time("10:75") is None
        assert parse_time("13:00 PM") is None

    @pytest.mark.parametrize(
        ("text", "expected"),
        [("CSE 101", "CSE101"), ("cse-101", "CSE101"), ("EEE2101L", "EEE2101L"), ("Room 301", "ROOM301")],
    )
    def test_normalize_course_code(self, text: str, expected: str) -> None:
        assert normalize_course_code(text) == expected

    @pytest.mark.parametrize(("text", "expected"), [("R-301", "301"), ("Room 301", "301"), ("AB1 - 301", "AB1-301")])
    def test_find_room(self, text: str, expected: str) -> None:
        assert find_room(text) == expected

    @pytest.mark.parametrize("text", ["R-301", "301", "Room 301", "rm 301", "ROOM-301"])
    def test_alias_normalization_matches_prd_examples(self, text: str) -> None:
        assert normalize_alias(text) == "301"

    def test_scrub_removes_student_ids_and_names(self) -> None:
        scrubbed = scrub_personal_data("Name: Rahim Uddin | ID: 2021-1-60-123 | CSE101")
        assert "Rahim" not in scrubbed and "2021-1-60-123" not in scrubbed and "CSE101" in scrubbed



class TestPdfLayouts:
    def test_row_table(self, tmp_path: Path) -> None:
        pdf = make_table_pdf(tmp_path / "routine.pdf", [
            ROUTINE_HEADER,
            ["Sunday", "08:30 - 10:00", "CSE 101", "A", "R-101", "MKH"],
            ["", "10:00-11:30 AM", "CSE-102", "A", "Room 102", "SRB"],
            ["Monday", "1:00 - 2:30", "CSE103", "A", "AB1-103", "TAN"],
        ])
        rows = parse_routine_pdf(pdf, max_pages=10)
        assert [(r.weekday, r.start, r.end, r.course_code, r.room_text) for r in rows] == [
            (6, "08:30", "10:00", "CSE101", "R-101"),
            (6, "10:00", "11:30", "CSE102", "Room 102"),
            (0, "13:00", "14:30", "CSE103", "AB1-103"),
        ]
        assert rows[0].teacher == "MKH"

    def test_start_and_end_columns(self, tmp_path: Path) -> None:
        pdf = make_table_pdf(tmp_path / "routine.pdf", [
            ["Day", "Start", "End", "Course", "Room"],
            ["Tue", "08:30", "10:00", "EEE201", "102"],
        ])
        rows = parse_routine_pdf(pdf, max_pages=10)
        assert (rows[0].weekday, rows[0].start, rows[0].end, rows[0].course_code) == (1, "08:30", "10:00", "EEE201")

    def test_grid(self, tmp_path: Path) -> None:
        pdf = make_table_pdf(tmp_path / "grid.pdf", [
            ["Day", "08:30-10:00", "10:00-11:30"],
            ["Sun", "CSE101 (A) R-101 MKH", ""],
            ["Mon", "", "CSE102 (A) R-102 SRB"],
        ])
        rows = parse_routine_pdf(pdf, max_pages=10)
        assert [(r.weekday, r.start, r.course_code, r.room_text, r.teacher) for r in rows] == [
            (6, "08:30", "CSE101", "101", "MKH"),
            (0, "10:00", "CSE102", "102", "SRB"),
        ]

    def test_text_lines(self, tmp_path: Path) -> None:
        path = tmp_path / "lines.pdf"
        pdf = canvas.Canvas(str(path))
        pdf.drawString(72, 760, "Class routine, Fall 2026")
        pdf.drawString(72, 740, "Sunday 08:30-10:00 CSE101 Sec A Room 101")
        pdf.drawString(72, 720, "10:00-11:30 CSE102 Sec A Room 102")
        pdf.save()
        rows = parse_routine_pdf(path, max_pages=10)
        assert [(r.weekday, r.course_code, r.section, r.room_text) for r in rows] == [
            (6, "CSE101", "A", "101"),
            (6, "CSE102", "A", "102"),
        ]

    def test_scanned_pdf_is_rejected_with_clear_message(self, tmp_path: Path) -> None:
        path = tmp_path / "scan.pdf"
        pdf = canvas.Canvas(str(path))
        pdf.rect(50, 50, 400, 600, fill=1)
        pdf.save()
        with pytest.raises(ParseError) as error:
            parse_routine_pdf(path, max_pages=10)
        assert error.value.code == "scanned_pdf"
        assert "manually" in error.value.message

    def test_too_many_pages(self, tmp_path: Path) -> None:
        path = tmp_path / "long.pdf"
        pdf = canvas.Canvas(str(path))
        for page in range(3):
            pdf.drawString(72, 720, f"Page {page} of a routine document")
            pdf.showPage()
        pdf.save()
        with pytest.raises(ParseError) as error:
            parse_routine_pdf(path, max_pages=2)
        assert error.value.code == "too_many_pages"

    def test_text_without_classes(self, tmp_path: Path) -> None:
        path = tmp_path / "letter.pdf"
        pdf = canvas.Canvas(str(path))
        pdf.drawString(72, 720, "Dear students, the library opens at nine.")
        pdf.save()
        with pytest.raises(ParseError) as error:
            parse_routine_pdf(path, max_pages=10)
        assert error.value.code == "no_rows"

    def test_broken_pdf(self, tmp_path: Path) -> None:
        path = tmp_path / "broken.pdf"
        path.write_bytes(b"%PDF-1.4 this is not really a pdf")
        with pytest.raises(ParseError):
            parse_routine_pdf(path, max_pages=10)


class TestSandbox:
    def test_runs_parser_in_subprocess(self, tmp_path: Path) -> None:
        pdf = make_table_pdf(tmp_path / "routine.pdf", [ROUTINE_HEADER, ["Sun", "08:30-10:00", "CSE101", "A", "101", ""]])
        result = run_parser(pdf, max_pages=10, timeout_seconds=60, memory_mb=512)
        assert result["ok"] is True
        assert result["rows"][0]["course_code"] == "CSE101"

    def test_relative_path(self, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
        """CT_UPLOAD_DIR=var/uploads: the child runs in another folder, where that path means nothing."""
        (tmp_path / "var").mkdir()
        make_table_pdf(tmp_path / "var" / "routine.pdf", [ROUTINE_HEADER, ["Sun", "08:30-10:00", "CSE101", "A", "101", ""]])
        monkeypatch.chdir(tmp_path)
        result = run_parser(Path("var/routine.pdf"), max_pages=10, timeout_seconds=60, memory_mb=512)
        assert result["ok"] is True

    def test_reports_parse_errors(self, tmp_path: Path) -> None:
        path = tmp_path / "broken.pdf"
        path.write_bytes(b"%PDF-1.4 broken")
        result = run_parser(path, max_pages=10, timeout_seconds=60, memory_mb=512)
        assert result["ok"] is False

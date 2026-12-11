"""Invented routines with known answers, drawn as PDFs in the layouts universities use.

They stand in for real routines until some are collected (PRD F3: 10 or more). Their accuracy
says which layouts the parser handles, not how it will do on the university's own PDFs.
"""

from __future__ import annotations

import random
from collections.abc import Callable, Sequence
from dataclasses import dataclass, replace
from pathlib import Path

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.pdfgen import canvas
from reportlab.platypus import Flowable, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

DAYS = {"Sunday": 6, "Monday": 0, "Tuesday": 1, "Wednesday": 2, "Thursday": 3}
SLOTS = [(510, 590), (600, 680), (690, 770), (780, 860), (870, 950)]  # 8:30-9:50, 10:00-11:20, ...
ROOMS = ["AB1-301", "AB1-302", "AB1-304", "AB2-201", "AB2-202", "NT-401"]
TEACHERS = ["MRK", "SAH", "NZ", "FRM", "KJ", "ASD", "RH"]
TITLES = ["Data Structures", "Digital Logic", "Calculus II", "Physics I", "Technical Writing", "Database Systems"]
HEADER = ["Day", "Time", "Course", "Section", "Room", "Teacher"]
STUDENT_NAME, STUDENT_ID, CLASS_REP = "Rahim Uddin", "221-15-4567", "Karim Hossain"

_STYLES = getSampleStyleSheet()
_CELL = _STYLES["BodyText"].clone("cell", fontSize=8, leading=9.5)


@dataclass(frozen=True)
class Class:
    day: str
    start: int
    end: int
    course: str
    section: str
    room: str  # "AB1-301"
    teacher: str | None
    title: str = ""

    @property
    def key(self) -> tuple[int, str, str, str, str, str, str | None]:
        hhmm = [f"{m // 60:02d}:{m % 60:02d}" for m in (self.start, self.end)]
        return (DAYS[self.day], hhmm[0], hhmm[1], self.course, self.section, self.room, self.teacher)


def classes(count: int, seed: int) -> list[Class]:
    """One section's week: no two classes at the same time, every course code once."""
    rng = random.Random(seed)
    times = rng.sample([(d, s) for d in DAYS for s in SLOTS], count)
    made = [
        Class(day, *slot, f"{rng.choice(['CSE', 'EEE', 'MAT', 'PHY'])}{1101 + i}", "A", rng.choice(ROOMS),
              rng.choice(TEACHERS), TITLES[i % len(TITLES)])
        for i, (day, slot) in enumerate(times)
    ]
    return sorted(made, key=lambda c: (list(DAYS).index(c.day), c.start))


def clock(minutes: int, meridiem: bool = False) -> str:
    hour, minute = divmod(minutes, 60)
    return f"{hour % 12 or 12}:{minute:02d}" + ((" AM" if hour < 12 else " PM") if meridiem else "")


def times(c: Class, meridiem: bool = False) -> str:
    return f"{clock(c.start, meridiem)} - {clock(c.end, meridiem)}"


def text(value: str) -> Paragraph:
    return Paragraph(value, _CELL)


def ruled(rows: Sequence[Sequence[object]], *commands: tuple, padding: int = 3, repeat_header: bool = False) -> Table:
    table = Table([list(r) for r in rows], repeatRows=1 if repeat_header else 0)
    table.setStyle(TableStyle([
        ("GRID", (0, 0), (-1, -1), 0.5, colors.black), ("FONTSIZE", (0, 0), (-1, -1), 8),
        ("TOPPADDING", (0, 0), (-1, -1), padding), ("BOTTOMPADDING", (0, 0), (-1, -1), padding), *commands,
    ]))
    return table


def build(path: Path, story: list[Flowable], wide: bool = False) -> None:
    SimpleDocTemplate(str(path), pagesize=landscape(A4) if wide else A4, leftMargin=30, rightMargin=30,
                      topMargin=30, bottomMargin=30).build(story)


def table_row(c: Class, **changed: object) -> list[object]:
    cells: dict[str, object] = {
        "Day": c.day, "Time": times(c), "Course": c.course, "Section": c.section, "Room": c.room, "Teacher": c.teacher,
    }
    return list((cells | changed).values())


def grid_rows(week: Sequence[Class], cell: Callable[[Class], str], meridiem: bool = False) -> list[list[object]]:
    def at(day: str, start: int) -> object:
        return text("<br/>".join(cell(c) for c in week if (c.day, c.start) == (day, start)))

    header = ["Day", *(f"{clock(s, meridiem)}-{clock(e, meridiem)}" for s, e in SLOTS)]
    return [header, *([day, *(at(day, s) for s, _ in SLOTS)] for day in DAYS)]


def in_cell(c: Class) -> str:
    return f"{c.course} ({c.section})<br/>{c.room} {c.teacher}"


# ------------------------------------------------------------------ the layouts

Layout = Callable[[Path], list[Class]]
LAYOUTS: dict[str, Layout] = {}


def layout(function: Layout) -> Layout:
    LAYOUTS[function.__name__] = function
    return function


@layout
def row_table(path: Path) -> list[Class]:
    week = classes(14, 1)
    build(path, [ruled([HEADER, *map(table_row, week)])])
    return week


@layout
def row_table_building_after_room(path: Path) -> list[Class]:
    week = classes(12, 2)
    build(path, [ruled([HEADER, *(table_row(c, Room="{1} ({0})".format(*c.room.split("-"))) for c in week)])])
    return week


@layout
def row_table_titles_and_one_pm(path: Path) -> list[Class]:
    """ "8:00 - 9:30 PM": one PM for both times."""
    week = [replace(c, start=c.start + 600, end=c.end + 600) for c in classes(8, 3) if c.start < 700]
    rows = [table_row(c, Time=f"{clock(c.start)} - {clock(c.end, True)}", Course=text(f"{c.course} {c.title} Lab")) for c in week]
    build(path, [ruled([HEADER, *rows])])
    return week


@layout
def row_table_over_two_pages(path: Path) -> list[Class]:
    """The header is not repeated, and page 2 ends with a list of courses."""
    week = classes(24, 4)
    legend = [["Code", "Title", "Credit", "Type", "Dept", "Batch"], *([c.course, c.title, "3.00", "Theory", "CSE", "55"] for c in week[:5])]
    build(path, [ruled([HEADER, *map(table_row, week)], padding=12), Spacer(1, 20), ruled(legend)])
    return week


@layout
def row_table_merged_days_and_repeated_header(path: Path) -> list[Class]:
    """The day is written once, also when its classes go on over the page."""
    week = classes(24, 5)
    rows = [table_row(c, Day="" if i and week[i - 1].day == c.day else c.day) for i, c in enumerate(week)]
    build(path, [ruled([HEADER, *rows], padding=12, repeat_header=True)])
    return week


@layout
def row_table_merged_time(path: Path) -> list[Class]:
    """Two classes at one time share the merged day and time cells."""
    week = [c for base in classes(5, 6) for c in (base, replace(base, course=base.course.replace("11", "21"), room="AB2-202"))]
    merged = [("SPAN", (col, i), (col, i + 1)) for i in range(1, len(week), 2) for col in (0, 1)]
    rows = [table_row(c) if i % 2 == 0 else ["", "", *table_row(c)[2:]] for i, c in enumerate(week)]
    build(path, [ruled([HEADER, *rows], *merged)])
    return week


@layout
def row_table_two_days(path: Path) -> list[Class]:
    week = [c for base in classes(4, 7) for c in (replace(base, day="Sunday"), replace(base, day="Tuesday"))]
    build(path, [ruled([HEADER, *(table_row(c, Day="Sun & Tue") for c in week[::2])])])
    return week


@layout
def row_table_with_names(path: Path) -> list[Class]:
    week = classes(10, 8)
    top = Paragraph(f"Name: {STUDENT_NAME} &nbsp; ID: {STUDENT_ID}", _STYLES["Normal"])
    bottom = Paragraph(f"Printed for {STUDENT_NAME} ({STUDENT_ID})", _STYLES["Normal"])
    build(path, [top, ruled([[*HEADER, "Class Rep"], *([*table_row(c), CLASS_REP] for c in week)]), bottom])
    return week


@layout
def grid(path: Path) -> list[Class]:
    week = classes(16, 9)
    build(path, [ruled(grid_rows(week, in_cell))], wide=True)
    return week


@layout
def grid_titles(path: Path) -> list[Class]:
    """Capital words of a course title are not the teacher."""
    week = classes(14, 10)
    rows = grid_rows(week, lambda c: f"{c.course} {c.title.upper()} ({c.section}) {c.room} {c.teacher}", meridiem=True)
    build(path, [ruled(rows)], wide=True)
    return week


@layout
def grid_teacher_before_room(path: Path) -> list[Class]:
    week = classes(12, 11)
    build(path, [ruled(grid_rows(week, lambda c: f"{c.course} Sec-{c.section} {c.teacher} {c.room.replace('-', ' ')}"))], wide=True)
    return week


@layout
def grid_two_classes_in_a_cell(path: Path) -> list[Class]:
    week = [c for base in classes(6, 12) for c in (base, replace(base, course=base.course.replace("11", "21"), room="NT-401"))]
    build(path, [ruled(grid_rows(week, in_cell))], wide=True)
    return week


@layout
def grid_with_labs_and_break(path: Path) -> list[Class]:
    """Labs take two slots, and a note runs across the table."""
    labs = [Class("Sunday", SLOTS[0][0], SLOTS[1][1], "CSE1102", "A", "AB1-302", "MRK"),
            Class("Tuesday", SLOTS[2][0], SLOTS[4][1], "EEE2105", "A", "AB2-201", "SAH")]
    single = [Class("Monday", *SLOTS[1], "MAT1103", "A", "NT-401", "KJ")]
    rows = grid_rows([*labs, *single], in_cell)
    rows[3][4] = rows[3][5] = ""
    rows.append(["", text("Break 11:20 - 11:30"), "", "", "", ""])
    build(path, [ruled(rows, ("SPAN", (1, 1), (2, 1)), ("SPAN", (3, 3), (5, 3)), ("SPAN", (1, 6), (5, 6)))], wide=True)
    return [*labs, *single]


@layout
def grid_days_across(path: Path) -> list[Class]:
    """Times down the side. One lab is merged over two rows."""
    lab = Class("Monday", SLOTS[0][0], SLOTS[1][1], "CSE1102", "A", "AB1-302", "MRK")
    week = [c for c in classes(14, 13) if c.day != "Monday"]
    down = grid_rows([lab, *week], in_cell)
    rows = [["Time", *DAYS], *([down[0][i], *(row[i] for row in down[1:])] for i in range(1, len(SLOTS) + 1))]
    build(path, [ruled(rows, ("SPAN", (2, 1), (2, 2)))], wide=True)
    return [lab, *week]


@layout
def grid_evening(path: Path) -> list[Class]:
    """No AM or PM: the order of the slots says that 7:00 is in the evening."""
    slots = [(960, 1050), (1050, 1140), (1140, 1230)]  # 4:00, 5:30, 7:00
    week = [Class(day, *slots[i % 3], f"BBA51{i}", "E", "AB1-301", "FRM") for i, day in enumerate(DAYS)]
    header = ["Day", *(f"{clock(s)}-{clock(e)}" for s, e in slots)]
    rows = [[c.day, *(text(in_cell(c)) if s == c.start else "" for s, _ in slots)] for c in week]
    build(path, [ruled([header, *rows])], wide=True)
    return week


def _lines(path: Path, lines: Sequence[str], framed: bool = False) -> None:
    pdf = canvas.Canvas(str(path), pagesize=A4)
    pdf.setFont("Helvetica", 9)
    for i, line in enumerate(lines):
        pdf.drawString(40, 790 - 15 * i, line)
    if framed:
        pdf.rect(30, 400, 530, 420)
    pdf.save()


@layout
def lines_with_columns(path: Path) -> list[Class]:
    week = classes(12, 14)
    body = [f"{c.day[:3]}    {times(c)}    {c.course}    {c.section}    {c.room}    {c.teacher}" for c in week]
    _lines(path, ["Day    Time    Course    Sec    Room    Teacher", *body])
    return week


@layout
def lines_in_a_frame(path: Path) -> list[Class]:
    """One border around the page looks like a table with a single cell."""
    week = classes(10, 15)
    _lines(path, [f"{c.day} {times(c)} {c.course} Sec {c.section} {c.room} {c.teacher}" for c in week], framed=True)
    return week


@layout
def lines_with_student_names(path: Path) -> list[Class]:
    week = classes(8, 16)
    _lines(path, [f"{STUDENT_NAME} {STUDENT_ID} {c.day[:3]} {times(c)} {c.course} ({c.section}) {c.room} {c.teacher} {CLASS_REP}" for c in week])
    return week

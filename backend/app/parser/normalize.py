"""Text normalizers shared by the PDF parser, row validation and CSV import.

Times are returned as minutes since midnight. Class hours run in the daytime,
so a clock time without AM/PM between 1 and 6 o'clock is read as afternoon.
"""

from __future__ import annotations

import re

Span = tuple[int, int]  # start and end, in minutes since midnight

NOON = 12 * 60
MAX_CLASS_MINUTES = 5 * 60  # longer means AM and PM were mixed up

_FULL_DAYS = ("MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY")
_DAY_SEPARATOR = re.compile(r"\s*(?:,|/|&|\+|\band\b)\s*|\s+-\s+|\s+", re.IGNORECASE)
_DAY_WORD = re.compile(
    r"MON(?:DAY)?|TUE(?:S(?:DAY)?)?|WED(?:NESDAY)?|THU(?:R(?:S(?:DAY)?)?)?|FRI(?:DAY)?|SAT(?:URDAY)?|SUN(?:DAY)?"
)
_DAY_LETTERS = re.compile(r"[SMTWRFA]{2,3}")  # "ST", "MW", "TR"

_CLOCK = r"(\d{1,2})\s*[:.]\s*(\d{2})\s*([AaPp]\.?\s*[Mm]\.?)?"
_CLOCK_RE = re.compile(rf"^\s*{_CLOCK}\s*$")
RANGE_RE = re.compile(rf"{_CLOCK}\s*(?:-|–|—|to|TO)\s*{_CLOCK}")

COURSE_RE = re.compile(r"\b([A-Z]{2,5})\s*-?\s*(\d{3,4}[A-Z]?)\b")
NOT_COURSE_PREFIXES = frozenset({"ROOM", "RM", "SEC", "LAB", "TEL", "ID"})

# Student IDs and phone-like numbers. Rows keep class data only (PRD 9, privacy).
_PERSONAL_ID_RE = re.compile(
    r"\b\d{2,4}[-/]\d{1,2}[-/]\d{2}[-/]\d{3,4}\b"  # 22-1-60-123
    r"|\b\d{2,3}[-/]\d{2}[-/]\d{3,5}\b"  # 221-15-4567
    r"|\b\d{2}-\d{5}-\d\b"  # 21-45678-1
    r"|\b01\d{3}[ -]?\d{6}\b"  # mobile number
    r"|\b\d{7,}\b"
)
_PERSONAL_LABEL_RE = re.compile(r"\b(?:NAME|STUDENT|ID|ROLL|PREPARED BY)\s*[:#]\s*[^|,;]+", re.IGNORECASE)


def parse_day(text: str) -> int | None:
    """Day name or prefix ("Sun", "Tues", "THURSDAY") to Mon=0 .. Sun=6."""
    key = re.sub(r"[^A-Z]", "", text.upper())
    if len(key) < 2:
        return None
    for index, name in enumerate(_FULL_DAYS):
        if name.startswith(key) and (len(key) >= 3 or key in ("TU", "TH", "SA", "SU")):
            return index
    return None


def parse_days(text: str) -> list[int | None]:
    """Every day a class meets, for a cell such as "Sun & Tue" or "SunTue".

    "Sun-Tue" can be two days or three. It gives one empty day per name.
    Letter codes ("ST", "MW") are not guessed: S is Sunday at one university and Saturday at
    the next. They give one empty day per letter, so the student picks each of them.
    """
    single = parse_day(text)
    if single is not None:
        return [single]
    parts = [p for p in _DAY_SEPARATOR.split(text.strip()) if p]
    days = [parse_day(p) for p in parts]
    if len(days) > 1 and None not in days:
        return list(dict.fromkeys(days))
    words = _DAY_WORD.findall(text.upper())
    if len(words) > 1:
        is_run = "".join(words) == text.upper().strip()
        return list(dict.fromkeys(parse_day(w) for w in words)) if is_run else [None] * len(words)
    letters = re.sub(r"[^A-Z]", "", text.upper())
    return [None] * (len(letters) if _DAY_LETTERS.fullmatch(letters) else 1)


def _to_minutes(hour_text: str, minute_text: str, meridiem: str | None) -> int | None:
    hour, minute = int(hour_text), int(minute_text)
    if minute > 59:
        return None
    if meridiem:
        if not 1 <= hour <= 12:
            return None
        is_pm = meridiem.strip().upper().startswith("P")
        hour = hour % 12 + (12 if is_pm else 0)
    elif hour > 23:
        return None
    elif 1 <= hour <= 6:
        hour += 12
    return hour * 60 + minute


def parse_time(text: str) -> int | None:
    match = _CLOCK_RE.match(text or "")
    if not match:
        return None
    return _to_minutes(*match.groups())


def parse_time_range(text: str) -> Span | None:
    match = RANGE_RE.search(text or "")
    if not match:
        return None
    h1, m1, mer1, h2, m2, mer2 = match.groups()
    start = _to_minutes(h1, m1, mer1)
    end = _to_minutes(h2, m2, mer2)
    if start is None or end is None:
        return None
    if start >= end and start >= NOON > end and not mer2:
        end += NOON  # "6:30-8:00": the start is in the evening, so the end is too
    if end - start > MAX_CLASS_MINUTES and mer2 and not mer1 and start < NOON:
        start += NOON  # "8:00-9:30 PM": the one PM is for both
    return (start, end) if start < end else None


def parse_start_end(start_text: str, end_text: str) -> Span | None:
    """A span from separate Start and End columns, read like "start - end"."""
    return parse_time_range(f"{start_text} - {end_text}")


def minutes_to_hhmm(minutes: int) -> str:
    return f"{minutes // 60:02d}:{minutes % 60:02d}"


def find_course(text: str) -> tuple[str, str] | None:
    """First course code in the text, as (normalized code, matched text)."""
    for match in COURSE_RE.finditer(text.upper()):
        if match.group(1) not in NOT_COURSE_PREFIXES:
            return match.group(1) + match.group(2), match.group(0)
    return None


def normalize_course_code(text: str) -> str | None:
    found = find_course(text or "")
    if found:
        return found[0]
    cleaned = re.sub(r"[^A-Z0-9]", "", (text or "").upper())
    return cleaned if 2 <= len(cleaned) <= 16 else None


def scrub_personal_data(text: str) -> str:
    without_labels = _PERSONAL_LABEL_RE.sub("[removed]", text)
    return _PERSONAL_ID_RE.sub("[removed]", without_labels)


def clean_cell(value: object) -> str:
    return " ".join(str(value).split()) if value is not None else ""

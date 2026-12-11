"""Shared domain vocabulary: roles, states and statuses used across the API."""

from __future__ import annotations

from enum import StrEnum


class Role(StrEnum):
    STUDENT = "student"
    MODERATOR = "moderator"
    ADMIN = "admin"


ROLE_RANK: dict[Role, int] = {Role.STUDENT: 0, Role.MODERATOR: 1, Role.ADMIN: 2}


class SemesterStatus(StrEnum):
    DRAFT = "draft"
    ACTIVE = "active"
    ARCHIVED = "archived"


class SessionStatus(StrEnum):
    PUBLISHED = "published"
    DISPUTED = "disputed"
    RETIRED = "retired"


# Sessions that still block a room. A disputed session keeps blocking until a
# moderator decides (PRD F3, merge and conflict rules).
ACTIVE_SESSION_STATUSES: tuple[str, ...] = (SessionStatus.PUBLISHED, SessionStatus.DISPUTED)


class SessionSource(StrEnum):
    MASTER = "master"
    UPLOAD = "upload"


class UploadStatus(StrEnum):
    PARSING = "parsing"
    PARSED = "parsed"  # waiting for the student to review rows
    FAILED = "failed"
    SUBMITTED = "submitted"  # waiting for a moderator
    APPROVED = "approved"
    AUTO_PUBLISHED = "auto_published"
    REJECTED = "rejected"


EDITABLE_UPLOAD_STATUSES: tuple[str, ...] = (UploadStatus.PARSED,)
FINAL_UPLOAD_STATUSES: tuple[str, ...] = (
    UploadStatus.APPROVED,
    UploadStatus.AUTO_PUBLISHED,
    UploadStatus.REJECTED,
    UploadStatus.FAILED,
)


class RowIssue(StrEnum):
    MISSING_FIELD = "missing_field"
    INVALID_DAY = "invalid_day"
    INVALID_TIME = "invalid_time"
    UNMATCHED_ROOM = "unmatched_room"
    AMBIGUOUS_ROOM = "ambiguous_room"  # fits several rooms: mapped_fields["room_candidates"]
    ROOM_INFERRED = "room_inferred"  # fits several rooms, settled by the section's department
    OUTSIDE_HOURS = "outside_hours"  # usually AM and PM mixed up: "7:00" read as morning
    OTHER_SECTION = "other_section"  # the routine names another section than the upload
    CONFLICT = "conflict"
    CONFLICT_REJECTED = "conflict_rejected"
    SUPERSEDED = "superseded"  # was a conflict; the section has handed in a newer routine since


# Issues that stop a student from submitting. Conflicts appear only after review; an inferred
# room, an odd hour or another section's name only ask for a second look.
BLOCKING_ROW_ISSUES: tuple[str, ...] = (
    RowIssue.MISSING_FIELD,
    RowIssue.INVALID_DAY,
    RowIssue.INVALID_TIME,
    RowIssue.UNMATCHED_ROOM,
    RowIssue.AMBIGUOUS_ROOM,
)


class OverrideKind(StrEnum):
    CLOSURE = "closure"
    MAKEUP = "makeup"
    BOOKING = "booking"
    CANCELLATION = "cancellation"


class ReportStatus(StrEnum):
    OPEN = "open"
    RESOLVED = "resolved"
    DISMISSED = "dismissed"


class RoomState(StrEnum):
    OCCUPIED = "occupied"
    FREE = "free"
    PROBABLY_FREE = "probably_free"
    UNKNOWN = "unknown"
    CLOSED = "closed"


WEEKDAY_NAMES: tuple[str, ...] = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")

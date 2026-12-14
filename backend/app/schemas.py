"""Request and response models. Request, update and response shapes stay separate."""

from __future__ import annotations

from datetime import date, datetime, time
from typing import Annotated, Any, ClassVar, Literal, Self

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    PlainSerializer,
    StringConstraints,
    field_validator,
    model_validator,
)

from app.domain import OverrideKind, ReportStatus, Role, RoomState, SemesterStatus

HHMM = Annotated[time, PlainSerializer(lambda v: v.strftime("%H:%M"), return_type=str)]
UTCDateTime = Annotated[
    datetime, PlainSerializer(lambda v: v.isoformat(timespec="seconds") + "Z", return_type=str)
]
ShortText = Annotated[str, Field(min_length=1, max_length=64)]
# For String(32) columns: Postgres rejects longer values, SQLite would silently keep them.
Code = Annotated[str, Field(min_length=1, max_length=32)]
SAME_SITE_OR_HTTPS = ("https://", "/")


class ORM(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class NoNulls(BaseModel):
    """For updates: every field is optional, but a field that is sent must have a value,
    unless the subclass lists it as nullable."""

    _nullable: ClassVar[frozenset[str]] = frozenset()

    @model_validator(mode="after")
    def _no_nulls(self) -> Self:
        nulls = sorted(f for f in self.model_fields_set - self._nullable if getattr(self, f) is None)
        if nulls:
            raise ValueError(f"These fields cannot be empty: {', '.join(nulls)}")
        return self


# ------------------------------------------------------------------ campus tree


class RoomOut(ORM):
    id: int
    floor_id: int
    building_id: int
    code: str
    type: str
    capacity: int | None
    mesh_name: str
    layout: dict[str, Any] | None


class FloorOut(ORM):
    id: int
    level: int
    name: str | None
    rooms: list[RoomOut]


class BuildingOut(ORM):
    id: int
    code: str
    name: str
    model_url: str | None
    footprint: dict[str, Any] | None
    is_placeholder: bool
    departments: list[str] = Field(validation_alias="department_codes")
    floors: list[FloorOut]


class Landmark(BaseModel):
    """A place named on the map, in metres: x east, y up, z south."""

    name: Annotated[str, Field(min_length=1, max_length=64)]
    x: float
    y: float
    z: float


class CampusPlace(BaseModel):
    """A place inside a building, listed beside the map."""

    name: Annotated[str, Field(min_length=1, max_length=64)]
    category: Annotated[str, Field(min_length=1, max_length=32)]
    building: Code
    level: int = 0


class TourStop(BaseModel):
    """A spot on the campus with photos taken there. x east, y eye height, z south, in metres."""

    name: Annotated[str, Field(min_length=1, max_length=64)]
    area: Annotated[str, Field(min_length=1, max_length=64)]
    building: Code | None = None
    level: int = 0
    x: float
    y: float
    z: float
    look: tuple[float, float, float]
    photos: Annotated[list[Annotated[str, Field(max_length=500, pattern=r"^(https://|/[^/])")]], Field(min_length=1)]
    captions: dict[str, Annotated[str, Field(min_length=1, max_length=200)]] = {}  # by photo: what it shows

    @model_validator(mode="after")
    def _captions_have_photos(self) -> Self:
        unknown = sorted(set(self.captions) - set(self.photos))
        if unknown:
            raise ValueError(f"{self.name} has captions for photos it does not have: {', '.join(unknown)}")
        return self


class CampusWalk(BaseModel):
    """Walking through the campus in 3D."""

    url: Annotated[str, Field(max_length=500, pattern=r"^(https://|/[^/])")]  # where one can walk: frontend walkGrid.ts
    start: Annotated[str, Field(min_length=1, max_length=64)]  # the tour stop where a walk begins


class CampusSite(BaseModel):
    """The grounds around the buildings."""

    model_url: Annotated[str, Field(max_length=500, pattern=r"^(https://|/[^/])")]
    note: Annotated[str, Field(max_length=200)] | None = None  # shown on the map, e.g. that it is a draft
    view: tuple[float, float, float] | None = None  # from the campus toward the camera: x east, y up, z south
    title: Annotated[str, Field(max_length=120)] | None = None  # the university's name
    photo: Annotated[str, Field(max_length=500, pattern=r"^(https://|/[^/])")] | None = None
    attribution: Annotated[str, Field(max_length=120)] | None = None  # whose map data the model uses
    landmarks: list[Landmark] = []
    places: list[CampusPlace] = []
    tour: list[TourStop] = []
    walk: CampusWalk | None = None

    @model_validator(mode="after")
    def _walk_starts_on_the_tour(self) -> Self:
        if self.walk and self.walk.start not in {stop.name for stop in self.tour}:
            raise ValueError(f"The walk starts at {self.walk.start}, which is not a stop of the tour")
        return self


class CampusOut(ORM):
    id: int
    slug: str
    name: str
    calendar: str
    site: CampusSite | None
    buildings: list[BuildingOut]


# ------------------------------------------------------------------ semesters


class HolidayOut(ORM):
    id: int
    on_date: date
    name: str


class SemesterOut(ORM):
    id: int
    calendar: str
    name: str
    starts_on: date
    ends_on: date
    status: SemesterStatus
    weekend_days: list[int] = Field(validation_alias="weekend_day_list")
    opens_at: HHMM
    closes_at: HHMM
    has_master_routine: bool
    holidays: list[HolidayOut]


class SemesterIn(BaseModel):
    calendar: ShortText = "default"
    name: ShortText
    starts_on: date
    ends_on: date
    weekend_days: list[Annotated[int, Field(ge=0, le=6)]] = [4, 5]
    opens_at: time = time(8, 0)
    closes_at: time = time(18, 0)

    @model_validator(mode="after")
    def _check(self) -> SemesterIn:
        if self.ends_on < self.starts_on:
            raise ValueError("ends_on must be on or after starts_on")
        if self.closes_at <= self.opens_at:
            raise ValueError("closes_at must be after opens_at")
        return self


class SemesterPatch(NoNulls):
    name: ShortText | None = None
    starts_on: date | None = None
    ends_on: date | None = None
    weekend_days: list[Annotated[int, Field(ge=0, le=6)]] | None = None
    opens_at: time | None = None
    closes_at: time | None = None
    status: SemesterStatus | None = None


class HolidayIn(BaseModel):
    on_date: date
    name: Annotated[str, Field(min_length=1, max_length=120)]


# ------------------------------------------------------------------ availability


class BlockOut(BaseModel):
    start: str
    end: str
    kind: str
    course_code: str | None = None
    teacher: str | None = None
    session_id: int | None = None
    override_id: int | None = None
    disputed: bool = False
    cancelled: bool = False
    note: str | None = None


class RoomStatusOut(BaseModel):
    room_id: int
    mesh_name: str
    state: RoomState
    until: str | None
    current: BlockOut | None
    next: BlockOut | None
    disputed: bool
    reason: str | None


class CoverageOut(BaseModel):
    building_id: int
    published: int
    expected: int
    ratio: float | None
    confident: bool


class SemesterRef(ORM):
    id: int
    name: str
    status: SemesterStatus
    starts_on: date
    ends_on: date
    has_master_routine: bool


class AvailabilityOut(BaseModel):
    campus: str
    at: datetime
    semester: SemesterRef | None
    rooms: list[RoomStatusOut]
    counts: dict[str, int]
    coverage: list[CoverageOut]


class ScheduleOut(BaseModel):
    room_id: int
    on_date: date
    semester: SemesterRef | None
    closed_reason: str | None
    opens_at: str | None
    closes_at: str | None
    blocks: list[BlockOut]


# ------------------------------------------------------------------ uploads


class RowFields(BaseModel):
    weekday: int | None = Field(None, ge=0, le=6)
    start: str | None = Field(None, max_length=5)
    end: str | None = Field(None, max_length=5)
    course_code: str | None = Field(None, max_length=32)
    section: str | None = Field(None, max_length=32)
    room_text: str | None = Field(None, max_length=64)
    room_id: int | None = None
    teacher: str | None = Field(None, max_length=120)


class RowFieldsOut(RowFields):
    room_candidates: list[int] = []  # the choices for an ambiguous room


class RowEdit(RowFields):
    id: int | None = None


class RowsPatch(BaseModel):
    rows: list[RowEdit] = Field(max_length=300)
    submit: bool = False


class ParsedRowOut(ORM):
    id: int
    row_index: int
    raw_text: str
    fields: RowFieldsOut = Field(validation_alias="mapped_fields")
    session_id: int | None
    issue: str | None


class SectionOut(ORM):
    id: int
    department: str
    batch: str
    label: str
    is_expected: bool


class SectionListed(BaseModel):
    id: int
    department: str
    batch: str
    label: str
    classes: int  # published classes a week; 0: nobody has uploaded this routine


class SectionListOut(BaseModel):
    semester: SemesterRef | None  # None: no semester is running
    sections: list[SectionListed]


class RoutineClassOut(BlockOut):
    room_id: int
    room_closed: bool  # a closure covers the room during the class


class RoutineDayOut(BaseModel):
    on_date: date
    closed_reason: str | None
    classes: list[RoutineClassOut]


class RoutineOut(BaseModel):
    section: SectionOut
    semester: SemesterRef
    days: list[RoutineDayOut]


class SessionOut(ORM):
    id: int
    room_id: int
    weekday: int
    start_time: HHMM
    end_time: HHMM
    course_code: str
    teacher: str | None
    status: str
    confirmations: int
    source: str


class RoutineChangeOut(ORM):
    """What approving an upload does to the section's published routine."""

    current: int
    removed: list[SessionOut]
    open_conflicts: int


class UploadOut(ORM):
    id: int
    status: str
    semester_id: int
    section: SectionOut | None
    error: str | None
    created_at: UTCDateTime
    reviewed_at: UTCDateTime | None
    review_note: str | None
    has_file: bool = False
    uploader_email: str | None = None  # moderators only
    # Moderators only: the sections whose published classes this routine repeats, when none
    # of them is published for the claimed section.
    copied_from: list[SectionOut] = []
    change: RoutineChangeOut | None = None  # moderators only, while the upload waits for review
    rows: list[ParsedRowOut] = []


class UploadSummary(ORM):
    id: int
    status: str
    semester_id: int
    section: SectionOut | None
    created_at: UTCDateTime
    row_count: int = 0
    issue_count: int = 0


class ManualUploadIn(BaseModel):
    semester_id: int | None = None
    department: Code
    batch: Annotated[str, Field(max_length=32)] = ""
    section_label: Code


class ReviewIn(BaseModel):
    action: Literal["approve", "reject"]
    note: Annotated[str, Field(max_length=500)] | None = None
    removes: int | None = None  # how many published classes the moderator saw go


class ReviewOut(BaseModel):
    status: str
    counts: dict[str, int] = {}


# ------------------------------------------------------------------ moderation


class ConflictOut(BaseModel):
    row: ParsedRowOut
    upload_id: int
    section: SectionOut | None
    existing: list[SessionOut]  # every class in its way


class ConflictResolveIn(BaseModel):
    action: Literal["keep_existing", "use_new"]


class OverrideIn(BaseModel):
    room_id: int
    on_date: date
    kind: OverrideKind
    start_time: time | None = None
    end_time: time | None = None
    session_id: int | None = None
    course_code: Annotated[str, Field(max_length=32)] | None = None
    note: Annotated[str, Field(max_length=200)] | None = None

    @model_validator(mode="after")
    def _check(self) -> OverrideIn:
        if self.kind == OverrideKind.CANCELLATION and self.session_id is None:
            raise ValueError("A cancellation needs the class (session_id) it cancels")
        if self.kind in (OverrideKind.MAKEUP, OverrideKind.BOOKING):
            if self.start_time is None or self.end_time is None:
                raise ValueError("Makeup classes and bookings need a start and end time")
        if (self.start_time is None) != (self.end_time is None):
            raise ValueError("Give both start_time and end_time, or neither for the whole day")
        if self.start_time and self.end_time and self.start_time >= self.end_time:
            raise ValueError("end_time must be after start_time")
        return self


class OverrideOut(ORM):
    id: int
    room_id: int
    session_id: int | None
    on_date: date
    start_time: HHMM | None
    end_time: HHMM | None
    kind: OverrideKind
    course_code: str | None
    note: str | None


class ReportIn(BaseModel):
    room_id: int
    note: Annotated[str, Field(min_length=3, max_length=500)]


class ReportOut(ORM):
    id: int
    room_id: int
    note: str
    status: ReportStatus
    created_at: UTCDateTime


class ReportPatch(BaseModel):
    status: ReportStatus


# ------------------------------------------------------------------ admin


Slug = Annotated[str, StringConstraints(strip_whitespace=True, to_lower=True, pattern=r"^[A-Za-z0-9-]{1,32}$")]
Metres = Annotated[float, Field(ge=-5000, le=5000, allow_inf_nan=False)]
Length = Annotated[float, Field(gt=0, le=1000, allow_inf_nan=False)]
Name = Annotated[str, Field(min_length=1, max_length=120)]
FloorCount = Annotated[int, Field(ge=1, le=40)]


def _safe_model_url(value: str | None) -> str | None:
    # Every visitor's browser loads this file: only HTTPS or a path on this site.
    if value is not None and (value.startswith("//") or not value.startswith(SAME_SITE_OR_HTTPS)):
        raise ValueError("model_url must start with https:// or /")
    return value


ModelUrl = Annotated[str, Field(max_length=500), AfterValidator(_safe_model_url)]


class LayoutIn(BaseModel):
    """A room's rectangle inside its building, in metres. x and z are its centre."""

    x: Metres
    z: Metres
    w: Length
    d: Length


class FootprintIn(LayoutIn):
    """A building's rectangle on the campus. rotation is in degrees; base is how high its ground floor stands, in metres."""

    rotation: Annotated[float, Field(ge=-360, le=360, allow_inf_nan=False)] = 0
    base: Annotated[float, Field(ge=-50, le=100, allow_inf_nan=False)] = 0


class CampusIn(BaseModel):
    slug: Slug
    name: Name
    calendar: ShortText = "default"


class CampusPatch(NoNulls):
    name: Name | None = None
    calendar: ShortText | None = None


class BuildingIn(BaseModel):
    campus_id: int
    code: Code
    name: Name
    model_url: ModelUrl | None = None
    footprint: FootprintIn | None = None
    departments: list[Code] = []
    floors: FloorCount = 1


class BuildingPatch(NoNulls):
    _nullable: ClassVar[frozenset[str]] = frozenset({"model_url", "footprint"})

    name: Name | None = None
    model_url: ModelUrl | None = None
    footprint: FootprintIn | None = None
    departments: list[Code] | None = None
    floors: FloorCount | None = None


class RoomIn(BaseModel):
    floor_id: int
    code: Code
    type: Code = "classroom"
    capacity: Annotated[int, Field(ge=0, le=2000)] | None = None
    mesh_name: ShortText | None = None
    layout: LayoutIn | None = None


class RoomPatch(NoNulls):
    _nullable: ClassVar[frozenset[str]] = frozenset({"capacity", "layout"})

    code: Code | None = None
    type: Code | None = None
    capacity: Annotated[int, Field(ge=0, le=2000)] | None = None
    mesh_name: ShortText | None = None
    layout: LayoutIn | None = None


class AliasIn(BaseModel):
    campus_id: int
    alias: ShortText
    room_id: int


class AliasOut(ORM):
    campus_id: int
    alias: str
    room_id: int


class SectionCoverageOut(BaseModel):
    id: int
    department: str
    batch: str
    label: str
    published: bool
    classes: int
    thin: bool  # has classes, but too few to count as published


class BuildingCoverageOut(BaseModel):
    building_id: int
    building: str
    campus: str
    departments: list[str]
    published: int
    expected: int
    ratio: float | None
    confident: bool
    has_classes: bool  # without any, its rooms are "unknown"
    missing_departments: list[str]  # no expected sections entered yet, so no ratio


class CoverageReportOut(BaseModel):
    semester_id: int
    has_master_routine: bool
    threshold: float
    min_section_classes: int
    buildings: list[BuildingCoverageOut]
    sections: list[SectionCoverageOut]


class ImportOut(BaseModel):
    counts: dict[str, int]


class AuditOut(ORM):
    id: int
    actor_id: int | None
    actor_email: str | None
    action: str
    target: str
    detail: dict[str, Any] | None
    at: UTCDateTime


class UserOut(ORM):
    id: int
    email: str
    role: Role
    created_at: UTCDateTime


class UserRolePatch(BaseModel):
    role: Role


class MeOut(BaseModel):
    id: int
    email: str
    role: Role


class DevLoginIn(BaseModel):
    email: Annotated[str, Field(min_length=3, max_length=254)]

    @field_validator("email")
    @classmethod
    def _email(cls, value: str) -> str:
        value = value.strip().lower()
        local, _, domain = value.partition("@")
        if not local or "." not in domain:
            raise ValueError("Enter a valid email address")
        return value


class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in: int

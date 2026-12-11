"""ORM models. Mirrors the PRD data model, plus the few columns the rules need.

Additions to the PRD model, each for a stated rule:
- campus.slug, campus.calendar: campus switcher and per-calendar semesters (F4).
- building.code, building.footprint, room.layout: stable keys and a procedural
  low-poly fallback until Blender models exist (section 10).
- building_department: coverage is counted over departments that use a building (4).
- campus.site: the 3D model of the grounds around the buildings, and its labelled places (10).
- building.is_placeholder: made-up campus data is labelled, so it never passes for real (0).
- room.building_id: makes "mesh_name UNIQUE per building" a real constraint.
- semester.weekend_days/opens_at/closes_at/has_master_routine, holiday: F2 and 4.
- section.is_expected: expected sections entered by admin vs sections seen in uploads (F5).
- class_session.confirmations/source: merge rules (F3) and master import.

Timestamps are naive UTC so SQLite and PostgreSQL behave the same.
"""

from __future__ import annotations

from datetime import UTC, date, datetime, time
from typing import Any

from sqlalchemy import (
    JSON,
    Boolean,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    Time,
    UniqueConstraint,
    false,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base
from app.domain import (
    ReportStatus,
    Role,
    SemesterStatus,
    SessionSource,
    SessionStatus,
    UploadStatus,
)


def utcnow() -> datetime:
    return datetime.now(UTC).replace(tzinfo=None)


class Campus(Base):
    __tablename__ = "campus"

    id: Mapped[int] = mapped_column(primary_key=True)
    slug: Mapped[str] = mapped_column(String(32), unique=True)
    name: Mapped[str] = mapped_column(String(120))
    calendar: Mapped[str] = mapped_column(String(64), default="default")
    site: Mapped[dict[str, Any] | None] = mapped_column(JSON, default=None)

    buildings: Mapped[list[Building]] = relationship(
        back_populates="campus", order_by="Building.code", cascade="all, delete-orphan"
    )


class Building(Base):
    __tablename__ = "building"
    __table_args__ = (UniqueConstraint("campus_id", "code"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    campus_id: Mapped[int] = mapped_column(ForeignKey("campus.id", ondelete="CASCADE"))
    code: Mapped[str] = mapped_column(String(32))
    name: Mapped[str] = mapped_column(String(120))
    model_url: Mapped[str | None] = mapped_column(String(500), default=None)
    footprint: Mapped[dict[str, Any] | None] = mapped_column(JSON, default=None)
    # Set by app.seed only: the building, its rooms and their classes are made up.
    is_placeholder: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())

    campus: Mapped[Campus] = relationship(back_populates="buildings")
    floors: Mapped[list[Floor]] = relationship(
        back_populates="building", order_by="Floor.level", cascade="all, delete-orphan"
    )
    departments: Mapped[list[BuildingDepartment]] = relationship(
        cascade="all, delete-orphan", order_by="BuildingDepartment.department"
    )

    @property
    def department_codes(self) -> list[str]:
        return [d.department for d in self.departments]


class BuildingDepartment(Base):
    __tablename__ = "building_department"

    building_id: Mapped[int] = mapped_column(
        ForeignKey("building.id", ondelete="CASCADE"), primary_key=True
    )
    department: Mapped[str] = mapped_column(String(32), primary_key=True)


class Floor(Base):
    __tablename__ = "floor"
    __table_args__ = (UniqueConstraint("building_id", "level"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    building_id: Mapped[int] = mapped_column(ForeignKey("building.id", ondelete="CASCADE"))
    level: Mapped[int] = mapped_column(Integer)
    name: Mapped[str | None] = mapped_column(String(64), default=None)

    building: Mapped[Building] = relationship(back_populates="floors")
    rooms: Mapped[list[Room]] = relationship(
        back_populates="floor", order_by="Room.code", cascade="all, delete-orphan"
    )


class Room(Base):
    __tablename__ = "room"
    __table_args__ = (
        UniqueConstraint("building_id", "mesh_name"),
        UniqueConstraint("building_id", "code"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    floor_id: Mapped[int] = mapped_column(ForeignKey("floor.id", ondelete="CASCADE"))
    building_id: Mapped[int] = mapped_column(ForeignKey("building.id", ondelete="CASCADE"))
    code: Mapped[str] = mapped_column(String(32))
    type: Mapped[str] = mapped_column(String(32), default="classroom")
    capacity: Mapped[int | None] = mapped_column(Integer, default=None)
    mesh_name: Mapped[str] = mapped_column(String(64))
    layout: Mapped[dict[str, Any] | None] = mapped_column(JSON, default=None)

    floor: Mapped[Floor] = relationship(back_populates="rooms")
    building: Mapped[Building] = relationship()


class RoomAlias(Base):
    __tablename__ = "room_alias"

    campus_id: Mapped[int] = mapped_column(
        ForeignKey("campus.id", ondelete="CASCADE"), primary_key=True
    )
    alias: Mapped[str] = mapped_column(String(64), primary_key=True)  # normalized
    room_id: Mapped[int] = mapped_column(ForeignKey("room.id", ondelete="CASCADE"))


class Semester(Base):
    __tablename__ = "semester"

    id: Mapped[int] = mapped_column(primary_key=True)
    calendar: Mapped[str] = mapped_column(String(64), index=True)
    name: Mapped[str] = mapped_column(String(64))
    starts_on: Mapped[date] = mapped_column(Date)
    ends_on: Mapped[date] = mapped_column(Date)
    status: Mapped[str] = mapped_column(String(16), default=SemesterStatus.DRAFT)
    weekend_days: Mapped[str] = mapped_column(String(32), default="4,5")  # Mon=0 .. Sun=6
    opens_at: Mapped[time] = mapped_column(Time, default=time(8, 0))
    closes_at: Mapped[time] = mapped_column(Time, default=time(18, 0))
    has_master_routine: Mapped[bool] = mapped_column(Boolean, default=False)

    holidays: Mapped[list[Holiday]] = relationship(
        order_by="Holiday.on_date", cascade="all, delete-orphan"
    )

    @property
    def weekend_day_list(self) -> list[int]:
        return sorted({int(d) for d in self.weekend_days.split(",") if d.strip()})


class Holiday(Base):
    __tablename__ = "holiday"
    __table_args__ = (UniqueConstraint("semester_id", "date"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    semester_id: Mapped[int] = mapped_column(ForeignKey("semester.id", ondelete="CASCADE"))
    on_date: Mapped[date] = mapped_column("date", Date)
    name: Mapped[str] = mapped_column(String(120))


class Section(Base):
    __tablename__ = "section"
    __table_args__ = (UniqueConstraint("semester_id", "department", "batch", "label"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    semester_id: Mapped[int] = mapped_column(ForeignKey("semester.id", ondelete="CASCADE"))
    department: Mapped[str] = mapped_column(String(32))
    batch: Mapped[str] = mapped_column(String(32), default="")
    label: Mapped[str] = mapped_column(String(32))
    is_expected: Mapped[bool] = mapped_column(Boolean, default=True)


class SessionSection(Base):
    __tablename__ = "session_section"

    session_id: Mapped[int] = mapped_column(
        ForeignKey("class_session.id", ondelete="CASCADE"), primary_key=True
    )
    section_id: Mapped[int] = mapped_column(
        ForeignKey("section.id", ondelete="CASCADE"), primary_key=True
    )


class ClassSession(Base):
    __tablename__ = "class_session"
    __table_args__ = (Index("ix_session_lookup", "semester_id", "room_id", "weekday"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    semester_id: Mapped[int] = mapped_column(ForeignKey("semester.id", ondelete="CASCADE"))
    room_id: Mapped[int] = mapped_column(ForeignKey("room.id", ondelete="CASCADE"))
    weekday: Mapped[int] = mapped_column(Integer)  # Mon=0 .. Sun=6
    start_time: Mapped[time] = mapped_column(Time)
    end_time: Mapped[time] = mapped_column(Time)
    course_code: Mapped[str] = mapped_column(String(32))
    teacher: Mapped[str | None] = mapped_column(String(120), default=None)
    status: Mapped[str] = mapped_column(String(16), default=SessionStatus.PUBLISHED)
    confirmations: Mapped[int] = mapped_column(Integer, default=1)
    source: Mapped[str] = mapped_column(String(16), default=SessionSource.UPLOAD)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

    sections: Mapped[list[Section]] = relationship(secondary="session_section")


class User(Base):
    __tablename__ = "app_user"

    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(254), unique=True)
    role: Mapped[str] = mapped_column(String(16), default=Role.STUDENT)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class Upload(Base):
    __tablename__ = "upload"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("app_user.id", ondelete="CASCADE"))
    semester_id: Mapped[int] = mapped_column(ForeignKey("semester.id", ondelete="CASCADE"))
    section_id: Mapped[int | None] = mapped_column(
        ForeignKey("section.id", ondelete="SET NULL"), default=None
    )
    file_hash: Mapped[str | None] = mapped_column(String(64), index=True, default=None)
    file_path: Mapped[str | None] = mapped_column(String(500), default=None)
    status: Mapped[str] = mapped_column(String(16), default=UploadStatus.PARSING, index=True)
    error: Mapped[str | None] = mapped_column(String(500), default=None)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)
    reviewed_by: Mapped[int | None] = mapped_column(
        ForeignKey("app_user.id", ondelete="SET NULL"), default=None
    )
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime, default=None)
    review_note: Mapped[str | None] = mapped_column(String(500), default=None)

    user: Mapped[User] = relationship(foreign_keys=[user_id])
    section: Mapped[Section | None] = relationship()
    rows: Mapped[list[ParsedRow]] = relationship(
        back_populates="upload", order_by="ParsedRow.row_index", cascade="all, delete-orphan"
    )


class ParsedRow(Base):
    __tablename__ = "parsed_row"

    id: Mapped[int] = mapped_column(primary_key=True)
    upload_id: Mapped[int] = mapped_column(ForeignKey("upload.id", ondelete="CASCADE"))
    row_index: Mapped[int] = mapped_column(Integer)
    raw_text: Mapped[str] = mapped_column(Text, default="")
    mapped_fields: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    session_id: Mapped[int | None] = mapped_column(
        ForeignKey("class_session.id", ondelete="SET NULL"), default=None
    )
    issue: Mapped[str | None] = mapped_column(String(32), default=None, index=True)

    upload: Mapped[Upload] = relationship(back_populates="rows")


class Override(Base):
    __tablename__ = "room_override"
    __table_args__ = (Index("ix_override_day", "date", "room_id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    room_id: Mapped[int] = mapped_column(ForeignKey("room.id", ondelete="CASCADE"))
    session_id: Mapped[int | None] = mapped_column(
        ForeignKey("class_session.id", ondelete="CASCADE"), default=None
    )
    on_date: Mapped[date] = mapped_column("date", Date)
    start_time: Mapped[time | None] = mapped_column(Time, default=None)
    end_time: Mapped[time | None] = mapped_column(Time, default=None)
    kind: Mapped[str] = mapped_column(String(16))
    course_code: Mapped[str | None] = mapped_column(String(32), default=None)
    note: Mapped[str | None] = mapped_column(String(200), default=None)
    created_by: Mapped[int | None] = mapped_column(
        ForeignKey("app_user.id", ondelete="SET NULL"), default=None
    )
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class Report(Base):
    __tablename__ = "report"

    id: Mapped[int] = mapped_column(primary_key=True)
    room_id: Mapped[int] = mapped_column(ForeignKey("room.id", ondelete="CASCADE"))
    user_id: Mapped[int] = mapped_column(ForeignKey("app_user.id", ondelete="CASCADE"))
    note: Mapped[str] = mapped_column(String(500))
    status: Mapped[str] = mapped_column(String(16), default=ReportStatus.OPEN, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class AuditLog(Base):
    __tablename__ = "audit_log"

    id: Mapped[int] = mapped_column(primary_key=True)
    actor_id: Mapped[int | None] = mapped_column(
        ForeignKey("app_user.id", ondelete="SET NULL"), default=None
    )
    action: Mapped[str] = mapped_column(String(64))
    target: Mapped[str] = mapped_column(String(128))
    detail: Mapped[dict[str, Any] | None] = mapped_column(JSON, default=None)
    at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)

    actor: Mapped[User | None] = relationship()

    @property
    def actor_email(self) -> str | None:
        return self.actor.email if self.actor else None

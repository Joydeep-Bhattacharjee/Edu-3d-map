"""Admin endpoints (PRD F4, F5): semesters, imports, coverage dashboard, audit log and roles.
Campuses, buildings and rooms are in campus_data.py."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, File, Form, Query, Response, UploadFile
from sqlalchemy import select
from sqlalchemy.orm import joinedload

from app.deps import AdminDep, DbDep, SettingsDep
from app.errors import AppError, not_found
from app.models import (
    AuditLog,
    Campus,
    Holiday,
    Semester,
    User,
)
from app.schemas import (
    AuditOut,
    BuildingCoverageOut,
    CoverageReportOut,
    HolidayIn,
    ImportOut,
    SectionCoverageOut,
    SemesterIn,
    SemesterOut,
    SemesterPatch,
    UserOut,
    UserRolePatch,
)
from app.services import audit
from app.services.coverage import buildings_with_classes, coverage_by_building, is_confident, section_coverage
from app.services.master_import import import_expected_sections, import_master_routine
from app.services.semesters import change_status, encode_weekend_days, ensure_dates_free

router = APIRouter(prefix="/admin", tags=["admin"])

MAX_CSV_BYTES = 2 * 1024 * 1024


def _semester(db: DbDep, semester_id: int) -> Semester:
    semester = db.get(Semester, semester_id)
    if semester is None:
        raise not_found("Semester")
    return semester


def _read_csv(file: UploadFile) -> str:
    data = file.file.read(MAX_CSV_BYTES + 1)
    if len(data) > MAX_CSV_BYTES:
        raise AppError(413, "file_too_large", "The CSV must be 2 MB or smaller")
    try:
        return data.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise AppError(422, "import_invalid", "Save the CSV as UTF-8") from exc


# ------------------------------------------------------------------ semesters


@router.post("/semesters", response_model=SemesterOut, status_code=201)
def create_semester(body: SemesterIn, db: DbDep, admin: AdminDep) -> Semester:
    semester = Semester(
        calendar=body.calendar,
        name=body.name,
        starts_on=body.starts_on,
        ends_on=body.ends_on,
        weekend_days=encode_weekend_days(body.weekend_days),
        opens_at=body.opens_at,
        closes_at=body.closes_at,
    )
    db.add(semester)
    db.flush()
    audit.record(db, admin, "semester.create", f"semester:{semester.id}", {"name": body.name})
    db.commit()
    return semester


@router.patch("/semesters/{semester_id}", response_model=SemesterOut)
def update_semester(semester_id: int, body: SemesterPatch, db: DbDep, admin: AdminDep) -> Semester:
    semester = _semester(db, semester_id)
    changes = body.model_dump(exclude_unset=True, exclude={"status"})
    if "weekend_days" in changes:
        changes["weekend_days"] = encode_weekend_days(changes["weekend_days"] or [])
    for field, value in changes.items():
        setattr(semester, field, value)
    if semester.ends_on < semester.starts_on or semester.closes_at <= semester.opens_at:
        raise AppError(422, "invalid_semester", "Check the dates and opening hours")
    if {"starts_on", "ends_on"} & changes.keys():
        ensure_dates_free(db, semester)
    if changes:
        audit.record(db, admin, "semester.update", f"semester:{semester.id}", {"fields": sorted(changes)})
    if body.status is not None:
        change_status(db, semester, body.status, admin)
    db.commit()
    return semester


@router.post("/semesters/{semester_id}/holidays", response_model=SemesterOut, status_code=201)
def add_holiday(semester_id: int, body: HolidayIn, db: DbDep, admin: AdminDep) -> Semester:
    semester = _semester(db, semester_id)
    if any(h.on_date == body.on_date for h in semester.holidays):
        raise AppError(409, "duplicate", "That date is already a holiday")
    semester.holidays.append(Holiday(on_date=body.on_date, name=body.name))
    audit.record(db, admin, "holiday.add", f"semester:{semester.id}", {"date": body.on_date.isoformat()})
    db.commit()
    return semester


@router.delete("/semesters/{semester_id}/holidays/{holiday_id}", status_code=204)
def remove_holiday(semester_id: int, holiday_id: int, db: DbDep, admin: AdminDep) -> Response:
    holiday = db.get(Holiday, holiday_id)
    if holiday is None or holiday.semester_id != semester_id:
        raise not_found("Holiday")
    db.delete(holiday)
    audit.record(db, admin, "holiday.remove", f"semester:{semester_id}", {"holiday": holiday_id})
    db.commit()
    return Response(status_code=204)


@router.post("/semesters/{semester_id}/sections", response_model=ImportOut)
def import_sections(
    semester_id: int, db: DbDep, admin: AdminDep, file: Annotated[UploadFile, File()]
) -> ImportOut:
    counts = import_expected_sections(db, _semester(db, semester_id), _read_csv(file), admin)
    db.commit()
    return ImportOut(counts=counts)


@router.post("/import", response_model=ImportOut)
def import_master(
    db: DbDep,
    admin: AdminDep,
    semester_id: Annotated[int, Form()],
    file: Annotated[UploadFile, File()],
) -> ImportOut:
    counts = import_master_routine(db, _semester(db, semester_id), _read_csv(file), admin)
    db.commit()
    return ImportOut(counts=counts)


@router.get("/coverage", response_model=CoverageReportOut)
def coverage_report(semester_id: int, db: DbDep, settings: SettingsDep, _admin: AdminDep) -> CoverageReportOut:
    semester = _semester(db, semester_id)
    campuses = db.scalars(select(Campus).where(Campus.calendar == semester.calendar)).all()
    buildings = [b for c in campuses for b in c.buildings]
    sections = section_coverage(db, semester.id, settings.min_section_classes)
    coverage = coverage_by_building(db, semester.id, buildings, sections)
    with_classes = buildings_with_classes(db, semester.id, [b.id for b in buildings])
    return CoverageReportOut(
        semester_id=semester.id,
        has_master_routine=semester.has_master_routine,
        threshold=settings.coverage_threshold,
        min_section_classes=settings.min_section_classes,
        buildings=[
            BuildingCoverageOut(
                building_id=b.id,
                building=b.name,
                campus=b.campus.name,
                departments=b.department_codes,
                published=coverage[b.id].published,
                expected=coverage[b.id].expected,
                ratio=coverage[b.id].ratio,
                confident=is_confident(b.id in with_classes, coverage[b.id], settings.coverage_threshold),
                has_classes=b.id in with_classes,
                missing_departments=list(coverage[b.id].missing_departments),
            )
            for b in buildings
        ],
        sections=[
            SectionCoverageOut(
                id=s.section.id,
                department=s.section.department,
                batch=s.section.batch,
                label=s.section.label,
                published=s.published,
                classes=s.classes,
                thin=s.thin,
            )
            for s in sections
        ],
    )


# ------------------------------------------------------------------ audit and users


@router.get("/audit", response_model=list[AuditOut])
def audit_log(db: DbDep, _admin: AdminDep, limit: Annotated[int, Query(ge=1, le=500)] = 100) -> list[AuditLog]:
    query = select(AuditLog).options(joinedload(AuditLog.actor)).order_by(AuditLog.id.desc()).limit(limit)
    return list(db.scalars(query))


@router.get("/users", response_model=list[UserOut])
def list_users(db: DbDep, _admin: AdminDep) -> list[User]:
    return list(db.scalars(select(User).order_by(User.email).limit(1000)))


@router.patch("/users/{user_id}", response_model=UserOut)
def set_role(user_id: int, body: UserRolePatch, db: DbDep, admin: AdminDep) -> User:
    user = db.get(User, user_id)
    if user is None:
        raise not_found("User")
    if user.id == admin.id and body.role != user.role:
        raise AppError(409, "self_demotion", "You cannot change your own role")
    user.role = body.role
    audit.record(db, admin, "user.role", f"user:{user.id}", {"role": body.role})
    db.commit()
    return user

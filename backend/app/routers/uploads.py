"""Routine uploads (PRD F3): upload, parse preview, correct rows, submit, review."""

from __future__ import annotations

from datetime import date
from typing import Annotated

from anyio import to_thread
from fastapi import APIRouter, BackgroundTasks, FastAPI, File, Form, Query, Request, UploadFile
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from app.deps import DbDep, ModeratorDep, SettingsDep, UserDep, is_staff
from app.domain import BLOCKING_ROW_ISSUES, SemesterStatus, UploadStatus
from app.errors import AppError, forbidden, not_found
from app.models import Semester, Upload, User
from app.schemas import (
    ManualUploadIn,
    ReviewIn,
    ReviewOut,
    RoutineChangeOut,
    RowsPatch,
    SectionOut,
    UploadOut,
    UploadSummary,
)
from app.services import uploads as service
from app.services.auto_publish import copied_from
from app.services.availability import today
from app.services.review import approve_upload, reject_upload, routine_change

router = APIRouter(prefix="/uploads", tags=["uploads"])


def _upload_semester(db: DbDep, semester_id: int | None, day: date) -> Semester:
    if semester_id is not None:
        semester = db.get(Semester, semester_id)
        if semester is None or semester.status == SemesterStatus.ARCHIVED:
            raise AppError(422, "invalid_semester", "Choose a current or upcoming semester")
        return semester
    candidates = db.scalars(
        select(Semester).where(
            Semester.status == SemesterStatus.ACTIVE,
            Semester.starts_on <= day,
            Semester.ends_on >= day,
        )
    ).all()
    if len(candidates) != 1:
        raise AppError(422, "choose_semester", "Choose which semester this routine is for")
    return candidates[0]


def _get_upload(db: DbDep, upload_id: int) -> Upload:
    upload = db.scalars(
        select(Upload).where(Upload.id == upload_id).options(selectinload(Upload.rows))
    ).first()
    if upload is None:
        raise not_found("Upload")
    return upload


def _visible_upload(db: DbDep, upload_id: int, user: User) -> Upload:
    """Someone else's upload looks like one that does not exist, so ids reveal nothing."""
    upload = _get_upload(db, upload_id)
    if upload.user_id != user.id and not is_staff(user):
        raise not_found("Upload")
    return upload


def _upload_out(db: DbDep, upload: Upload, viewer: User) -> UploadOut:
    out = UploadOut.model_validate(upload)
    out.has_file = upload.file_path is not None
    if is_staff(viewer):
        out.uploader_email = upload.user.email
        out.copied_from = [SectionOut.model_validate(s) for s in copied_from(db, upload)]
        if upload.status == UploadStatus.SUBMITTED:
            out.change = RoutineChangeOut.model_validate(routine_change(db, upload))
    return out


async def _parse_in_turn(app: FastAPI, upload_id: int) -> None:
    """Parsing takes seconds. On its own thread limit, many uploads wait for each other instead
    of using up the threads that answer the map."""
    state = app.state
    await to_thread.run_sync(
        service.process_upload, state.session_factory, state.settings, upload_id, limiter=state.parse_limiter
    )


def _summary(upload: Upload) -> UploadSummary:
    out = UploadSummary.model_validate(upload)
    out.row_count = len(upload.rows)
    out.issue_count = sum(1 for r in upload.rows if r.issue)
    return out


@router.post("", response_model=UploadOut, status_code=202)
def create_upload(
    request: Request,
    background: BackgroundTasks,
    db: DbDep,
    settings: SettingsDep,
    user: UserDep,
    file: Annotated[UploadFile, File()],
    department: Annotated[str, Form(min_length=1, max_length=32)],
    section_label: Annotated[str, Form(min_length=1, max_length=32)],
    batch: Annotated[str, Form(max_length=32)] = "",
    semester_id: Annotated[int | None, Form()] = None,
) -> UploadOut:
    service.enforce_rate_limit(db, user, settings)
    data = file.file.read(settings.max_upload_bytes + 1)
    service.check_pdf_bytes(data, settings)
    digest = service.file_hash(data)
    service.ensure_not_duplicate(db, digest, user.id, settings)

    semester = _upload_semester(db, semester_id, today(settings))
    section = service.find_or_create_section(db, semester.id, department, batch, section_label)
    path = service.store_file(data, settings)
    upload = Upload(
        user_id=user.id,
        semester_id=semester.id,
        section_id=section.id,
        file_hash=digest,
        file_path=str(path),
        status=UploadStatus.PARSING,
    )
    db.add(upload)
    db.commit()
    background.add_task(_parse_in_turn, request.app, upload.id)
    return _upload_out(db, upload, user)


@router.post("/manual", response_model=UploadOut, status_code=201)
def create_manual_upload(body: ManualUploadIn, db: DbDep, settings: SettingsDep, user: UserDep) -> UploadOut:
    """Manual entry, offered when a PDF is scanned or cannot be parsed."""
    service.enforce_rate_limit(db, user, settings)
    semester = _upload_semester(db, body.semester_id, today(settings))
    section = service.find_or_create_section(db, semester.id, body.department, body.batch, body.section_label)
    upload = Upload(
        user_id=user.id, semester_id=semester.id, section_id=section.id, status=UploadStatus.PARSED
    )
    db.add(upload)
    db.commit()
    return _upload_out(db, upload, user)


@router.get("", response_model=list[UploadSummary])
def list_uploads(
    db: DbDep,
    user: UserDep,
    status: Annotated[str | None, Query(max_length=16)] = None,
    mine: bool = True,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
) -> list[UploadSummary]:
    query = select(Upload).options(selectinload(Upload.rows)).order_by(Upload.created_at.desc()).limit(limit)
    if mine or not is_staff(user):
        query = query.where(Upload.user_id == user.id)
    if status:
        query = query.where(Upload.status == status)
    return [_summary(u) for u in db.scalars(query)]


@router.get("/{upload_id}", response_model=UploadOut)
def get_upload(upload_id: int, db: DbDep, user: UserDep) -> UploadOut:
    upload = _visible_upload(db, upload_id, user)
    return _upload_out(db, upload, user)


@router.patch("/{upload_id}/rows", response_model=UploadOut)
def patch_rows(upload_id: int, body: RowsPatch, db: DbDep, user: UserDep) -> UploadOut:
    upload = _visible_upload(db, upload_id, user)
    if upload.user_id != user.id:
        raise forbidden("Only the uploader can edit these rows")
    if upload.status != UploadStatus.PARSED:
        raise AppError(409, "not_editable", "This upload can no longer be changed")
    semester = db.get(Semester, upload.semester_id)
    assert semester is not None
    rows = [r.model_dump() for r in body.rows]
    service.replace_rows(db, upload, rows, semester, service.resolver_for_semester(db, semester))
    if body.submit:
        if any(r.issue in BLOCKING_ROW_ISSUES for r in upload.rows):
            db.commit()  # keep the corrections; the response shows what is still wrong
            raise AppError(422, "rows_invalid", "Fix the highlighted rows before submitting")
        service.submit_upload(db, upload, user)
    db.commit()
    return _upload_out(db, _get_upload(db, upload_id), user)


@router.post("/{upload_id}/review", response_model=ReviewOut)
def review_upload(upload_id: int, body: ReviewIn, db: DbDep, moderator: ModeratorDep) -> ReviewOut:
    upload = _get_upload(db, upload_id)
    if body.action == "approve":
        counts = approve_upload(db, upload, moderator, body.note, seen_removals=body.removes)
    else:
        reject_upload(db, upload, moderator, body.note)
        counts = {}
    db.commit()
    return ReviewOut(status=upload.status, counts=counts)

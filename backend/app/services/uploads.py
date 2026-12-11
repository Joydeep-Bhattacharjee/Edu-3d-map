"""Routine upload lifecycle (PRD F3).

upload -> parsing -> parsed (student reviews rows) -> submitted -> approved | rejected
parsing can end in failed; submit ends in auto_published when it repeats the section's routine.

The raw PDF and the row text copied from it are deleted after approval or rejection, and
after 14 days at most. Only class rows are kept, never student names or IDs from the PDF.
"""

from __future__ import annotations

import hashlib
import logging
import uuid
from collections.abc import Mapping, Sequence
from datetime import timedelta
from pathlib import Path
from typing import Any

from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload, sessionmaker

from app.config import Settings
from app.domain import (
    BLOCKING_ROW_ISSUES,
    FINAL_UPLOAD_STATUSES,
    UploadStatus,
)
from app.errors import AppError
from app.models import Campus, ParsedRow, Section, Semester, Upload, User, utcnow
from app.parser.normalize import scrub_personal_data
from app.parser.sandbox import run_parser
from app.services import audit
from app.services.auto_publish import confirm_unchanged_routine
from app.services.room_resolver import RoomResolver
from app.services.row_mapping import RowContext, map_row_fields

logger = logging.getLogger(__name__)

PDF_MAGIC = b"%PDF-"
MAX_ROWS = 300
# Parser timeouts after which nobody is still parsing. Generous, because an upload also waits for
# its turn (CT_PARSER_WORKERS).
STUCK_AFTER_TIMEOUTS = 15


# ---------------------------------------------------------------- intake


def check_pdf_bytes(data: bytes, settings: Settings) -> None:
    if not data:
        raise AppError(422, "empty_file", "The file is empty")
    if len(data) > settings.max_upload_bytes:
        limit_mb = settings.max_upload_bytes // (1024 * 1024)
        raise AppError(413, "file_too_large", f"The PDF must be {limit_mb} MB or smaller")
    # Real type check: the bytes, not the file name or the browser's content type.
    if not data[:1024].lstrip().startswith(PDF_MAGIC):
        raise AppError(415, "not_a_pdf", "This file is not a PDF")


def file_hash(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def ensure_not_duplicate(db: Session, digest: str, user_id: int, settings: Settings) -> None:
    """Per user: another student may share the same department PDF, and a first upload
    must not block anyone else (or reveal that someone uploaded it)."""
    fail_stuck_uploads(db, settings)
    duplicate = db.scalar(
        select(Upload.id).where(
            Upload.user_id == user_id,
            Upload.file_hash == digest,
            Upload.status.not_in((UploadStatus.FAILED, UploadStatus.REJECTED)),
        )
    )
    if duplicate is not None:
        raise AppError(409, "duplicate_upload", "You already uploaded this exact PDF")


def lock_user(db: Session, user_id: int) -> None:
    """Make one person's parallel requests wait for each other, so a count-then-insert limit
    holds. SQLite ignores FOR UPDATE, but it only has one writer anyway."""
    db.execute(select(User.id).where(User.id == user_id).with_for_update())


def enforce_rate_limit(db: Session, user: User, settings: Settings) -> None:
    lock_user(db, user.id)
    since = utcnow() - timedelta(hours=1)
    recent = db.scalar(
        select(func.count()).select_from(Upload).where(Upload.user_id == user.id, Upload.created_at >= since)
    )
    if (recent or 0) >= settings.uploads_per_hour:
        raise AppError(429, "rate_limited", "Too many uploads. Try again in an hour.")


def clean_label(value: str) -> str:
    return " ".join(value.split()).upper()


def find_or_create_section(
    db: Session, semester_id: int, department: str, batch: str, label: str
) -> Section:
    department, batch, label = clean_label(department), clean_label(batch), clean_label(label)
    query = select(Section).where(
        Section.semester_id == semester_id,
        Section.department == department,
        Section.batch == batch,
        Section.label == label,
    )
    section = db.scalars(query).first()
    if section is not None:
        return section
    # Not on the admin's expected list, so it does not count toward coverage.
    section = Section(
        semester_id=semester_id, department=department, batch=batch, label=label, is_expected=False
    )
    try:
        with db.begin_nested():
            db.add(section)
    except IntegrityError:  # a classmate's first upload created it in the meantime
        return db.scalars(query).one()
    return section


def store_file(data: bytes, settings: Settings) -> Path:
    settings.upload_dir.mkdir(parents=True, exist_ok=True)
    path = settings.upload_dir / f"{uuid.uuid4().hex}.pdf"
    path.write_bytes(data)
    return path


def discard_source(upload: Upload) -> None:
    """Delete what came from the PDF: the file, and the row text copied from it, which can
    hold names the scrubber missed. The mapped class fields stay."""
    for row in upload.rows:
        row.raw_text = ""
    if not upload.file_path:
        return
    try:
        Path(upload.file_path).unlink(missing_ok=True)
    except OSError:
        logger.exception("Could not delete raw PDF for upload %s", upload.id)
        return
    upload.file_path = None


def resolver_for_semester(db: Session, semester: Semester) -> RoomResolver:
    campus_ids = db.scalars(select(Campus.id).where(Campus.calendar == semester.calendar)).all()
    return RoomResolver(db, campus_ids)


# ---------------------------------------------------------------- parsing


def process_upload(session_factory: sessionmaker[Session], settings: Settings, upload_id: int) -> None:
    """Background job: run the sandboxed parser and store rows for review."""
    with session_factory() as db:
        upload = db.get(Upload, upload_id)
        if upload is None or upload.status != UploadStatus.PARSING or not upload.file_path:
            return
        path = Path(upload.file_path)
        semester = db.get(Semester, upload.semester_id)
        assert semester is not None
        resolver = resolver_for_semester(db, semester)
        db.commit()  # give the connection back while the parser runs
        try:
            result = run_parser(
                path,
                max_pages=settings.max_pdf_pages,
                timeout_seconds=settings.parser_timeout_seconds,
                memory_mb=settings.parser_memory_mb,
                building_codes=sorted(resolver.building_codes),
            )
            db.refresh(upload)
            if upload.status != UploadStatus.PARSING:  # given up on in the meantime
                return
            if not result.get("ok"):
                upload.status = UploadStatus.FAILED
                upload.error = str(result.get("message", "Could not read this PDF"))[:500]
                discard_source(upload)
            else:
                replace_rows(db, upload, result.get("rows", []), semester, resolver)
                upload.status = UploadStatus.PARSED
            db.commit()
        except Exception:
            logger.exception("Parsing failed for upload %s", upload_id)
            db.rollback()
            upload = db.get(Upload, upload_id)
            if upload is not None:
                _give_up(upload)
                db.commit()


def _give_up(upload: Upload) -> None:
    upload.status = UploadStatus.FAILED
    upload.error = "Could not read this PDF. You can enter rows manually."
    discard_source(upload)


def fail_stuck_uploads(db: Session, settings: Settings) -> None:
    """Parsing runs inside the API process: a restart leaves its uploads in "parsing" for
    ever, where they also block the student from sending the same PDF again."""
    cutoff = utcnow() - timedelta(seconds=settings.parser_timeout_seconds * STUCK_AFTER_TIMEOUTS)
    stuck = db.scalars(select(Upload).where(Upload.status == UploadStatus.PARSING, Upload.created_at < cutoff))
    for upload in stuck.all():
        _give_up(upload)
    db.flush()


def replace_rows(
    db: Session, upload: Upload, rows: Sequence[Mapping[str, Any]], semester: Semester, resolver: RoomResolver
) -> None:
    """Save the routine as given. Rows sent back with their id stay the same row and keep the
    original PDF text, so ids stay valid for a client that saves twice."""
    if len(rows) > MAX_ROWS:
        raise AppError(422, "too_many_rows", f"A routine can have at most {MAX_ROWS} rows")
    context = RowContext(
        department=upload.section.department if upload.section else None,
        section_label=upload.section.label if upload.section else None,
        opens_at=semester.opens_at,
        closes_at=semester.closes_at,
    )
    existing = {r.id: r for r in upload.rows}
    saved: list[ParsedRow] = []
    for index, raw in enumerate(rows):
        row = existing.pop(raw.get("id"), None)
        if row is None:
            row = ParsedRow(raw_text=scrub_personal_data(str(raw.get("raw_text") or ""))[:1000])
        row.row_index = index
        row.mapped_fields, row.issue = map_row_fields(raw, resolver, context)
        saved.append(row)
    upload.rows = saved  # rows left out are deleted (delete-orphan)
    db.flush()


# ---------------------------------------------------------------- submit


def submit_upload(db: Session, upload: Upload, actor: User) -> None:
    if upload.status != UploadStatus.PARSED:
        raise AppError(409, "not_editable", "This upload can no longer be changed")
    if not upload.rows:
        raise AppError(422, "no_rows", "Add at least one class row before submitting")
    if any(r.issue in BLOCKING_ROW_ISSUES for r in upload.rows):
        raise AppError(422, "rows_invalid", "Fix the highlighted rows before submitting")

    confirmed = confirm_unchanged_routine(db, upload)
    if confirmed:
        upload.status = UploadStatus.AUTO_PUBLISHED
        upload.reviewed_at = utcnow()
        discard_source(upload)
        detail = {"section": upload.section_id, "sessions": confirmed}
        audit.record(db, actor, "upload.auto_publish", f"upload:{upload.id}", detail)
        return

    upload.status = UploadStatus.SUBMITTED
    audit.record(db, actor, "upload.submit", f"upload:{upload.id}")


def purge_raw_files(db: Session, settings: Settings) -> int:
    """Empty uploads that are reviewed, failed, stuck, or older than the retention window."""
    fail_stuck_uploads(db, settings)
    cutoff = utcnow() - timedelta(days=settings.raw_pdf_retention_days)
    uploads = db.scalars(
        select(Upload)
        .where(
            or_(Upload.file_path.is_not(None), Upload.rows.any(ParsedRow.raw_text != "")),
            or_(Upload.status.in_(FINAL_UPLOAD_STATUSES), Upload.created_at < cutoff),
        )
        .options(selectinload(Upload.rows))
    ).all()
    for upload in uploads:
        discard_source(upload)
    db.commit()
    return len(uploads)

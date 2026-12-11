"""Failure and abuse cases around uploads and the HTTP surface."""

from __future__ import annotations

from datetime import timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.config import Settings
from app.domain import UploadStatus
from app.main import create_app
from app.models import Upload, User, utcnow
from app.services import uploads as service
from tests.conftest import OTHER_STUDENT, STUDENT, World, login
from tests.test_api import API, routine_pdf, upload_pdf

CLASS = ["Sun", "08:30-10:00", "CSE101", "A", "101", ""]


@pytest.fixture
def stuck(client: TestClient, world: World, db: Session, settings: Settings, tmp_path: Path) -> Upload:
    """An upload whose server stopped while parsing."""
    body = upload_pdf(client, login(client, STUDENT), routine_pdf(tmp_path, "s.pdf", [CLASS]))
    upload = db.get(Upload, body["id"])
    assert upload is not None
    upload.status = UploadStatus.PARSING
    upload.created_at = utcnow() - timedelta(seconds=settings.parser_timeout_seconds * service.STUCK_AFTER_TIMEOUTS + 1)
    db.commit()
    return upload


def test_a_stuck_upload_fails_and_loses_its_file(db: Session, settings: Settings, stuck: Upload) -> None:
    path = Path(stuck.file_path or "")
    assert path.exists()
    service.purge_raw_files(db, settings)
    assert stuck.status == UploadStatus.FAILED
    assert stuck.error
    assert not path.exists()


def test_a_running_upload_is_left_alone(db: Session, settings: Settings, stuck: Upload) -> None:
    stuck.created_at = utcnow()
    db.commit()
    service.purge_raw_files(db, settings)
    assert stuck.status == UploadStatus.PARSING


def test_a_stuck_upload_does_not_block_trying_again(client: TestClient, stuck: Upload, tmp_path: Path) -> None:
    with (tmp_path / "s.pdf").open("rb") as handle:
        again = client.post(f"{API}/uploads", headers=login(client, STUDENT), files={"file": ("s.pdf", handle, "application/pdf")},
                            data={"department": "CSE", "section_label": "A"})
    assert again.status_code == 202, again.text


def test_a_late_parser_result_does_not_revive_a_failed_upload(
    client: TestClient, db: Session, settings: Settings, stuck: Upload, monkeypatch: pytest.MonkeyPatch
) -> None:
    def slow_parser(*_args: object, **_kwargs: object) -> dict:
        stuck.status = UploadStatus.FAILED
        db.commit()
        return {"ok": True, "rows": []}

    monkeypatch.setattr(service, "run_parser", slow_parser)
    service.process_upload(client.app.state.session_factory, settings, stuck.id)  # type: ignore[attr-defined]
    db.expire_all()
    assert stuck.status == UploadStatus.FAILED


def test_another_students_upload_looks_like_it_does_not_exist(client: TestClient, world: World) -> None:
    upload = client.post(f"{API}/uploads/manual", headers=login(client, STUDENT), json={"department": "CSE", "section_label": "A"}).json()
    other = login(client, OTHER_STUDENT)
    missing = client.get(f"{API}/uploads/999999", headers=other)
    assert missing.status_code == 404
    for response in (
        client.get(f"{API}/uploads/{upload['id']}", headers=other),
        client.patch(f"{API}/uploads/{upload['id']}/rows", headers=other, json={"rows": []}),
    ):
        assert (response.status_code, response.json()) == (404, missing.json())


def test_rate_limits_lock_the_user_row(db: Session, world: World, settings: Settings) -> None:
    """Two parallel requests must not both see the last free slot (PostgreSQL)."""
    user = User(email=STUDENT)
    db.add(user)
    db.commit()
    statements: list[str] = []
    original = db.execute

    def spy(statement, *args, **kwargs):  # type: ignore[no-untyped-def]
        statements.append(str(statement))
        return original(statement, *args, **kwargs)

    db.execute = spy  # type: ignore[method-assign]
    service.enforce_rate_limit(db, user, settings)
    assert any("FOR UPDATE" in s and "app_user" in s for s in statements)


# ------------------------------------------------------------------ HTTP surface


def test_api_answers_carry_a_strict_content_policy(client: TestClient, world: World) -> None:
    policy = client.get(f"{API}/campuses").headers["Content-Security-Policy"]
    assert "default-src 'none'" in policy and "frame-ancestors 'none'" in policy
    assert "Content-Security-Policy" not in client.get("/docs").headers  # Swagger UI loads scripts


def test_large_answers_are_compressed(client: TestClient, world: World) -> None:
    response = client.get("/openapi.json", headers={"Accept-Encoding": "gzip"})
    assert response.headers["Content-Encoding"] == "gzip"


def test_api_docs_are_off_in_production(settings: Settings, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("app.main.assert_schema_current", lambda _engine: None)
    production = settings.model_copy(update={"auth_mode": "supabase", "jwt_issuer": "https://x.supabase.co/auth/v1"})
    with TestClient(create_app(production)) as client:
        assert [client.get(path).status_code for path in ("/docs", "/redoc", "/openapi.json")] == [404, 404, 404]
        assert client.get("/healthz").status_code == 200


@pytest.mark.parametrize("email", ["a@evil.com@example.edu", "@example.edu", "a b@example.edu"])
def test_malformed_addresses_cannot_sign_in(client: TestClient, email: str) -> None:
    assert client.post(f"{API}/auth/dev-login", json={"email": email}).status_code in (403, 422)


# ------------------------------------------------------------------ one request cannot hurt everyone


def test_bodies_without_a_length_are_refused(client: TestClient) -> None:
    """A chunked body has no size to check up front, so it could fill the memory."""
    chunks = (b" " * 1024 for _ in range(4))
    response = client.post(f"{API}/auth/dev-login", content=chunks, headers={"Content-Type": "application/json"})
    assert response.status_code == 411


def test_only_a_few_pdfs_are_parsed_at_once(client: TestClient, settings: Settings) -> None:
    """Parsing has its own thread limit: a rush of uploads must not take the map's threads."""
    assert client.app.state.parse_limiter.total_tokens == settings.parser_workers  # type: ignore[attr-defined]


def test_dev_sign_in_is_refused_on_a_server_database() -> None:
    url = "postgresql+psycopg://user:password@db.example.edu/campus"
    with pytest.raises(ValueError, match="CT_AUTH_MODE=dev"):
        Settings(_env_file=None, auth_mode="dev", database_url=url)  # type: ignore[call-arg]
    assert Settings(_env_file=None, auth_mode="dev", database_url=url, allow_dev_auth=True)  # type: ignore[call-arg]
    assert Settings(_env_file=None, auth_mode="dev")  # type: ignore[call-arg]

"""Fail-closed configuration, token checks, upload abuse limits and the parser sandbox."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import jwt
import pytest
from fastapi.testclient import TestClient

from app import auth
from app.config import Settings
from app.errors import AppError
from app.parser import sandbox
from tests.conftest import MODERATOR, OTHER_STUDENT, STUDENT, World, login
from tests.test_api import API, routine_pdf, upload_pdf

SUPABASE: dict[str, Any] = {
    "auth_mode": "supabase",
    "supabase_jwks_url": "https://example.supabase.co/auth/v1/.well-known/jwks.json",
    "jwt_issuer": "https://example.supabase.co/auth/v1",
    "allowed_email_domains": ["example.edu"],
}


# ------------------------------------------------------------------ configuration


def test_dev_sign_in_is_never_the_default(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("CT_AUTH_MODE", raising=False)
    with pytest.raises(ValueError, match="CT_SUPABASE_JWKS_URL"):
        Settings(_env_file=None)


def test_supabase_mode_requires_an_issuer() -> None:
    with pytest.raises(ValueError, match="CT_JWT_ISSUER"):
        Settings(_env_file=None, **{**SUPABASE, "jwt_issuer": ""})
    assert Settings(_env_file=None, **SUPABASE).jwt_issuer == SUPABASE["jwt_issuer"]


def test_strict_transport_security_header(client: TestClient) -> None:
    assert "max-age=" in client.get("/healthz").headers["Strict-Transport-Security"]


# ------------------------------------------------------------------ tokens


class FakeJwks:
    def __init__(self) -> None:
        self.refreshes = 0

    def get_signing_keys(self, refresh: bool = False) -> list[Any]:
        if refresh:
            self.refreshes += 1
        return []


def test_unknown_key_ids_do_not_refetch_the_key_set_every_time(monkeypatch: pytest.MonkeyPatch) -> None:
    fake = FakeJwks()
    monkeypatch.setattr(auth, "_jwks_client", lambda _url: fake)
    monkeypatch.setattr(auth, "_last_jwks_refresh", {})
    settings = Settings(_env_file=None, **SUPABASE)
    for kid in ("a", "b", "c"):
        token = jwt.encode({"sub": "x"}, "secret-that-is-long-enough-for-hs256!", algorithm="HS256", headers={"kid": kid})
        with pytest.raises(AppError) as error:
            auth.decode_token(settings, token)
        assert error.value.status_code == 401
    assert fake.refreshes == 1


# ------------------------------------------------------------------ uploads


def test_another_student_can_upload_the_same_pdf(client: TestClient, world: World, tmp_path: Path) -> None:
    path = routine_pdf(tmp_path, "shared.pdf", [["Sun", "08:30-10:00", "CSE101", "A", "101", ""]])
    upload_pdf(client, login(client, STUDENT), path)
    upload_pdf(client, login(client, OTHER_STUDENT), path, "B")


def test_a_rejected_pdf_can_be_uploaded_again(client: TestClient, world: World, tmp_path: Path) -> None:
    student = login(client, STUDENT)
    path = routine_pdf(tmp_path, "again.pdf", [["Sun", "08:30-10:00", "CSE101", "A", "101", ""]])
    first = upload_pdf(client, student, path)
    rows = [{**r["fields"], "id": r["id"]} for r in client.get(f"{API}/uploads/{first['id']}", headers=student).json()["rows"]]
    client.patch(f"{API}/uploads/{first['id']}/rows", headers=student, json={"rows": rows, "submit": True})
    rejected = client.post(f"{API}/uploads/{first['id']}/review", headers=login(client, MODERATOR), json={"action": "reject"})
    assert rejected.status_code == 200, rejected.text
    upload_pdf(client, student, path)


def test_oversized_request_is_refused_before_sign_in(client: TestClient, settings: Settings) -> None:
    body = b"0" * (settings.max_upload_bytes + 128 * 1024)
    response = client.post(f"{API}/uploads", content=body, headers={"Content-Type": "multipart/form-data; boundary=x"})
    assert response.status_code == 413


def test_moderators_cannot_approve_their_own_upload(client: TestClient, world: World) -> None:
    moderator = login(client, MODERATOR)
    manual = client.post(f"{API}/uploads/manual", headers=moderator, json={"department": "CSE", "section_label": "A"}).json()
    row = {"weekday": 6, "start": "08:30", "end": "10:00", "course_code": "CSE101", "room_text": "101"}
    client.patch(f"{API}/uploads/{manual['id']}/rows", headers=moderator, json={"rows": [row], "submit": True})
    response = client.post(f"{API}/uploads/{manual['id']}/review", headers=moderator, json={"action": "approve"})
    assert response.status_code == 403


# ------------------------------------------------------------------ parser sandbox


def test_parser_child_gets_no_secrets(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("CT_JWT_SECRET", "do-not-leak")
    monkeypatch.setenv("CT_DATABASE_URL", "postgresql://user:password@host/db")
    env = sandbox.child_env()
    assert not any(key.startswith("CT_") for key in env)
    assert "PYTHONPATH" in env


def test_parser_failures_do_not_log_pdf_text(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture, tmp_path: Path
) -> None:
    class Failed:
        returncode = 1
        stdout = ""
        stderr = "Traceback ... Student: Jane Doe 2021-1-60-001"

    monkeypatch.setattr(sandbox.subprocess, "run", lambda *_a, **_k: Failed())
    result = sandbox.run_parser(tmp_path / "x.pdf", max_pages=1, timeout_seconds=1, memory_mb=64)
    assert result["ok"] is False
    assert "Jane Doe" not in caplog.text

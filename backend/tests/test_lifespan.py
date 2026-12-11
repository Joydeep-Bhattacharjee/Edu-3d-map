from __future__ import annotations

import threading

import pytest
from fastapi.testclient import TestClient

import app.main as main_module
from app.config import Settings
from app.main import create_app

STARTUP_WAIT_SECONDS = 5


@pytest.fixture
def purge_calls(monkeypatch: pytest.MonkeyPatch) -> threading.Event:
    called = threading.Event()
    monkeypatch.setattr(main_module, "_purge_once", lambda *_args: called.set())
    return called


def test_raw_pdf_purge_runs_at_startup(settings: Settings, purge_calls: threading.Event) -> None:
    hourly = settings.model_copy(update={"raw_pdf_purge_interval_seconds": 3600})

    with TestClient(create_app(hourly)):
        assert purge_calls.wait(STARTUP_WAIT_SECONDS)


def test_raw_pdf_purge_is_off_when_interval_is_zero(settings: Settings, purge_calls: threading.Event) -> None:
    disabled = settings.model_copy(update={"raw_pdf_purge_interval_seconds": 0})

    with TestClient(create_app(disabled)) as client:
        assert client.get("/healthz").status_code == 200

    assert not purge_calls.is_set()


def test_purge_interval_cannot_be_negative() -> None:
    with pytest.raises(ValueError):
        Settings(raw_pdf_purge_interval_seconds=-1)

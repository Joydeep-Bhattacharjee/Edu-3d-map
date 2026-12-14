"""Engine options: PostgreSQL keeps its own pool, or leaves pooling to Supabase's transaction pooler."""

from __future__ import annotations

from typing import Any

import pytest
from pydantic import ValidationError
from sqlalchemy import event
from sqlalchemy.pool import NullPool, QueuePool

from app.config import Settings
from app.db import make_engine

POSTGRES_URL = "postgresql+psycopg://user:secret@localhost:6543/postgres"


class _ConnectCaptured(Exception):
    """Stops the connect attempt once its parameters are known: no database server is needed."""


def _connect_params(pool: str) -> dict[str, Any]:
    engine = make_engine(POSTGRES_URL, pool=pool)  # type: ignore[arg-type]
    seen: dict[str, Any] = {}

    @event.listens_for(engine, "do_connect")
    def _capture(_dialect, _record, _cargs, cparams) -> None:  # type: ignore[no-untyped-def]
        seen.update(cparams)
        raise _ConnectCaptured

    with pytest.raises(_ConnectCaptured):
        engine.connect()
    return seen


def test_postgres_keeps_a_connection_pool_by_default() -> None:
    assert isinstance(make_engine(POSTGRES_URL).pool, QueuePool)


def test_transaction_pooler_opens_a_fresh_connection_each_time() -> None:
    # Serverless hosts run many short-lived copies of the API: the pooler, not each copy, keeps connections.
    assert isinstance(make_engine(POSTGRES_URL, pool="transaction").pool, NullPool)


def test_transaction_pooler_turns_off_prepared_statements() -> None:
    # The next transaction may run on another server connection, where a prepared statement does not exist.
    assert _connect_params("transaction")["prepare_threshold"] is None
    assert "prepare_threshold" not in _connect_params("app")


def test_database_pool_defaults_to_app_and_rejects_unknown_modes() -> None:
    assert Settings(_env_file=None, auth_mode="dev").database_pool == "app"  # type: ignore[call-arg]
    with pytest.raises(ValidationError):
        Settings(_env_file=None, auth_mode="dev", database_pool="session")  # type: ignore[call-arg]

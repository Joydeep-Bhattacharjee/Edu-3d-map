"""The migrations must produce exactly the schema models.py describes, and production must insist on them."""

from __future__ import annotations

from collections.abc import Iterator

import pytest
from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.runtime.migration import MigrationContext
from sqlalchemy import Engine, inspect, text

import app.models  # noqa: F401
from app.config import Settings
from app.db import Base, SchemaNotCurrentError, alembic_config, assert_schema_current, make_engine
from app.main import create_app
from tests.conftest import reset_database, configured_test_url


@pytest.fixture
def empty_engine(tmp_path, monkeypatch) -> Iterator[Engine]:
    """An empty database: a file for SQLite (migrations need a stable connection), the test URL otherwise."""
    url = configured_test_url()
    if url.startswith("sqlite"):
        url = f"sqlite:///{(tmp_path / 'migrate.db').as_posix()}"
    reset_database(url)
    monkeypatch.setenv("CT_DATABASE_URL", url)
    from app.config import get_settings

    get_settings.cache_clear()
    engine = make_engine(url)
    yield engine
    engine.dispose()
    get_settings.cache_clear()
    reset_database(url)


def upgrade(engine: Engine, revision: str = "head") -> None:
    config = alembic_config()
    with engine.begin() as connection:
        config.attributes["connection"] = connection
        command.upgrade(config, revision)


def production_settings(url: str) -> Settings:
    return Settings(
        database_url=url,
        auth_mode="supabase",
        jwt_secret="x" * 40,
        jwt_issuer="https://example.supabase.co/auth/v1",
        allowed_email_domains=["example.edu"],
        raw_pdf_purge_interval_seconds=0,
    )


def test_upgrade_matches_models(empty_engine: Engine) -> None:
    upgrade(empty_engine)

    with empty_engine.connect() as connection:
        context = MigrationContext.configure(
            connection, opts={"compare_type": True, "compare_server_default": True}
        )
        diff = compare_metadata(context, Base.metadata)

    assert diff == []


def test_upgrade_stamps_head_and_downgrade_empties(empty_engine: Engine) -> None:
    upgrade(empty_engine)
    assert_schema_current(empty_engine)

    config = alembic_config()
    with empty_engine.begin() as connection:
        config.attributes["connection"] = connection
        command.downgrade(config, "base")

    assert inspect(empty_engine).get_table_names() == ["alembic_version"]


def test_buildings_from_before_the_placeholder_label_count_as_real(empty_engine: Engine) -> None:
    upgrade(empty_engine, "0001")
    with empty_engine.begin() as connection:
        connection.execute(text("insert into campus (id, slug, name, calendar) values (1, 'main', 'Main', 'default')"))
        connection.execute(text("insert into building (id, campus_id, code, name) values (1, 1, 'SB', 'Science')"))

    upgrade(empty_engine)

    with empty_engine.connect() as connection:
        assert bool(connection.execute(text("select is_placeholder from building")).scalar_one()) is False


def test_startup_refuses_unmigrated_database(empty_engine: Engine) -> None:
    with pytest.raises(SchemaNotCurrentError, match="alembic upgrade head"):
        create_app(production_settings(empty_engine.url.render_as_string(hide_password=False)))

    assert inspect(empty_engine).get_table_names() == []  # and it created nothing


def test_startup_refuses_database_built_by_create_all(empty_engine: Engine) -> None:
    Base.metadata.create_all(empty_engine)  # tables, but no alembic_version row

    with pytest.raises(SchemaNotCurrentError):
        create_app(production_settings(empty_engine.url.render_as_string(hide_password=False)))


def test_startup_accepts_migrated_database(empty_engine: Engine) -> None:
    upgrade(empty_engine)

    create_app(production_settings(empty_engine.url.render_as_string(hide_password=False)))


def test_postgres_rls_enabled_everywhere(empty_engine: Engine) -> None:
    if empty_engine.dialect.name != "postgresql":
        pytest.skip("row level security is PostgreSQL only")
    upgrade(empty_engine)

    with empty_engine.connect() as connection:
        rows = connection.execute(
            text("select tablename, rowsecurity from pg_tables where schemaname = 'public'")
        ).all()

    expected = {*Base.metadata.tables, "alembic_version"}
    assert {name for name, _ in rows} == expected
    assert [name for name, enabled in rows if not enabled] == []

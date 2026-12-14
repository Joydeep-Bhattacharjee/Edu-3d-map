"""Database engine and session factory. SQLite for local dev, PostgreSQL (Supabase) in production."""

from __future__ import annotations

from pathlib import Path

from alembic.config import Config
from alembic.runtime.migration import MigrationContext
from alembic.script import ScriptDirectory
from sqlalchemy import Engine, MetaData, create_engine, event
from sqlalchemy.engine import make_url
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker
from sqlalchemy.pool import NullPool, StaticPool

from app.config import DatabasePool

BACKEND_ROOT = Path(__file__).resolve().parent.parent

# Stable constraint names, so later migrations can drop or alter them by name
# on PostgreSQL instead of guessing what the database generated.
NAMING_CONVENTION = {
    "ix": "ix_%(column_0_label)s",
    "uq": "uq_%(table_name)s_%(column_0_N_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_N_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention=NAMING_CONVENTION)


class SchemaNotCurrentError(RuntimeError):
    """The database is not at the latest Alembic revision."""


def alembic_config() -> Config:
    """Config built in code: the URL comes from Settings (see alembic/env.py), not alembic.ini."""
    config = Config(str(BACKEND_ROOT / "alembic.ini"))
    config.set_main_option("script_location", str(BACKEND_ROOT / "alembic"))
    return config


def assert_schema_current(engine: Engine) -> None:
    """Refuse to serve from a database the migrations have not brought up to date."""
    heads = set(ScriptDirectory.from_config(alembic_config()).get_heads())
    with engine.connect() as connection:
        current = set(MigrationContext.configure(connection).get_current_heads())
    if current != heads:
        raise SchemaNotCurrentError(
            f"Database schema is at {sorted(current) or 'no revision'} but the code needs "
            f"{sorted(heads)}. Run `alembic upgrade head` from the backend directory "
            "(with CT_DATABASE_URL set) before starting the API."
        )


def make_engine(url: str, *, pool: DatabasePool = "app") -> Engine:
    """pool="transaction" is for PostgreSQL behind a transaction-mode pooler (see DatabasePool)."""
    if not url.startswith("sqlite"):
        if pool == "transaction":
            # The pooler keeps the connections; the next transaction may run on another server
            # connection, where a statement prepared on this one does not exist.
            return create_engine(url, poolclass=NullPool, connect_args={"prepare_threshold": None})
        return create_engine(url, pool_pre_ping=True)

    database = make_url(url).database
    in_memory = database in (None, "", ":memory:")
    if not in_memory:
        Path(database).parent.mkdir(parents=True, exist_ok=True)

    engine = create_engine(
        url,
        connect_args={"check_same_thread": False},
        poolclass=StaticPool if in_memory else None,
    )

    @event.listens_for(engine, "connect")
    def _enable_foreign_keys(dbapi_connection, _record) -> None:  # type: ignore[no-untyped-def]
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    return engine


def make_session_factory(engine: Engine) -> sessionmaker[Session]:
    # autoflush on: publishing logic queries rows it changed earlier in the same transaction.
    return sessionmaker(bind=engine, autoflush=True, expire_on_commit=False)

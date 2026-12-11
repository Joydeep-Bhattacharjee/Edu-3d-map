"""Baseline: every table in models.py, plus row level security on PostgreSQL.

Revision ID: 0001
Revises:
Create Date: 2026-12-07

RLS is here (not in a hand-run script) so a database cannot be migrated without it.
The API connects as the table owner, which bypasses RLS; anon and authenticated
(the Supabase Data API roles) get no policies and no grants, so PostgREST sees nothing.
Later migrations that add a table must enable RLS on it the same way.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = '0001'
down_revision: str | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


APP_TABLES = (
    "campus", "building", "building_department", "floor", "room", "room_alias",
    "semester", "holiday", "section", "session_section", "class_session",
    "app_user", "upload", "parsed_row", "room_override", "report", "audit_log",
)
LOCKED_TABLES = (*APP_TABLES, "alembic_version")
DATA_API_ROLES = ("anon", "authenticated")


def _is_postgres() -> bool:
    return op.get_bind().dialect.name == "postgresql"


def _existing_data_api_roles() -> list[str]:
    """Supabase creates anon/authenticated; plain Postgres (CI, local) does not have them."""
    found = op.get_bind().execute(
        sa.text("select rolname from pg_roles where rolname in ('anon', 'authenticated')")
    )
    return [row[0] for row in found]


def _lock_down() -> None:
    roles = ", ".join(_existing_data_api_roles())
    for table in LOCKED_TABLES:
        op.execute(f'alter table public."{table}" enable row level security')
        if roles:
            op.execute(f'revoke all on table public."{table}" from {roles}')
    if roles:
        op.execute(f"alter default privileges in schema public revoke all on tables from {roles}")


def _unlock() -> None:
    for table in LOCKED_TABLES:
        if table in APP_TABLES:
            continue  # dropped right after; only the surviving table needs undoing
        op.execute(f'alter table public."{table}" disable row level security')


def upgrade() -> None:
    _create_tables()
    if _is_postgres():
        _lock_down()


def downgrade() -> None:
    _drop_tables()
    if _is_postgres():
        _unlock()


def _create_tables() -> None:
    op.create_table('app_user',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('email', sa.String(length=254), nullable=False),
    sa.Column('role', sa.String(length=16), nullable=False),
    sa.Column('created_at', sa.DateTime(), nullable=False),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_app_user')),
    sa.UniqueConstraint('email', name=op.f('uq_app_user_email'))
    )
    op.create_table('campus',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('slug', sa.String(length=32), nullable=False),
    sa.Column('name', sa.String(length=120), nullable=False),
    sa.Column('calendar', sa.String(length=64), nullable=False),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_campus')),
    sa.UniqueConstraint('slug', name=op.f('uq_campus_slug'))
    )
    op.create_table('semester',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('calendar', sa.String(length=64), nullable=False),
    sa.Column('name', sa.String(length=64), nullable=False),
    sa.Column('starts_on', sa.Date(), nullable=False),
    sa.Column('ends_on', sa.Date(), nullable=False),
    sa.Column('status', sa.String(length=16), nullable=False),
    sa.Column('weekend_days', sa.String(length=32), nullable=False),
    sa.Column('opens_at', sa.Time(), nullable=False),
    sa.Column('closes_at', sa.Time(), nullable=False),
    sa.Column('has_master_routine', sa.Boolean(), nullable=False),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_semester'))
    )
    op.create_index(op.f('ix_semester_calendar'), 'semester', ['calendar'], unique=False)
    op.create_table('audit_log',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('actor_id', sa.Integer(), nullable=True),
    sa.Column('action', sa.String(length=64), nullable=False),
    sa.Column('target', sa.String(length=128), nullable=False),
    sa.Column('detail', sa.JSON(), nullable=True),
    sa.Column('at', sa.DateTime(), nullable=False),
    sa.ForeignKeyConstraint(['actor_id'], ['app_user.id'], name=op.f('fk_audit_log_actor_id_app_user'), ondelete='SET NULL'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_audit_log'))
    )
    op.create_index(op.f('ix_audit_log_at'), 'audit_log', ['at'], unique=False)
    op.create_table('building',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('campus_id', sa.Integer(), nullable=False),
    sa.Column('code', sa.String(length=32), nullable=False),
    sa.Column('name', sa.String(length=120), nullable=False),
    sa.Column('model_url', sa.String(length=500), nullable=True),
    sa.Column('footprint', sa.JSON(), nullable=True),
    sa.ForeignKeyConstraint(['campus_id'], ['campus.id'], name=op.f('fk_building_campus_id_campus'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_building')),
    sa.UniqueConstraint('campus_id', 'code', name=op.f('uq_building_campus_id_code'))
    )
    op.create_table('holiday',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('semester_id', sa.Integer(), nullable=False),
    sa.Column('date', sa.Date(), nullable=False),
    sa.Column('name', sa.String(length=120), nullable=False),
    sa.ForeignKeyConstraint(['semester_id'], ['semester.id'], name=op.f('fk_holiday_semester_id_semester'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_holiday')),
    sa.UniqueConstraint('semester_id', 'date', name=op.f('uq_holiday_semester_id_date'))
    )
    op.create_table('section',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('semester_id', sa.Integer(), nullable=False),
    sa.Column('department', sa.String(length=32), nullable=False),
    sa.Column('batch', sa.String(length=32), nullable=False),
    sa.Column('label', sa.String(length=32), nullable=False),
    sa.Column('is_expected', sa.Boolean(), nullable=False),
    sa.ForeignKeyConstraint(['semester_id'], ['semester.id'], name=op.f('fk_section_semester_id_semester'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_section')),
    sa.UniqueConstraint('semester_id', 'department', 'batch', 'label', name=op.f('uq_section_semester_id_department_batch_label'))
    )
    op.create_table('building_department',
    sa.Column('building_id', sa.Integer(), nullable=False),
    sa.Column('department', sa.String(length=32), nullable=False),
    sa.ForeignKeyConstraint(['building_id'], ['building.id'], name=op.f('fk_building_department_building_id_building'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('building_id', 'department', name=op.f('pk_building_department'))
    )
    op.create_table('floor',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('building_id', sa.Integer(), nullable=False),
    sa.Column('level', sa.Integer(), nullable=False),
    sa.Column('name', sa.String(length=64), nullable=True),
    sa.ForeignKeyConstraint(['building_id'], ['building.id'], name=op.f('fk_floor_building_id_building'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_floor')),
    sa.UniqueConstraint('building_id', 'level', name=op.f('uq_floor_building_id_level'))
    )
    op.create_table('upload',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('user_id', sa.Integer(), nullable=False),
    sa.Column('semester_id', sa.Integer(), nullable=False),
    sa.Column('section_id', sa.Integer(), nullable=True),
    sa.Column('file_hash', sa.String(length=64), nullable=True),
    sa.Column('file_path', sa.String(length=500), nullable=True),
    sa.Column('status', sa.String(length=16), nullable=False),
    sa.Column('error', sa.String(length=500), nullable=True),
    sa.Column('created_at', sa.DateTime(), nullable=False),
    sa.Column('reviewed_by', sa.Integer(), nullable=True),
    sa.Column('reviewed_at', sa.DateTime(), nullable=True),
    sa.Column('review_note', sa.String(length=500), nullable=True),
    sa.ForeignKeyConstraint(['reviewed_by'], ['app_user.id'], name=op.f('fk_upload_reviewed_by_app_user'), ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['section_id'], ['section.id'], name=op.f('fk_upload_section_id_section'), ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['semester_id'], ['semester.id'], name=op.f('fk_upload_semester_id_semester'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['user_id'], ['app_user.id'], name=op.f('fk_upload_user_id_app_user'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_upload'))
    )
    op.create_index(op.f('ix_upload_created_at'), 'upload', ['created_at'], unique=False)
    op.create_index(op.f('ix_upload_file_hash'), 'upload', ['file_hash'], unique=False)
    op.create_index(op.f('ix_upload_status'), 'upload', ['status'], unique=False)
    op.create_table('room',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('floor_id', sa.Integer(), nullable=False),
    sa.Column('building_id', sa.Integer(), nullable=False),
    sa.Column('code', sa.String(length=32), nullable=False),
    sa.Column('type', sa.String(length=32), nullable=False),
    sa.Column('capacity', sa.Integer(), nullable=True),
    sa.Column('mesh_name', sa.String(length=64), nullable=False),
    sa.Column('layout', sa.JSON(), nullable=True),
    sa.ForeignKeyConstraint(['building_id'], ['building.id'], name=op.f('fk_room_building_id_building'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['floor_id'], ['floor.id'], name=op.f('fk_room_floor_id_floor'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_room')),
    sa.UniqueConstraint('building_id', 'code', name=op.f('uq_room_building_id_code')),
    sa.UniqueConstraint('building_id', 'mesh_name', name=op.f('uq_room_building_id_mesh_name'))
    )
    op.create_table('class_session',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('semester_id', sa.Integer(), nullable=False),
    sa.Column('room_id', sa.Integer(), nullable=False),
    sa.Column('weekday', sa.Integer(), nullable=False),
    sa.Column('start_time', sa.Time(), nullable=False),
    sa.Column('end_time', sa.Time(), nullable=False),
    sa.Column('course_code', sa.String(length=32), nullable=False),
    sa.Column('teacher', sa.String(length=120), nullable=True),
    sa.Column('status', sa.String(length=16), nullable=False),
    sa.Column('confirmations', sa.Integer(), nullable=False),
    sa.Column('source', sa.String(length=16), nullable=False),
    sa.Column('created_at', sa.DateTime(), nullable=False),
    sa.ForeignKeyConstraint(['room_id'], ['room.id'], name=op.f('fk_class_session_room_id_room'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['semester_id'], ['semester.id'], name=op.f('fk_class_session_semester_id_semester'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_class_session'))
    )
    op.create_index('ix_session_lookup', 'class_session', ['semester_id', 'room_id', 'weekday'], unique=False)
    op.create_table('report',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('room_id', sa.Integer(), nullable=False),
    sa.Column('user_id', sa.Integer(), nullable=False),
    sa.Column('note', sa.String(length=500), nullable=False),
    sa.Column('status', sa.String(length=16), nullable=False),
    sa.Column('created_at', sa.DateTime(), nullable=False),
    sa.ForeignKeyConstraint(['room_id'], ['room.id'], name=op.f('fk_report_room_id_room'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['user_id'], ['app_user.id'], name=op.f('fk_report_user_id_app_user'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_report'))
    )
    op.create_index(op.f('ix_report_status'), 'report', ['status'], unique=False)
    op.create_table('room_alias',
    sa.Column('campus_id', sa.Integer(), nullable=False),
    sa.Column('alias', sa.String(length=64), nullable=False),
    sa.Column('room_id', sa.Integer(), nullable=False),
    sa.ForeignKeyConstraint(['campus_id'], ['campus.id'], name=op.f('fk_room_alias_campus_id_campus'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['room_id'], ['room.id'], name=op.f('fk_room_alias_room_id_room'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('campus_id', 'alias', name=op.f('pk_room_alias'))
    )
    op.create_table('parsed_row',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('upload_id', sa.Integer(), nullable=False),
    sa.Column('row_index', sa.Integer(), nullable=False),
    sa.Column('raw_text', sa.Text(), nullable=False),
    sa.Column('mapped_fields', sa.JSON(), nullable=False),
    sa.Column('session_id', sa.Integer(), nullable=True),
    sa.Column('issue', sa.String(length=32), nullable=True),
    sa.ForeignKeyConstraint(['session_id'], ['class_session.id'], name=op.f('fk_parsed_row_session_id_class_session'), ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['upload_id'], ['upload.id'], name=op.f('fk_parsed_row_upload_id_upload'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_parsed_row'))
    )
    op.create_index(op.f('ix_parsed_row_issue'), 'parsed_row', ['issue'], unique=False)
    op.create_table('room_override',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('room_id', sa.Integer(), nullable=False),
    sa.Column('session_id', sa.Integer(), nullable=True),
    sa.Column('date', sa.Date(), nullable=False),
    sa.Column('start_time', sa.Time(), nullable=True),
    sa.Column('end_time', sa.Time(), nullable=True),
    sa.Column('kind', sa.String(length=16), nullable=False),
    sa.Column('course_code', sa.String(length=32), nullable=True),
    sa.Column('note', sa.String(length=200), nullable=True),
    sa.Column('created_by', sa.Integer(), nullable=True),
    sa.Column('created_at', sa.DateTime(), nullable=False),
    sa.ForeignKeyConstraint(['created_by'], ['app_user.id'], name=op.f('fk_room_override_created_by_app_user'), ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['room_id'], ['room.id'], name=op.f('fk_room_override_room_id_room'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['session_id'], ['class_session.id'], name=op.f('fk_room_override_session_id_class_session'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_room_override'))
    )
    op.create_index('ix_override_day', 'room_override', ['date', 'room_id'], unique=False)
    op.create_table('session_section',
    sa.Column('session_id', sa.Integer(), nullable=False),
    sa.Column('section_id', sa.Integer(), nullable=False),
    sa.ForeignKeyConstraint(['section_id'], ['section.id'], name=op.f('fk_session_section_section_id_section'), ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['session_id'], ['class_session.id'], name=op.f('fk_session_section_session_id_class_session'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('session_id', 'section_id', name=op.f('pk_session_section'))
    )


def _drop_tables() -> None:
    op.drop_table('session_section')
    op.drop_index('ix_override_day', table_name='room_override')
    op.drop_table('room_override')
    op.drop_index(op.f('ix_parsed_row_issue'), table_name='parsed_row')
    op.drop_table('parsed_row')
    op.drop_table('room_alias')
    op.drop_index(op.f('ix_report_status'), table_name='report')
    op.drop_table('report')
    op.drop_index('ix_session_lookup', table_name='class_session')
    op.drop_table('class_session')
    op.drop_table('room')
    op.drop_index(op.f('ix_upload_status'), table_name='upload')
    op.drop_index(op.f('ix_upload_file_hash'), table_name='upload')
    op.drop_index(op.f('ix_upload_created_at'), table_name='upload')
    op.drop_table('upload')
    op.drop_table('floor')
    op.drop_table('building_department')
    op.drop_table('section')
    op.drop_table('holiday')
    op.drop_table('building')
    op.drop_index(op.f('ix_audit_log_at'), table_name='audit_log')
    op.drop_table('audit_log')
    op.drop_index(op.f('ix_semester_calendar'), table_name='semester')
    op.drop_table('semester')
    op.drop_table('campus')
    op.drop_table('app_user')

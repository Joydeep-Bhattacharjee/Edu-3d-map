"""campus.site: the 3D model of the grounds, and the places labelled on it.

Revision ID: 0003
Revises: 0002
Create Date: 2026-12-11
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0003"
down_revision: str | None = "0002"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("campus", sa.Column("site", sa.JSON(), nullable=True))


def downgrade() -> None:
    op.drop_column("campus", "site")

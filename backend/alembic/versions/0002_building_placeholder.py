"""building.is_placeholder: made-up campus data is labelled in the app (PRD section 0).

Buildings already in the database count as real: only app.seed makes placeholders.

Revision ID: 0002
Revises: 0001
Create Date: 2026-12-11
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0002"
down_revision: str | None = "0001"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("building", sa.Column("is_placeholder", sa.Boolean(), server_default=sa.false(), nullable=False))


def downgrade() -> None:
    op.drop_column("building", "is_placeholder")

"""add is_accessible to places

Revision ID: 72a0be3ff244
Revises: 8ab43d5f91f0
Create Date: 2026-11-10 19:54:14.572515

Accessibility applies to most kinds of place, so it is a column; NULL means nobody has checked yet.
Type-specific details (e.g. gender-neutral restrooms) stay child categories. See
docs/database-schema.md.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "72a0be3ff244"
down_revision: str | Sequence[str] | None = "8ab43d5f91f0"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column("places", sa.Column("is_accessible", sa.Boolean(), nullable=True))


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column("places", "is_accessible")

"""applied_jobs: the jobs a user marked as applied

Listed on the Applied page and left out of that user's searches (the index's chunks
carry job_id for the knn filter: jobs_v5).

Revision ID: 018
Revises: 017
Create Date: 2026-11-09
"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import UUID

revision: str = "018"
down_revision: Union[str, None] = "017"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "applied_jobs",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column("user_id", UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("job_id", UUID(as_uuid=True), sa.ForeignKey("jobs.id", ondelete="CASCADE"), nullable=False),
        sa.Column("applied_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("user_id", "job_id", name="uq_applied_jobs_user_job"),
    )
    op.create_index("ix_applied_jobs_user_id", "applied_jobs", ["user_id"])


def downgrade() -> None:
    op.drop_index("ix_applied_jobs_user_id", table_name="applied_jobs")
    op.drop_table("applied_jobs")

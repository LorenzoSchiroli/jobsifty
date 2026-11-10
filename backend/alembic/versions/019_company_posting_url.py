"""jobs.company_posting_url: the job on the employer's own site or ATS

Ingestion fills it when a board's apply link (Indeed, LinkedIn) or the job's own URL
(freehire's ATS listings) belongs to the company; the job board's page stays in `url`.

Revision ID: 019
Revises: 018
Create Date: 2026-11-09
"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa

revision: str = "019"
down_revision: Union[str, None] = "018"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("jobs", sa.Column("company_posting_url", sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column("jobs", "company_posting_url")

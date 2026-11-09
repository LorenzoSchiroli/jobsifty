"""The jobs a user marked as applied: their searches leave them out."""
import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.models import AppliedJob


async def applied_job_ids(session: AsyncSession, user_id: uuid.UUID) -> frozenset[str]:
    """The ids of the user's applied jobs, as the index stores them (str), for the search's exclude."""
    rows = await session.execute(select(AppliedJob.job_id).where(AppliedJob.user_id == user_id))
    return frozenset(str(job_id) for job_id in rows.scalars())

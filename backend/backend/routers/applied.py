import uuid
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel
from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from backend.auth.dependencies import get_current_user
from backend.database import get_session
from backend.models import AppliedJob, Company, Job, User

router = APIRouter(prefix="/me", tags=["applied jobs"])


class AppliedJobItem(BaseModel):
    """An applied job for the Applied page: enough to list it and link the job and company pages."""
    job_id: uuid.UUID
    title: str
    url: str
    company_posting_url: str | None = None
    location: str | None = None
    posted_at: datetime | None = None
    company_id: uuid.UUID
    company_name: str
    applied_at: datetime


@router.get("/applied", response_model=list[AppliedJobItem])
async def list_applied(current_user: User = Depends(get_current_user), session: AsyncSession = Depends(get_session)):
    """The user's applied jobs, the most recently marked first (whatever their age: the list is a record)."""
    rows = await session.execute(
        select(AppliedJob.applied_at, Job, Company.name)
        .join(Job, AppliedJob.job_id == Job.id).join(Company, Job.company_id == Company.id)
        .where(AppliedJob.user_id == current_user.id)
        .order_by(AppliedJob.applied_at.desc(), AppliedJob.id)
    )
    return [
        AppliedJobItem(job_id=job.id, title=job.title, url=job.url, company_posting_url=job.company_posting_url,
                       location=job.location, posted_at=job.posted_at,
                       company_id=job.company_id, company_name=company_name, applied_at=applied_at)
        for applied_at, job, company_name in rows
    ]


@router.put("/applied/{job_id}", status_code=204)
async def mark_applied(job_id: uuid.UUID, current_user: User = Depends(get_current_user),
                       session: AsyncSession = Depends(get_session)):
    """Marks the job as applied; marking it again changes nothing."""
    if await session.get(Job, job_id) is None:
        raise HTTPException(status_code=404, detail="not found")
    await session.execute(insert(AppliedJob).values(id=uuid.uuid4(), user_id=current_user.id, job_id=job_id)
                          .on_conflict_do_nothing(constraint="uq_applied_jobs_user_job"))
    await session.commit()
    return Response(status_code=204)


@router.delete("/applied/{job_id}", status_code=204)
async def unmark_applied(job_id: uuid.UUID, current_user: User = Depends(get_current_user),
                         session: AsyncSession = Depends(get_session)):
    """Un-marks the job (the next searches show it again); a job not marked is a no-op."""
    await session.execute(delete(AppliedJob).where(AppliedJob.user_id == current_user.id, AppliedJob.job_id == job_id))
    await session.commit()
    return Response(status_code=204)


@router.delete("/applied", status_code=204)
async def unmark_all_applied(current_user: User = Depends(get_current_user), session: AsyncSession = Depends(get_session)):
    await session.execute(delete(AppliedJob).where(AppliedJob.user_id == current_user.id))
    await session.commit()
    return Response(status_code=204)

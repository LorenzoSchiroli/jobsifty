import uuid
from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from backend.auth.dependencies import get_current_user, require_ingest_token
from backend.database import get_session
from backend.live import live_since
from backend.models import AppliedJob, Company, Job, Outbox, User
from backend.schemas import (
    JobDetail, JobListItem, JobListResponse, JobRequest, JobResponse, StoredJob,
)
from backend.routers.companies import _normalize, _is_empty

router = APIRouter(prefix="/jobs", tags=["jobs"])

# Fields ingestion derives deterministically from the description. A post that
# carries a description overwrites them outright (even with empty values), so
# re-posting a job applies the current rules; a post without one only fills
# fields that are still empty, so a failed description fetch can't wipe them.
_DERIVED_FIELDS = (
    "employment_type", "location_type", "office", "seniority", "salary_range",
    "languages_required", "text_language", "chunks",
)


@router.post("/", response_model=JobResponse, status_code=201, dependencies=[Depends(require_ingest_token)])
async def upsert_job(body: JobRequest, response: Response, session: AsyncSession = Depends(get_session)):
    normalized_company = _normalize(body.company_name)
    company_result = await session.execute(select(Company).where(Company.name == normalized_company))
    company = company_result.scalar_one_or_none()
    if company is None:
        try:
            company = Company(name=normalized_company)
            session.add(company)
            await session.flush()
        except IntegrityError:
            await session.rollback()
            result = await session.execute(select(Company).where(Company.name == normalized_company))
            company = result.scalar_one()

    job_result = await session.execute(select(Job).where(Job.url == body.url))
    job = job_result.scalar_one_or_none()

    job_data = body.model_dump(exclude={"company_name"})
    if body.chunks is not None:
        # only the summary chunk carries its flag
        job_data["chunks"] = [c.model_dump(exclude_defaults=True) for c in body.chunks]

    if job is None:
        job = Job(company_id=company.id, **job_data)
        session.add(job)
        response.status_code = 201
    else:
        overwrite = _DERIVED_FIELDS if body.description and body.description.strip() else ()
        for field, value in job_data.items():
            if field in overwrite:
                setattr(job, field, value)
            elif field != "url" and not _is_empty(value) and _is_empty(getattr(job, field)):
                setattr(job, field, value)
        response.status_code = 200

    await session.flush()

    session.add(Outbox(
        event_type="job_upserted",
        entity_id=job.id,
    ))

    await session.commit()
    await session.refresh(job)
    return job


@router.get("/", response_model=JobListResponse)
async def list_jobs(
    after: uuid.UUID | None = None,
    limit: int = Query(500, ge=1, le=1000),
    session: AsyncSession = Depends(get_session),
):
    stmt = (
        select(Job, Company.name)
        .join(Company, Job.company_id == Company.id)
        .order_by(Job.id)
        .limit(limit)
    )
    if after is not None:
        stmt = stmt.where(Job.id > after)
    rows = (await session.execute(stmt)).all()
    items = [
        JobListItem(
            id=job.id, url=job.url, title=job.title, company_name=company_name,
            location=job.location, source=job.source, posted_at=job.posted_at,
            description=job.description,
        )
        for job, company_name in rows
    ]
    next_after = items[-1].id if len(items) == limit else None
    return JobListResponse(items=items, next_after=next_after)


@router.get("/stored", response_model=list[StoredJob])
async def stored_jobs(session: AsyncSession = Depends(get_session)):
    """The jobs stored within the live window. Ingestion skips a scraped job whose URL,
    or whose title + company (the same job reposted or listed under another URL), is
    among them, instead of fetching, parsing and embedding it again."""
    rows = await session.execute(
        select(Job.url, Job.title, Company.name)
        .join(Company, Job.company_id == Company.id)
        .where(Job.created_at >= live_since())
    )
    return [StoredJob(url=url, title=title, company_name=company) for url, title, company in rows]


@router.get("/{job_id}", response_model=JobDetail)
async def get_job(job_id: uuid.UUID, current_user: User = Depends(get_current_user),
                  session: AsyncSession = Depends(get_session)):
    """The job page: the job with its company's id and name, for the link to the company page, and
    whether the user marked it as applied."""
    applied = select(AppliedJob.id).where(AppliedJob.job_id == Job.id, AppliedJob.user_id == current_user.id).exists()
    row = (await session.execute(
        select(Job, Company.name, applied).join(Company, Job.company_id == Company.id).where(Job.id == job_id)
    )).one_or_none()
    if row is None:
        raise HTTPException(status_code=404, detail="not found")
    job, company_name, is_applied = row
    return JobDetail.model_validate(job).model_copy(update={"company_name": company_name, "applied": is_applied})

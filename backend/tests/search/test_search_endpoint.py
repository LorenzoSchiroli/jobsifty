import uuid
from unittest.mock import AsyncMock, MagicMock, patch
import pytest_asyncio
from httpx import AsyncClient, ASGITransport
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker

from backend.main import app
from backend.database import get_session
from backend.search.models_lifecycle import get_biencoder, get_reranker
from backend.opensearch_client import get_opensearch
from backend.auth.dependencies import get_current_user
from backend.models import ApplicantProfile, Company, Job, User


@pytest_asyncio.fixture
async def search_client(engine):
    factory = async_sessionmaker(engine, expire_on_commit=False)

    # Create a real user + applicant profile in the DB so the endpoint can find it
    user_id = uuid.uuid4()
    async with factory() as session:
        user = User(id=user_id, username="testuser", password_hash="x")
        session.add(user)
        await session.flush()
        profile = ApplicantProfile(user_id=user_id, cv_text="5yr Python dev")
        session.add(profile)
        await session.commit()

    mock_user = User(id=user_id, username="testuser", password_hash="x")

    async def override_session():
        async with factory() as session:
            yield session

    mock_biencoder = MagicMock()
    encode_result = MagicMock()
    encode_result.tolist.return_value = [0.0] * 384
    mock_biencoder.encode.return_value = encode_result
    mock_reranker = MagicMock()
    mock_reranker.predict.return_value = [0.9]
    mock_os = AsyncMock()

    app.dependency_overrides[get_session] = override_session
    app.dependency_overrides[get_biencoder] = lambda: mock_biencoder
    app.dependency_overrides[get_reranker] = lambda: mock_reranker
    app.dependency_overrides[get_opensearch] = lambda: mock_os
    app.dependency_overrides[get_current_user] = lambda: mock_user

    with patch("backend.main.init_models"), \
         patch("backend.main.init_opensearch", new_callable=AsyncMock):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
            yield ac, mock_os, factory

    app.dependency_overrides.clear()


async def test_search_returns_200_with_ranked_jobs(search_client):
    ac, mock_os, factory = search_client
    job_id = uuid.uuid4()

    async with factory() as session:
        company = Company(name="acme")
        session.add(company)
        await session.flush()
        session.add(Job(id=job_id, url="https://ex.com/1", title="ML Engineer", company_id=company.id))
        await session.commit()

    mock_os.search.return_value = {
        "hits": {"hits": [{"_source": {"job_id": str(job_id), "title": "ml engineer"}}]}
    }

    resp = await ac.post("/jobs/search", json={"query": "ml engineer"})
    assert resp.status_code == 200
    data = resp.json()["results"]
    assert len(data) == 1
    assert data[0]["id"] == str(job_id)
    assert data[0]["company"]["name"] == "acme"


async def test_search_streams_its_steps_then_the_jobs(search_client):
    import json

    ac, mock_os, factory = search_client
    job_id = uuid.uuid4()
    async with factory() as session:
        company = Company(name="acme")
        session.add(company)
        await session.flush()
        session.add(Job(id=job_id, url="https://ex.com/1", title="ML Engineer", company_id=company.id))
        await session.commit()
    mock_os.search.return_value = {"hits": {"hits": [{"_source": {"job_id": str(job_id), "title": "ml engineer"}}]}}

    resp = await ac.post("/jobs/search", json={"query": "ml engineer"}, headers={"Accept": "application/x-ndjson"})
    lines = [json.loads(line) for line in resp.text.splitlines()]
    assert lines[:-1] == [{"status": "Searching jobs"}, {"status": "Ranking 1 match"}, {"status": "Loading results"}]
    assert [j["id"] for j in lines[-1]["result"]["results"]] == [str(job_id)]


async def test_search_returns_empty_list_when_no_hits(search_client):
    ac, mock_os, _ = search_client
    mock_os.search.return_value = {"hits": {"hits": []}}
    resp = await ac.post("/jobs/search", json={"query": "q"})
    assert resp.status_code == 200
    assert resp.json()["results"] == []


async def test_search_returns_the_active_filters(search_client):
    ac, mock_os, _ = search_client
    mock_os.search.return_value = {"hits": {"hits": []}}
    soft = (await ac.post("/jobs/search", json={"query": "senior remote ml engineer"})).json()["filters"]
    assert soft == {"required": ["posted in the last 3 days"], "preferred": ["senior", "remote"]}
    strict = (await ac.post("/jobs/search", json={"query": "strictly remote ml engineer"})).json()["filters"]
    assert strict == {"required": ["remote", "posted in the last 3 days"], "preferred": []}


async def test_search_works_without_cv(engine):
    factory = async_sessionmaker(engine, expire_on_commit=False)

    user_id = uuid.uuid4()
    async with factory() as session:
        user = User(id=user_id, username="testuser_nocv", password_hash="x")
        session.add(user)
        await session.commit()

    mock_user = User(id=user_id, username="testuser_nocv", password_hash="x")

    async def override_session():
        async with factory() as session:
            yield session

    mock_biencoder = MagicMock()
    encode_result = MagicMock()
    encode_result.tolist.return_value = [0.0] * 384
    mock_biencoder.encode.return_value = encode_result
    mock_reranker = MagicMock()
    mock_reranker.predict.return_value = [0.9]
    mock_os = AsyncMock()
    mock_os.search.return_value = {"hits": {"hits": []}}

    app.dependency_overrides[get_session] = override_session
    app.dependency_overrides[get_biencoder] = lambda: mock_biencoder
    app.dependency_overrides[get_reranker] = lambda: mock_reranker
    app.dependency_overrides[get_opensearch] = lambda: mock_os
    app.dependency_overrides[get_current_user] = lambda: mock_user

    with patch("backend.main.init_models"), \
         patch("backend.main.init_opensearch", new_callable=AsyncMock):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
            resp = await ac.post("/jobs/search", json={"query": "ml engineer"})

    app.dependency_overrides.clear()
    assert resp.status_code == 200
    assert resp.json()["results"] == []


async def test_search_runs_cpu_work_in_thread(search_client):
    ac, mock_os, _ = search_client
    mock_os.search.return_value = {"hits": {"hits": []}}

    async def passthrough(fn, *args, **kwargs):
        return fn(*args, **kwargs)

    with patch("backend.routers.search.asyncio.to_thread", new=AsyncMock(side_effect=passthrough)) as to_thread:
        resp = await ac.post("/jobs/search", json={"query": "q"})
    assert resp.status_code == 200
    assert to_thread.await_count == 2


async def test_search_saves_the_query_in_the_history(search_client):
    from backend.search.history import recent

    ac, mock_os, factory = search_client
    mock_os.search.return_value = {"hits": {"hits": []}}
    await ac.post("/jobs/search", json={"query": "  senior ml engineer in Munich  "})
    async with factory() as session:
        user_id = (await session.execute(select(User.id))).scalar_one()
        assert [h.query for h in await recent(session, user_id)] == ["senior ml engineer in Munich"]


async def test_search_leaves_out_the_users_applied_jobs(search_client):
    from backend.models import AppliedJob

    ac, mock_os, factory = search_client
    async with factory() as session:
        company = Company(name="acme")
        session.add(company)
        await session.flush()
        job = Job(url="https://ex.com/applied", title="ML Engineer", company_id=company.id)
        session.add(job)
        await session.flush()
        user_id = (await session.execute(select(User.id))).scalar_one()
        session.add(AppliedJob(user_id=user_id, job_id=job.id))
        await session.commit()
    mock_os.search.return_value = {"hits": {"hits": []}}
    await ac.post("/jobs/search", json={"query": "ml engineer"})
    body = mock_os.search.call_args.kwargs["body"]
    assert body["query"]["hybrid"]["queries"][0]["bool"]["must_not"] == [{"terms": {"job_id": [str(job.id)]}}]

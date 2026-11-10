async def _job(client, n: int, company: str = "Acme") -> dict:
    return (await client.post("/jobs/", json={
        "url": f"https://example.com/applied/{n}", "title": f"Engineer {n}", "company_name": company,
        "location": "Berlin, Germany",
    })).json()


async def test_applied_endpoints_need_login(client):
    job = await _job(client, 1)
    assert (await client.get("/me/applied")).status_code == 401
    assert (await client.put(f"/me/applied/{job['id']}")).status_code == 401
    assert (await client.delete("/me/applied")).status_code == 401


async def test_mark_list_unmark(client, user_headers):
    first, second = await _job(client, 1), await _job(client, 2, "Globex")

    assert (await client.put(f"/me/applied/{first['id']}", headers=user_headers)).status_code == 204
    assert (await client.put(f"/me/applied/{second['id']}", headers=user_headers)).status_code == 204
    assert (await client.put(f"/me/applied/{second['id']}", headers=user_headers)).status_code == 204  # again: no-op

    items = (await client.get("/me/applied", headers=user_headers)).json()
    assert [i["job_id"] for i in items] == [second["id"], first["id"]]
    assert items[0]["title"] == "Engineer 2" and items[0]["company_name"] == "globex"
    assert items[0]["company_id"] == second["company_id"] and items[0]["location"] == "Berlin, Germany"
    assert items[0]["company_posting_url"] is None

    assert (await client.get(f"/jobs/{first['id']}", headers=user_headers)).json()["applied"] is True
    assert (await client.delete(f"/me/applied/{first['id']}", headers=user_headers)).status_code == 204
    assert (await client.get(f"/jobs/{first['id']}", headers=user_headers)).json()["applied"] is False
    assert [i["job_id"] for i in (await client.get("/me/applied", headers=user_headers)).json()] == [second["id"]]

    assert (await client.delete("/me/applied", headers=user_headers)).status_code == 204
    assert (await client.get("/me/applied", headers=user_headers)).json() == []


async def test_marking_an_unknown_job_is_404(client, user_headers):
    resp = await client.put("/me/applied/00000000-0000-0000-0000-000000000000", headers=user_headers)
    assert resp.status_code == 404


async def test_applied_jobs_are_per_user(client, user_headers):
    job = await _job(client, 1)
    await client.put(f"/me/applied/{job['id']}", headers=user_headers)
    other = (await client.post("/auth/register", json={"username": "other", "password": "pw"})).json()
    other_headers = {"Authorization": f"Bearer {other['access_token']}"}
    assert (await client.get("/me/applied", headers=other_headers)).json() == []
    assert (await client.get(f"/jobs/{job['id']}", headers=other_headers)).json()["applied"] is False
    await client.delete("/me/applied", headers=other_headers)  # clears only the other user's
    assert len((await client.get("/me/applied", headers=user_headers)).json()) == 1

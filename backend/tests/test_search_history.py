import uuid

from sqlalchemy import select

from backend.models import SearchHistory, User
from backend.search.history import KEEP, recent, remember


async def _user(db_session, name="history-user") -> uuid.UUID:
    user = User(username=name, password_hash="x")
    db_session.add(user)
    await db_session.commit()
    return user.id


async def test_remember_keeps_the_newest_five_once_each(db_session):
    user_id = await _user(db_session)
    for q in ["one", "two", "three", "four", "five", "six", "  three  ", ""]:
        await remember(db_session, user_id, q)
    assert [h.query for h in await recent(db_session, user_id)] == ["three", "six", "five", "four", "two"]
    assert len((await db_session.execute(select(SearchHistory))).scalars().all()) == KEEP


async def test_history_is_per_user(db_session):
    a, b = await _user(db_session, "a"), await _user(db_session, "b")
    await remember(db_session, a, "only a")
    assert await recent(db_session, b) == []


async def test_history_endpoints_need_login(client):
    assert (await client.get("/me/search-history")).status_code == 401
    assert (await client.delete("/me/search-history")).status_code == 401


async def test_read_delete_and_clear(client, user_headers, db_session):
    user_id = (await client.get("/auth/me", headers=user_headers)).json()["id"]
    for q in ["first", "second", "third"]:
        await remember(db_session, uuid.UUID(user_id), q)

    items = (await client.get("/me/search-history", headers=user_headers)).json()
    assert [i["query"] for i in items] == ["third", "second", "first"]

    assert (await client.delete(f"/me/search-history/{items[1]['id']}", headers=user_headers)).status_code == 204
    assert (await client.delete(f"/me/search-history/{items[1]['id']}", headers=user_headers)).status_code == 404
    assert [i["query"] for i in (await client.get("/me/search-history", headers=user_headers)).json()] == ["third", "first"]

    assert (await client.delete("/me/search-history", headers=user_headers)).status_code == 204
    assert (await client.get("/me/search-history", headers=user_headers)).json() == []


async def test_another_users_item_cannot_be_deleted(client, user_headers, db_session):
    other = await _user(db_session, "other")
    await remember(db_session, other, "private")
    item = (await recent(db_session, other))[0]
    assert (await client.delete(f"/me/search-history/{item.id}", headers=user_headers)).status_code == 404
    assert [h.query for h in await recent(db_session, other)] == ["private"]

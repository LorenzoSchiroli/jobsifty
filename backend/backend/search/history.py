"""A user's last search queries, so a long one is not lost: saved when a search starts (basic
or agent, the agent's questions' answers not), the same text kept once and moved to the top,
only the newest `KEEP` kept."""
import logging
import uuid

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.models import SearchHistory

logger = logging.getLogger(__name__)

KEEP = 5


async def remember(session: AsyncSession, user_id: uuid.UUID, query: str) -> None:
    """Saves the query as the newest; a failure is logged and never fails the search."""
    text = query.strip()
    if not text:
        return
    try:
        # A savepoint: a failure rolls back only this, not what the request loaded (its user).
        async with session.begin_nested():
            await session.execute(delete(SearchHistory).where(
                SearchHistory.user_id == user_id, SearchHistory.query == text))
            session.add(SearchHistory(user_id=user_id, query=text))
            await session.flush()
            newest = (select(SearchHistory.id).where(SearchHistory.user_id == user_id)
                      .order_by(SearchHistory.created_at.desc(), SearchHistory.id).limit(KEEP))
            await session.execute(delete(SearchHistory).where(
                SearchHistory.user_id == user_id, SearchHistory.id.not_in(newest.scalar_subquery())))
        await session.commit()
    except Exception:
        logger.exception("could not save the search query to the history")


async def recent(session: AsyncSession, user_id: uuid.UUID) -> list[SearchHistory]:
    rows = await session.execute(
        select(SearchHistory).where(SearchHistory.user_id == user_id)
        .order_by(SearchHistory.created_at.desc(), SearchHistory.id).limit(KEEP))
    return list(rows.scalars())

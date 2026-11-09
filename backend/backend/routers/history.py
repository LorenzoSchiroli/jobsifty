import uuid
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel
from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncSession

from backend.auth.dependencies import get_current_user
from backend.database import get_session
from backend.models import SearchHistory, User
from backend.search.history import recent

router = APIRouter(prefix="/me", tags=["search history"])


class SearchHistoryItem(BaseModel):
    id: uuid.UUID
    query: str
    created_at: datetime

    model_config = {"from_attributes": True}


@router.get("/search-history", response_model=list[SearchHistoryItem])
async def read_search_history(current_user: User = Depends(get_current_user),
                              session: AsyncSession = Depends(get_session)):
    """The user's last searches, newest first (the searches save them: backend/search/history.py)."""
    return await recent(session, current_user.id)


@router.delete("/search-history/{item_id}", status_code=204)
async def delete_search_history_item(item_id: uuid.UUID, current_user: User = Depends(get_current_user),
                                     session: AsyncSession = Depends(get_session)):
    result = await session.execute(delete(SearchHistory).where(
        SearchHistory.id == item_id, SearchHistory.user_id == current_user.id))
    await session.commit()
    if result.rowcount == 0:
        raise HTTPException(status_code=404, detail="not found")
    return Response(status_code=204)


@router.delete("/search-history", status_code=204)
async def clear_search_history(current_user: User = Depends(get_current_user),
                               session: AsyncSession = Depends(get_session)):
    await session.execute(delete(SearchHistory).where(SearchHistory.user_id == current_user.id))
    await session.commit()
    return Response(status_code=204)

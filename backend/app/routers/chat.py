from fastapi import APIRouter

from app import chat_reply
from app.chat_search import load_places
from app.core.db import DbSession
from app.schemas.chat import ChatRequest, ChatResponse, Suggestion

router = APIRouter(prefix="/chat", tags=["chat"])


@router.post("", response_model=ChatResponse)
def chat(request: ChatRequest, db: DbSession):
    matches, _missing, reply = chat_reply.answer(request.message, request.history, load_places(db))
    suggestions = [
        Suggestion(name=place.name, building_id=place.building_id, detail=place.detail or place.category)
        for place in matches
    ]
    return ChatResponse(reply=reply, suggestions=suggestions)

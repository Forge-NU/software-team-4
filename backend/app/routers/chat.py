from fastapi import APIRouter

from app.data.chat import canned_reply
from app.schemas.chat import ChatRequest, ChatResponse

router = APIRouter(prefix="/chat", tags=["chat"])


@router.post("", response_model=ChatResponse)
def chat(request: ChatRequest):
    # history is accepted now so the frontend can start sending it. The agent will use it later.
    return canned_reply(request.message)

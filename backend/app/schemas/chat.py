from typing import Annotated, Literal

from pydantic import BaseModel, StringConstraints

# Blank or whitespace-only messages fail validation, so FastAPI returns 422.
MessageText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]


class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str


class ChatRequest(BaseModel):
    message: MessageText
    history: list[ChatMessage] = []


class Suggestion(BaseModel):
    name: str
    building_id: int
    detail: str


class ChatResponse(BaseModel):
    """The real chatbot has to return this same shape."""

    reply: str
    suggestions: list[Suggestion] = []

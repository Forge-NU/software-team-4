from datetime import date

from pgvector.sqlalchemy import Vector
from sqlalchemy import Date, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base
from app.embeddings import EMBEDDING_DIMENSIONS


class CampusDocument(Base):
    """One chunk of text from backend/data/knowledge/ and its embedding."""

    __tablename__ = "campus_documents"

    document_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    embedding: Mapped[list[float]] = mapped_column(
        Vector(EMBEDDING_DIMENSIONS), nullable=False
    )
    source_url: Mapped[str] = mapped_column(String, nullable=False)
    # Optional: set when the text is about one building. Cleared if the building is deleted.
    building_id: Mapped[int | None] = mapped_column(
        ForeignKey("buildings.building_id", ondelete="SET NULL"), index=True
    )
    # When someone last checked the text against its source.
    last_updated: Mapped[date] = mapped_column(Date, nullable=False)

"""Search the campus knowledge base loaded by app/ingest_knowledge.py."""

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.db import SessionLocal
from app.embeddings import embed_query
from app.models import CampusDocument

NO_RESULTS = "NO_RESULTS: the campus knowledge base has nothing for this question."


def search(db: Session, query: str, limit: int = 3) -> list[CampusDocument]:
    """The chunks closest in meaning to the query, best match first."""
    embedding = embed_query(query)
    distance = CampusDocument.embedding.cosine_distance(embedding)
    return list(db.scalars(select(CampusDocument).order_by(distance).limit(limit)))


# Written to be an agent tool: LangChain uses the docstring as the tool's description,
# so the agent can add it with `tool(search_campus_info)`.
def search_campus_info(query: str) -> str:
    """Search Northeastern campus info for questions that aren't just about where something is,
    like how the Husky Card, Dining Dollars, printing, Wi-Fi, or campus safety services work,
    and what a building offers. Returns the best matching passages, each with its source URL."""
    with SessionLocal() as db:
        documents = search(db, query)
    if not documents:
        return NO_RESULTS
    return "\n\n".join(
        f"[{i}] {doc.content}\nSource: {doc.source_url} (last updated {doc.last_updated})"
        for i, doc in enumerate(documents, start=1)
    )

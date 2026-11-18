"""Load the text files in backend/data/knowledge/ into the campus_documents table.

Run from backend/ after `alembic upgrade head`, with Ollama running:

    python -m app.ingest_knowledge

Each file starts with a few header lines, then a blank line, then a title line and the text:

    source_url: https://huskycard.northeastern.edu/print-allowance
    last_updated: 2026-11-18
    building_id: 1

    # Print allowance

    Every student gets...

building_id is optional. Every file is embedded first, then the table is emptied and reloaded in
one transaction, so it's safe to re-run after editing files. If anything fails, nothing changes.
"""

import sys
from datetime import date
from pathlib import Path

from sqlalchemy import Connection, delete, insert

from app.core.db import engine
from app.embeddings import EmbeddingError, embed_documents
from app.models import CampusDocument

KNOWLEDGE_DIR = Path(__file__).resolve().parents[1] / "data" / "knowledge"
MAX_CHUNK_CHARS = 1000


class KnowledgeError(Exception):
    pass

def read_file(path: Path) -> tuple[dict[str, str], str]:
    """Split a knowledge file into its header (as a dict) and its body."""
    header_text, _, body = path.read_text(encoding="utf-8").partition("\n\n")
    header = {}
    for line in header_text.splitlines():
        key, _, value = line.partition(":")
        header[key.strip()] = value.strip()
    for required in ("source_url", "last_updated"):
        if not header.get(required):
            raise KnowledgeError(f"{path.name}: missing {required} in the header")
    return header, body.strip()

def chunk_text(text: str) -> list[str]:
    """Group paragraphs into chunks of up to MAX_CHUNK_CHARS. A longer paragraph stays whole."""
    chunks = []
    current = ""
    for paragraph in text.split("\n\n"):
        paragraph = paragraph.strip()
        if not paragraph:
            continue
        if current and len(current) + len(paragraph) + 2 > MAX_CHUNK_CHARS:
            chunks.append(current)
            current = paragraph
        else:
            current = f"{current}\n\n{paragraph}" if current else paragraph
    if current:
        chunks.append(current)
    return chunks

def load_documents(knowledge_dir: Path = KNOWLEDGE_DIR) -> list[dict]:
    """Read, chunk, and embed every .md and .txt file. Returns rows ready to insert."""
    rows = []
    paths = sorted(p for p in knowledge_dir.iterdir() if p.suffix in (".md", ".txt"))
    for path in paths:
        header, body = read_file(path)
        # Every chunk starts with the file's title, so a chunk still makes sense on its own.
        title, _, text = body.partition("\n")
        building_id = header.get("building_id")
        for chunk in chunk_text(text):
            rows.append(
                {
                    "content": f"{title}\n\n{chunk}",
                    "source_url": header["source_url"],
                    "building_id": int(building_id) if building_id else None,
                    "last_updated": date.fromisoformat(header["last_updated"]),
                }
            )

    embeddings = embed_documents([row["content"] for row in rows])
    for row, embedding in zip(rows, embeddings, strict=True):
        row["embedding"] = embedding
    return rows

def replace_documents(conn: Connection, rows: list[dict]) -> None:
    conn.execute(delete(CampusDocument))
    if rows:
        conn.execute(insert(CampusDocument), rows)

def main() -> None:
    try:
        rows = load_documents()
    except (KnowledgeError, EmbeddingError) as exc:
        sys.exit(f"Ingestion failed, no changes were made: {exc}")
    with engine.begin() as conn:
        replace_documents(conn, rows)
    print(f"Loaded {len(rows)} chunks from {KNOWLEDGE_DIR}")


if __name__ == "__main__":
    main()

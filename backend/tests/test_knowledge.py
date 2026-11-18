from contextlib import nullcontext
from datetime import date

import pytest
from sqlalchemy import func, select

from app import ingest_knowledge, knowledge
from app.embeddings import EMBEDDING_DIMENSIONS
from app.ingest_knowledge import (
    KNOWLEDGE_DIR,
    KnowledgeError,
    chunk_text,
    load_documents,
    read_file,
    replace_documents,
)
from app.models import CampusDocument


def vector(index):
    """A fake embedding that only matches other vectors with the same index."""
    v = [0.0] * EMBEDDING_DIMENSIONS
    v[index] = 1.0
    return v


def write(path, text):
    path.write_text(text, encoding="utf-8")
    return path


def test_short_text_is_one_chunk():
    assert chunk_text("First paragraph.\n\nSecond paragraph.") == [
        "First paragraph.\n\nSecond paragraph."
    ]


def test_long_text_splits_between_paragraphs():
    paragraph = "x" * 600
    chunks = chunk_text(f"{paragraph}\n\n{paragraph}\n\n{paragraph}")
    assert chunks == [paragraph, paragraph, paragraph]


def test_paragraph_longer_than_the_limit_stays_whole():
    paragraph = "x" * 1500
    assert chunk_text(paragraph) == [paragraph]


def test_read_file(tmp_path):
    path = write(
        tmp_path / "doc.md",
        "source_url: https://example.edu\nlast_updated: 2026-11-18\nbuilding_id: 1\n\n# Title\n\nBody",
    )
    header, body = read_file(path)
    assert header == {
        "source_url": "https://example.edu",
        "last_updated": "2026-11-18",
        "building_id": "1",
    }
    assert body == "# Title\n\nBody"


def test_read_file_needs_a_source(tmp_path):
    path = write(tmp_path / "doc.md", "last_updated: 2026-11-18\n\n# Title\n\nBody")
    with pytest.raises(KnowledgeError, match="source_url"):
        read_file(path)


def test_every_knowledge_file_has_a_header_and_title():
    paths = list(KNOWLEDGE_DIR.glob("*.md"))
    assert paths
    for path in paths:
        header, body = read_file(path)
        assert header["source_url"].startswith("https://"), path.name
        date.fromisoformat(header["last_updated"])
        assert body.startswith("# "), path.name


def test_load_documents(tmp_path, monkeypatch):
    monkeypatch.setattr(
        ingest_knowledge, "embed_documents", lambda texts: [vector(0) for _ in texts]
    )
    write(
        tmp_path / "printing.md",
        "source_url: https://example.edu/print\nlast_updated: 2026-11-18\n\n# Printing\n\nYou get $120.",
    )
    write(
        tmp_path / "library.txt",
        "source_url: https://example.edu/lib\nlast_updated: 2026-11-01\nbuilding_id: 1\n\n# Library\n\nOpen late.",
    )
    write(tmp_path / "notes.json", "{}")

    rows = load_documents(tmp_path)

    assert [row["content"] for row in rows] == [
        "# Library\n\nOpen late.",
        "# Printing\n\nYou get $120.",
    ]
    assert rows[0]["building_id"] == 1
    assert rows[0]["last_updated"] == date(2026, 11, 1)
    assert rows[1]["building_id"] is None
    assert rows[1]["embedding"] == vector(0)


def make_row(content, index, building_id=None):
    return {
        "content": content,
        "embedding": vector(index),
        "source_url": f"https://example.edu/{index}",
        "building_id": building_id,
        "last_updated": date(2026, 11, 18),
    }


def test_rerunning_ingestion_replaces_rows(db):
    rows = [make_row("Dining Dollars", 1), make_row("Snell Library", 2, building_id=1)]
    replace_documents(db.connection(), rows)
    replace_documents(db.connection(), rows)
    assert db.scalar(select(func.count()).select_from(CampusDocument)) == 2


def test_search_returns_the_closest_match_first(db, monkeypatch):
    replace_documents(
        db.connection(),
        [make_row("Dining Dollars", 1), make_row("Printing", 2), make_row("Wi-Fi", 3)],
    )
    monkeypatch.setattr(knowledge, "embed_query", lambda query: vector(2))

    results = knowledge.search(db, "how do I print?", limit=2)

    assert results[0].content == "Printing"
    assert len(results) == 2


def test_search_campus_info_includes_sources(db, monkeypatch):
    replace_documents(db.connection(), [make_row("You get $120 to print.", 2)])
    monkeypatch.setattr(knowledge, "embed_query", lambda query: vector(2))
    monkeypatch.setattr(knowledge, "SessionLocal", lambda: nullcontext(db))

    answer = knowledge.search_campus_info("how do I print?")

    assert answer == (
        "[1] You get $120 to print.\n"
        "Source: https://example.edu/2 (last updated 2026-11-18)"
    )


def test_search_campus_info_with_nothing_loaded(db, monkeypatch):
    replace_documents(db.connection(), [])
    monkeypatch.setattr(knowledge, "embed_query", lambda query: vector(2))
    monkeypatch.setattr(knowledge, "SessionLocal", lambda: nullcontext(db))

    assert knowledge.search_campus_info("anything") == knowledge.NO_RESULTS

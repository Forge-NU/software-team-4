"""Turns text into embeddings (lists of numbers) using the model in .env, served by Ollama."""

import httpx

from app.core.config import settings

# nomic-embed-text returns 768 numbers per text. campus_documents.embedding has the same size.
EMBEDDING_DIMENSIONS = 768

# nomic-embed-text gives better matches when told whether text is being stored or searched for.
DOCUMENT_PREFIX = "search_document: "
QUERY_PREFIX = "search_query: "


class EmbeddingError(Exception):
    pass


def embed_texts(texts: list[str]) -> list[list[float]]:
    url = f"{settings.ollama_base_url}/api/embed"
    try:
        response = httpx.post(
            url, json={"model": settings.embedding_model, "input": texts}, timeout=120
        )
    except httpx.HTTPError as exc:
        raise EmbeddingError(f"Can't reach Ollama at {url}. Is it running?") from exc
    if response.status_code != 200:
        raise EmbeddingError(f"Ollama returned {response.status_code}: {response.text}")

    embeddings = response.json()["embeddings"]
    if any(len(e) != EMBEDDING_DIMENSIONS for e in embeddings):
        raise EmbeddingError(
            f"{settings.embedding_model} doesn't return {EMBEDDING_DIMENSIONS} numbers per text. "
            "Use nomic-embed-text, or update EMBEDDING_DIMENSIONS and add a migration."
        )
    return embeddings


def embed_documents(texts: list[str]) -> list[list[float]]:
    return embed_texts([DOCUMENT_PREFIX + text for text in texts])


def embed_query(text: str) -> list[float]:
    return embed_texts([QUERY_PREFIX + text])[0]

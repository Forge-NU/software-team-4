"""One model call picks places from the database catalog. The keyword search is the fallback."""

from __future__ import annotations

import json
import os
import re

import httpx

from app.chat_search import CampusPlace
from app.core.config import settings
from app.schemas.chat import ChatMessage

NO_INFO = "I don't have that info."
DEFAULT_MODEL = "qwen2.5:14b"


# Grammar of a follow-up ("any other ones"), not campus vocabulary.
FOLLOW_UP = {"any", "other", "another", "those", "them", "these", "else", "also", "more", "ones"}


def _names(places: list[CampusPlace]) -> str:
    names = [place.name for place in places]
    if len(names) == 1:
        return names[0]
    if len(names) == 2:
        return f"{names[0]} and {names[1]}"
    return f"{', '.join(names[:-1])}, and {names[-1]}"


def fallback(places: list[CampusPlace], missing: bool = False) -> str:
    if not places:
        return NO_INFO
    names = _names(places)
    if missing:
        return f"I don't have that detail. I can tell you about {names}."
    return f"You can find {names}."


def places_for(message: str, history: list[ChatMessage], catalog: list[CampusPlace]) -> tuple[list[CampusPlace], bool]:
    """Places to show, and whether the question asks for something those rows do not record."""
    from app.chat_search import _words, search_places

    matches = search_places(catalog, message)
    if matches:
        return matches, False
    prior = " ".join(turn.content for turn in history if turn.role == "user")
    if not prior.strip() or not any(word in FOLLOW_UP for word in _words(message)):
        return [], False
    context = search_places(catalog, prior)
    if not context:
        return [], False
    return context, True


def _catalog(places: list[CampusPlace]) -> str:
    lines = []
    for place in places:
        where = place.building_name if place.building_name and place.building_name != place.name else "no building on file"
        alias = f" | also called {place.aliases}" if place.aliases else ""
        lines.append(f"- {place.name} | {place.category} | {where} | {place.detail}{alias}")
    return "\n".join(lines)


def _prompt(catalog: list[CampusPlace]) -> str:
    return (
        "You choose campus places for a student. Return JSON only, with this shape: "
        '{"names": [], "missing": false, "reply": ""}\n'
        "names are exact name strings copied from the catalog, at most 5, best first. "
        "missing is true when the student asks for a fact the catalog does not record, "
        "such as diet, hours, price, or distance. Include the related places and say you do not have that detail. "
        "Do not claim a place meets a fact the catalog does not record. "
        "Answer only the latest question. Include an earlier place only when this question is still about that place. "
        "When the student names a building, return that building or the rooms inside it, not other buildings. "
        "A short name in the catalog, including an 'also called' name, is that place. "
        "Describe what the catalog records. Do not say the place is unknown when its name is listed. "
        f'If nothing applies, names is empty and reply is exactly "{NO_INFO}"\n\n'
        "Catalog columns are name, category, building, detail.\n"
        f"{_catalog(catalog)}"
    )


def _parse_json(content: str) -> dict | None:
    text = content.strip()
    start = text.find("{")
    end = text.rfind("}")
    if start < 0 or end < start:
        return None
    try:
        parsed = json.loads(text[start : end + 1])
    except json.JSONDecodeError:
        return None
    return parsed if isinstance(parsed, dict) else None


def _turns(history: list[ChatMessage], message: str) -> list[dict[str, str]]:
    turns = [{"role": turn.role, "content": turn.content} for turn in history[-6:]]
    turns.append({"role": "user", "content": message})
    merged: list[dict[str, str]] = []
    for turn in turns:
        if merged and merged[-1]["role"] == turn["role"]:
            merged[-1]["content"] = f"{merged[-1]['content']}\n{turn['content']}"
        else:
            merged.append(dict(turn))
    if merged and merged[0]["role"] != "user":
        merged.insert(0, {"role": "user", "content": "Continue."})
    return merged


def _hosted() -> tuple[str, str, str] | None:
    provider = (settings.llm_provider or os.getenv("LLM_PROVIDER") or "").lower()
    anthropic_key = settings.anthropic_api_key or os.getenv("ANTHROPIC_API_KEY")
    openai_key = settings.openai_api_key or os.getenv("OPENAI_API_KEY")
    model_override = settings.llm_model or os.getenv("LLM_MODEL")
    if provider == "ollama":
        return None
    if provider in ("", "anthropic") and anthropic_key:
        return "anthropic", model_override or "claude-sonnet-5-5", anthropic_key
    if provider in ("", "openai") and openai_key:
        return "openai", model_override or "gpt-6.2-sol", openai_key
    return None


def _post_hosted(message: str, history: list[ChatMessage], catalog: list[CampusPlace]) -> dict | None:
    target = _hosted()
    if target is None:
        return None
    provider, model, key = target
    system = _prompt(catalog)
    turns = _turns(history, message)
    try:
        if provider == "anthropic":
            response = httpx.post(
                "https://api.anthropic.com/v1/messages",
                headers={
                    "x-api-key": key,
                    "anthropic-version": "2023-06-01",
                    "content-type": "application/json",
                },
                json={"model": model, "max_tokens": 400, "system": system, "messages": turns},
                timeout=httpx.Timeout(25.0, connect=3.0),
            )
            response.raise_for_status()
            blocks = response.json().get("content") or []
            text = "\n".join(block.get("text", "") for block in blocks if isinstance(block, dict))
        else:
            response = httpx.post(
                "https://api.openai.com/v1/chat/completions",
                headers={"Authorization": f"Bearer {key}", "content-type": "application/json"},
                json={
                    "model": model,
                    "response_format": {"type": "json_object"},
                    "messages": [{"role": "system", "content": system}, *turns],
                },
                timeout=httpx.Timeout(25.0, connect=3.0),
            )
            response.raise_for_status()
            text = response.json()["choices"][0]["message"]["content"]
    except (httpx.HTTPError, KeyError, TypeError, ValueError):
        return None
    return _parse_json(text) if isinstance(text, str) else None


def _ollama() -> tuple[str, str] | None:
    if _hosted() is not None:
        return None
    if (settings.llm_provider or os.getenv("LLM_PROVIDER") or "ollama").lower() != "ollama":
        return None
    model = settings.llm_model or os.getenv("LLM_MODEL") or DEFAULT_MODEL
    base = os.getenv("OLLAMA_BASE_URL", "http://localhost:11434").rstrip("/")
    return model, base


def decide(message: str, history: list[ChatMessage], catalog: list[CampusPlace]) -> dict | None:
    """Ask the hosted model which catalog rows apply. None when it cannot answer."""
    if not catalog:
        return None
    hosted = _post_hosted(message, history, catalog)
    if hosted is not None:
        return hosted
    target = _ollama()
    if target is None:
        return None
    model, base = target
    try:
        response = httpx.post(
            f"{base}/api/chat",
            json={
                "model": model,
                "stream": False,
                "format": "json",
                "options": {"temperature": 0, "num_predict": 300},
                "messages": [{"role": "system", "content": _prompt(catalog)}, *_turns(history, message)],
            },
            timeout=httpx.Timeout(20.0, connect=0.5),
        )
        response.raise_for_status()
        content = response.json()["message"]["content"]
    except (httpx.HTTPError, KeyError, TypeError, ValueError):
        return None
    return _parse_json(content) if isinstance(content, str) else None


def _lookup(name: str, catalog: list[CampusPlace]) -> CampusPlace | None:
    wanted = name.strip().casefold()
    if not wanted:
        return None
    exact = [place for place in catalog if place.name.casefold() == wanted]
    if len(exact) == 1:
        return exact[0]
    contained = [
        place for place in catalog
        if wanted in place.name.casefold() or place.name.casefold() in wanted
    ]
    return contained[0] if len(contained) == 1 else None


def _mentions_other(reply: str, selected: list[CampusPlace], catalog: list[CampusPlace]) -> bool:
    text = reply.casefold()
    chosen = [place.name.casefold() for place in selected]
    for place in catalog:
        name = place.name.casefold()
        if name in chosen or name not in text:
            continue
        if any(name in pick or pick in name for pick in chosen):
            continue
        return True
    return False


def _plain(text: str) -> str:
    cleaned = text.casefold().replace("'", "").replace("’", "")
    return f" {re.sub(r'[^a-z0-9]+', ' ', cleaned).strip()} "


def _mentioned(message: str, catalog: list[CampusPlace]) -> list[CampusPlace]:
    """Catalog rows the student named, including a short alias such as IV."""
    haystack = _plain(message)
    hits: list[tuple[int, int, CampusPlace]] = []
    for place in catalog:
        labels = [place.name, *place.aliases.split()]
        for label in labels:
            phrase = _plain(label).strip()
            if len(phrase) < 2:
                continue
            start = haystack.find(f" {phrase} ")
            if start < 0:
                continue
            hits.append((start, start + len(phrase) + 2, place))
            break
    found: list[CampusPlace] = []
    spans: list[tuple[int, int]] = []
    for start, end, place in sorted(hits, key=lambda item: (item[0], item[0] - item[1])):
        if any(start >= opened and end <= closed for opened, closed in spans):
            continue
        if any(place.name == earlier.name for earlier in found):
            continue
        spans.append((start, end))
        found.append(place)
    return found


def _about_this_question(
    message: str,
    chosen: list[CampusPlace],
    catalog: list[CampusPlace],
) -> list[CampusPlace]:
    """Drop places from earlier turns when this question names a building or a room."""
    from app.chat_search import categories_for, tokens

    mentioned = _mentioned(message, catalog)
    if not mentioned:
        return chosen
    named = {place.name for place in mentioned}
    building_ids = {
        place.building_id
        for place in mentioned
        if place.category == "building" and place.building_id is not None
    }

    def in_scope(place: CampusPlace) -> bool:
        if place.name in named:
            return True
        return place.building_id is not None and place.building_id in building_ids

    scoped = [place for place in chosen if in_scope(place)]
    categories = categories_for(tokens(message))
    if categories:
        narrowed = [place for place in scoped if place.category in categories]
        if narrowed:
            return narrowed
        from_catalog = [place for place in catalog if place.category in categories and in_scope(place)]
        if from_catalog:
            return from_catalog[:5]
    named_hits = [place for place in scoped if place.name in named]
    if named_hits:
        return named_hits
    if scoped:
        return scoped
    return mentioned[:5]


def _uncovered(message: str, places: list[CampusPlace]) -> bool:
    """True when the question asks for a word none of the chosen rows contain."""
    from app.chat_search import CATEGORY_WORDS, _category_word, _mentions, categories_for, tokens

    query_tokens = tokens(message)
    category_words = tuple(word for category in categories_for(query_tokens) for word in CATEGORY_WORDS[category])
    specifics = [token for token in query_tokens if not _category_word(token, category_words)]
    return any(
        not any(_mentions(token, f"{place.name} {place.aliases} {place.text}") for place in places)
        for token in specifics
    )


def apply_decision(
    decision: dict,
    catalog: list[CampusPlace],
    message: str = "",
    history: list[ChatMessage] | None = None,
) -> tuple[list[CampusPlace], bool, str] | None:
    raw_names = decision.get("names")
    if not isinstance(raw_names, list):
        return None
    chosen: list[CampusPlace] = []
    seen: set[str] = set()
    for raw in raw_names:
        if not isinstance(raw, str):
            continue
        place = _lookup(raw, catalog)
        if place is None or place.name in seen:
            continue
        seen.add(place.name)
        chosen.append(place)
        if len(chosen) == 5:
            break
    if raw_names and not chosen:
        return None
    missing = bool(decision.get("missing"))
    if message and chosen and _uncovered(message, chosen):
        missing = True
    if message:
        chosen = _about_this_question(message, chosen, catalog)
    reply = decision.get("reply")
    reply = reply.strip() if isinstance(reply, str) else ""
    shown = chosen
    if not shown:
        return [], False, NO_INFO
    if not reply or _mentions_other(reply, shown, catalog):
        reply = fallback(shown, missing)
    return shown, missing, reply


def answer(message: str, history: list[ChatMessage], catalog: list[CampusPlace]) -> tuple[list[CampusPlace], bool, str]:
    """Hosted model selection when a key is set, otherwise the keyword search."""
    decision = decide(message, history, catalog)
    applied = apply_decision(decision, catalog, message, history) if isinstance(decision, dict) else None
    # An empty model choice still falls through to the catalog search.
    if applied is not None and applied[0]:
        return applied
    matches, missing = places_for(message, history, catalog)
    shown = matches
    return shown, missing, fallback(shown, missing)

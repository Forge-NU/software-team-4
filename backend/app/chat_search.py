"""Find campus places for a chat question. Facts come from the database, not the model."""

from __future__ import annotations

import json
import re
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Building, DiningLocation, Event, Place
from app.routers.bathrooms import restrooms_query

STOP = {
    "the", "a", "an", "of", "to", "in", "on", "at", "for", "and", "or", "is", "are",
    "where", "what", "find", "nearest", "closest", "near", "me", "campus", "i", "can",
    "get", "how", "do", "does", "my", "there", "any", "please", "with",
    # Ways to say "a place", not something a record has to contain.
    "spot", "spots", "place", "places", "shop", "shops", "location", "locations",
    "somewhere", "anywhere", "option", "options", "area", "areas",
}

# A question that names one of these is answered from that group first.
# Other matches stay in the list, so an unknown or unused category does not wipe the result.
CATEGORY_WORDS = {
    "dining": ("dining", "food", "eat", "coffee", "cafe", "hungry", "snack", "meal"),
    "bathroom": ("bathroom", "restroom", "toilet"),
    "event": ("event", "events", "career", "club", "clubs"),
}


@dataclass(frozen=True)
class CampusPlace:
    name: str
    building_id: int | None
    building_name: str
    detail: str
    category: str
    text: str
    aliases: str = ""


def _words(text: str) -> list[str]:
    return re.findall(r"[a-z0-9]+", text.lower())


def tokens(query: str) -> list[str]:
    return [word for word in _words(query) if word not in STOP and len(word) > 1]


def _mentions(token: str, text: str) -> bool:
    for word in _words(text):
        if word == token:
            return True
        # "print" matches "printers". Both sides stay at least four letters, so "hello" is not "H" and "car" is not "career".
        if len(token) >= 4 and len(word) >= 4 and (word.startswith(token) or token.startswith(word)):
            return True
    return False


def _category_word(token: str, words: tuple[str, ...]) -> bool:
    # "foods" matches "food". "car" does not match "career".
    return any(token == word or (len(word) >= 3 and token.startswith(word)) for word in words)


def categories_for(query_tokens: list[str]) -> list[str]:
    found = []
    for category, words in CATEGORY_WORDS.items():
        if any(_category_word(token, words) for token in query_tokens if len(token) >= 3):
            found.append(category)
    return found


def search_places(places: list[CampusPlace], query: str, limit: int = 5) -> list[CampusPlace]:
    query_tokens = tokens(query)
    if not query_tokens:
        return []
    # "food" is not written on a café's name. A category word still selects that group.
    # Any other word has to appear too, so "career fair" does not return every event.
    categories = categories_for(query_tokens)
    category_words = tuple(word for category in categories for word in CATEGORY_WORDS[category])
    specifics = [token for token in query_tokens if not _category_word(token, category_words)]
    scored: list[tuple[int, CampusPlace]] = []
    for place in places:
        own_name = place.name
        if place.building_name and place.building_name != place.name:
            own_name = place.name.replace(place.building_name, " ")
        name_blob = f"{own_name} {place.aliases}"
        blob = f"{name_blob} {place.text}"
        if specifics and not all(_mentions(token, blob) for token in specifics):
            continue
        name_score = sum(3 for token in query_tokens if _mentions(token, name_blob))
        text_score = sum(1 for token in query_tokens if _mentions(token, place.text))
        in_category = place.category in categories
        if not specifics and not in_category:
            continue
        score = name_score + text_score + (2 if in_category else 0)
        if score:
            scored.append((score, place))
    # A strong name match (the library itself) should not be crowded out by rooms inside it.
    # A general "food" or "bathroom" question keeps the whole group.
    if any(score >= 3 for score, _ in scored):
        scored = [
            item for item in scored
            if item[0] >= 3 or (not specifics and item[1].category in categories)
        ]
    if categories:
        first = sorted((item for item in scored if item[1].category in categories), key=lambda item: -item[0])
        rest = sorted((item for item in scored if item[1].category not in categories), key=lambda item: -item[0])
        scored = first + rest
    else:
        scored.sort(key=lambda item: -item[0])
    return [place for _, place in scored[:limit]]


def _labels(rows) -> str:
    return " ".join(row.label for row in rows)


def _detail(*parts: str | None) -> str:
    text = " · ".join(part.strip() for part in parts if part and part.strip())
    return text[:140]


def load_places(db: Session) -> list[CampusPlace]:
    places: list[CampusPlace] = []
    for building in db.scalars(select(Building).order_by(Building.building_id)):
        labels = _labels(building.categories)
        places.append(CampusPlace(
            name=building.name,
            building_id=building.building_id,
            building_name=building.name,
            detail=_detail(building.address, building.description),
            category="building",
            text=" ".join(filter(None, [building.name, building.abbreviation, building.address, building.description, labels])),
            aliases=building.abbreviation or "",
        ))
    for dining in db.scalars(select(DiningLocation).order_by(DiningLocation.dining_id)):
        dollars = []
        if dining.accepts_dining_dollars:
            dollars.append("dining dollars")
        if dining.accepts_husky_dollars:
            dollars.append("Husky dollars")
        building_name = dining.building.name if dining.building is not None else ""
        short = dining.name.split()[0]
        places.append(CampusPlace(
            name=dining.name,
            building_id=dining.building_id,
            building_name=building_name,
            detail=_detail(building_name, ", ".join(dollars) if dollars else dining.description, dining.address),
            category="dining",
            text=" ".join(filter(None, [dining.name, building_name, dining.description, dining.address, _labels(dining.categories)])),
            aliases=short if 2 <= len(short) <= 4 and short.casefold() != dining.name.casefold() else "",
        ))
    for restroom in db.scalars(restrooms_query().order_by(Place.place_id)):
        building_name = restroom.building.name if restroom.building is not None else ""
        floor = None if restroom.floor is None else ("Basement" if restroom.floor < 0 else f"Floor {restroom.floor}")
        places.append(CampusPlace(
            name=restroom.name,
            building_id=restroom.building_id,
            building_name=building_name,
            detail=_detail(building_name, floor, restroom.room_number and f"Room {restroom.room_number}"),
            category="bathroom",
            text=" ".join(filter(None, [
                restroom.name, building_name, restroom.description, restroom.availability_note, _labels(restroom.categories),
            ])),
        ))
    now = datetime.now(timezone.utc)
    events = db.scalars(select(Event).where(Event.end_time >= now).order_by(Event.start_time)).all()
    for event in events:
        when = event.start_time.strftime("%a %b %d %I:%M %p")
        places.append(CampusPlace(
            name=event.title,
            building_id=event.building_id,
            building_name="",
            detail=_detail(event.location_name, when, event.category),
            category="event",
            text=" ".join([event.title, event.description, event.location_name, event.category]),
        ))
    places.extend(_dataset_places(places))
    return places


_DATASET_CATEGORY = {
    "food": "dining",
    "restroom": "bathroom",
}


def _dataset_places(existing: list[CampusPlace]) -> list[CampusPlace]:
    """Places from the committed campus snapshot, which is newer than the seed rows."""
    from app.campus_inventory import campus_data

    ready_path = (
        Path(__file__).resolve().parents[1]
        / "data"
        / "campus-routing"
        / "extension"
        / "ready"
        / "Buildings.json"
    )
    if not ready_path.is_file():
        return []
    ready = json.loads(ready_path.read_text(encoding="utf-8"))
    data = campus_data()
    explore = data["explore"]
    known = {place.name.casefold() for place in existing}
    by_name = {place.name.casefold(): place.building_id for place in existing if place.category == "building"}
    added: list[CampusPlace] = []
    names: dict[str, tuple[str, int | None]] = {}

    for building in ready:
        name = str(building.get("name") or "").strip()
        identifier = building.get("building_id")
        if not name or not identifier:
            continue
        profile = explore.get(identifier) or {}
        address = building.get("address") or profile.get("official_address") or ""
        use = profile.get("building_use") or ""
        description = profile.get("description") or ""
        building_pk = by_name.get(name.casefold())
        names[identifier] = (name, building_pk)
        if name.casefold() in known:
            continue
        known.add(name.casefold())
        added.append(CampusPlace(
            name=name,
            building_id=building_pk,
            building_name=name,
            detail=_detail(address, use, description),
            category="building",
            text=" ".join(filter(None, [name, address, use, description, identifier])),
        ))

    def building_for(identifier: str) -> tuple[str, int | None]:
        return names.get(identifier, ("", None))

    for record in data["directory_places"]:
        building_name, building_pk = building_for(record.get("building_id"))
        name = str(record.get("name") or "").strip()
        if not name or name.casefold() in known:
            continue
        known.add(name.casefold())
        category = _DATASET_CATEGORY.get(record.get("category"), record.get("category") or "place")
        added.append(CampusPlace(
            name=name,
            building_id=building_pk,
            building_name=building_name,
            detail=_detail(building_name, record.get("category")),
            category=category,
            text=" ".join(filter(None, [name, building_name, record.get("category"), record.get("building_id")])),
        ))

    for identifier, profile in explore.items():
        building_name, building_pk = building_for(identifier)
        for record in profile.get("places") or []:
            label = str(record.get("name") or "").strip()
            if not label:
                continue
            qualifiers = []
            if record.get("floor"):
                qualifiers.append(f"floor {record['floor']}")
            if record.get("room"):
                qualifiers.append(f"room {record['room']}")
            name = f"{building_name} {label}" + (f", {', '.join(qualifiers)}" if qualifiers else "")
            name = name.strip()
            if not name or name.casefold() in known:
                continue
            known.add(name.casefold())
            category = _DATASET_CATEGORY.get(record.get("category"), record.get("category") or "place")
            added.append(CampusPlace(
                name=name,
                building_id=building_pk,
                building_name=building_name,
                detail=_detail(building_name, record.get("floor"), record.get("room"), record.get("detail")),
                category=category,
                text=" ".join(filter(None, [
                    name, building_name, label, record.get("category"), record.get("floor"),
                    record.get("room"), record.get("detail"), record.get("hours"),
                ])),
            ))
    return added

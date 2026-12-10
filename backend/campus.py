from __future__ import annotations
import math
import os
import re
from dataclasses import dataclass
from typing import Any
import httpx
from app.data import buildings as _src
 
@dataclass(frozen=True)
class Place:
    id: str
    name: str
    category: str = "building"
    lat: float | None = None
    lng: float | None = None
    description: str = ""
    hours: str = ""
    aliases: tuple[str, ...] = ()
    tags: tuple[str, ...] = ()

def _get(obj: Any, *keys: str, default: Any = None) -> Any:
    for k in keys:
        if isinstance(obj, dict):
            if k in obj and obj[k] is not None:
                return obj[k]
        elif getattr(obj, k, None) is not None:
            return getattr(obj, k)
    return default
 
 
def _str_tuple(value: Any) -> tuple[str, ...]:
    if value is None:
        return ()
    if isinstance(value, str):
        return (value,)
    try:
        return tuple(str(v) for v in value)
    except TypeError:
        return (str(value),)
 
 
def _coords(raw: Any) -> tuple[float | None, float | None]:
    lat = _get(raw, "lat", "latitude")
    lng = _get(raw, "lng", "lon", "long", "longitude")
    if lat is None or lng is None:
        c = _get(raw, "coordinates", "coords", "location", "position")
        if isinstance(c, dict):
            lat = _get(c, "lat", "latitude")
            lng = _get(c, "lng", "lon", "long", "longitude")
        elif isinstance(c, (list, tuple)) and len(c) >= 2:
            lat, lng = c[0], c[1]  # assumes (lat, lng) order, not GeoJSON (lng, lat)
    if lat is None or lng is None:
        return None, None
    return float(lat), float(lng)
 
def _to_place(raw: Any, fallback_id: str) -> Place:
    lat, lng = _coords(raw)
    name = str(_get(raw, "name", "title", "building", default=fallback_id))
    return Place(
        id=str(_get(raw, "id", "code", default=fallback_id)),
        name=name,
        category=str(_get(raw, "category", "type", "kind", default="building")),
        lat=lat,
        lng=lng,
        description=str(_get(raw, "description", "desc", "about", "details", default="")),
        hours=str(_get(raw, "hours", "opening_hours", default="")),
        aliases=_str_tuple(_get(raw, "aliases", "abbreviation", "short_name", "code")),
        tags=_str_tuple(_get(raw, "tags", "amenities", "services", "departments")),
    )
 

def _raw_buildings() -> list[tuple[str, Any]]:
    """TODO(#20): replace with a database read returning (id, row) pairs."""
    for attr in ("BUILDINGS", "buildings", "BUILDING_LIST", "CAMPUS_BUILDINGS"):
        data = getattr(_src, attr, None)
        if data is None:
            continue
        if isinstance(data, dict):
            return [(str(k), v) for k, v in data.items()]
        return [(str(i), v) for i, v in enumerate(data)]
    raise RuntimeError(
        "Couldn't find the buildings collection in app/data/buildings.py. "
        "Expected a list or dict named BUILDINGS (or edit _raw_buildings)."
    )
 
def _load_places() -> list[Place]:
    return [_to_place(raw, fid) for fid, raw in _raw_buildings()]
 
_STOP = {
    "the", "a", "an", "of", "to", "in", "on", "at", "for", "and", "or", "is", "are",
    "where", "what", "find", "nearest", "closest", "near", "me", "campus", "i", "can",
    "get", "how", "do", "does", "my", "there", "any",
}
 
def _tokens(query: str) -> list[str]:
    return [t for t in re.findall(r"[a-z0-9]+", query.lower()) if t not in _STOP]
 
 
def _score(place: Place, tokens: list[str]) -> int:
    name = f"{place.name} {' '.join(place.aliases)}".lower()
    rest = " ".join([place.category, place.description, *place.tags]).lower()
    score = 0
    for t in tokens:
        if t in name:
            score += 3
        elif t in rest:
            score += 1
    return score
 
 
def search_places(query: str, category: str | None = None, limit: int = 5) -> list[Place]:
    tokens = _tokens(query)
    if not tokens:
        return []
    scored = []
    for p in _load_places():
        if category and p.category.lower() != category.lower():
            continue
        s = _score(p, tokens)
        if s > 0:
            scored.append((s, p))
    scored.sort(key=lambda x: -x[0])
    return [p for _, p in scored[:limit]]
 
 
def get_building(name: str) -> Place | None:
    n = name.lower().strip()
    places = _load_places()
    for p in places:
        if n in {p.name.lower(), p.id.lower(), *(a.lower() for a in p.aliases)}:
            return p
    for p in places:
        if n and n in p.name.lower():
            return p
    return None
 
def haversine_m(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6_371_000
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))
 
 
def find_nearest(lat: float, lng: float, query: str, limit: int = 3) -> list[tuple[Place, float]]:
    candidates = [p for p in search_places(query, limit=50) if p.lat is not None]
    ranked = sorted(
        ((p, haversine_m(lat, lng, p.lat, p.lng)) for p in candidates),  # type: ignore[arg-type]
        key=lambda x: x[1],
    )
    return ranked[:limit]
 
 
def _graphhopper_route(origin: tuple[float, float], dest: tuple[float, float]) -> dict | None:
    base = os.getenv("GRAPHHOPPER_URL")
    if not base:
        return None
    try:
        resp = httpx.get(
            f"{base.rstrip('/')}/route",
            params=[
                ("point", f"{origin[0]},{origin[1]}"),
                ("point", f"{dest[0]},{dest[1]}"),
                ("profile", os.getenv("GRAPHHOPPER_PROFILE", "foot")),
                ("points_encoded", "false"),
                ("instructions", "false"),
            ],
            timeout=5,
        )
        resp.raise_for_status()
        path = resp.json()["paths"][0]
        return {
            "distance_m": round(path["distance"]),
            "walk_minutes": max(1, round(path["time"] / 60000)),
            "source": "graphhopper",
        }
    except Exception:
        return None  
 
 
def get_route(origin: tuple[float, float], destination: Place) -> dict | None:
    if destination.lat is None or destination.lng is None:
        return None
    dest = (destination.lat, destination.lng)
    route = _graphhopper_route(origin, dest)
    if route:
        return {"destination": destination.name, **route}
    dist = haversine_m(origin[0], origin[1], *dest)
    return {
        "destination": destination.name,
        "distance_m": round(dist),
        "walk_minutes": max(1, round(dist / 80)), 
        "source": "straight_line",
    }
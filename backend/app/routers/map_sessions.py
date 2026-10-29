"""Bounded, in-memory development bridge between terminal and rendered maps.

Run one API worker. Polling clients acknowledge only a verified rendered camera
frame. Heartbeats alone never mean a command was displayed.
"""

import math
import re
import threading
import time
from dataclasses import dataclass, field
from typing import Literal
from uuid import uuid4

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field

from app.campus_inventory import campus_data, select_command

router = APIRouter(prefix="/map/sessions", tags=["map development bridge"])
LIVE_SECONDS = 5.0
SESSION_TTL_SECONDS = 3600.0
MAX_SESSIONS = 32
MAX_CLIENTS = 16
IDENTIFIER = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,95}$")


class Command(BaseModel):
    command: str = Field(min_length=1, max_length=256)


class Viewport(BaseModel):
    width: float = Field(gt=0, le=10000, allow_inf_nan=False)
    height: float = Field(gt=0, le=10000, allow_inf_nan=False)


class Acknowledgement(BaseModel):
    client_id: str = Field(min_length=1, max_length=96)
    epoch: str = Field(min_length=1, max_length=64)
    revision: int = Field(ge=1)
    entrance_ids: list[str] = Field(min_length=1, max_length=1000)
    # Actual visible map bounds after fitting, ordered west/south/east/north.
    bounds: list[float] = Field(min_length=4, max_length=4)
    # Actual camera center, read back after rendering the building-centered frame.
    center: list[float] = Field(min_length=2, max_length=2)
    # Screen projection of the building point in logical viewport units.
    center_pixel: list[float] = Field(min_length=2, max_length=2)
    viewport: Viewport
    renderer: Literal["web", "native"]


@dataclass
class Client:
    last_seen: float
    ack: dict | None = None


@dataclass
class Session:
    epoch: str = field(default_factory=lambda: str(uuid4()))
    revision: int = 0
    selection: dict | None = None
    last_seen: float = 0
    clients: dict[str, Client] = field(default_factory=dict)


class SessionStore:
    def __init__(self, clock=time.monotonic):
        self.clock = clock
        self.sessions: dict[str, Session] = {}
        self.lock = threading.RLock()

    def get(self, session_id: str) -> Session:
        if not IDENTIFIER.fullmatch(session_id):
            raise HTTPException(422, "Session must be 1-96 letters, numbers, dots, hyphens or underscores.")
        now = self.clock()
        for key, session in list(self.sessions.items()):
            if now - session.last_seen > SESSION_TTL_SECONDS:
                del self.sessions[key]
        session = self.sessions.get(session_id)
        if session is None:
            if len(self.sessions) >= MAX_SESSIONS:
                raise HTTPException(503, "Development map session limit reached; retry after expiry or restart the single-worker API.")
            session = self.sessions[session_id] = Session(last_seen=now)
        session.last_seen = now
        return session

    def heartbeat(self, session: Session, client_id: str):
        if not IDENTIFIER.fullmatch(client_id):
            raise HTTPException(422, "Invalid client ID.")
        now = self.clock()
        for key, client in list(session.clients.items()):
            if now - client.last_seen > LIVE_SECONDS:
                del session.clients[key]
        if client_id not in session.clients:
            if len(session.clients) >= MAX_CLIENTS:
                raise HTTPException(503, "Development map client limit reached.")
            session.clients[client_id] = Client(last_seen=now)
        else:
            session.clients[client_id].last_seen = now

    def status(self, session: Session, revision: int | None = None) -> dict:
        now = self.clock()
        revision = session.revision if revision is None else revision
        live = [
            (identifier, client)
            for identifier, client in session.clients.items()
            if now - client.last_seen <= LIVE_SECONDS
        ]
        applied = [
            {"client_id": identifier, **client.ack}
            for identifier, client in live
            if client.ack and client.ack["revision"] == revision
        ]
        if revision < session.revision:
            state = "superseded"
        elif revision > session.revision:
            raise HTTPException(404, "Unknown command revision.")
        elif applied:
            state = "applied"
        else:
            state = "queued" if live else "offline"
        return {
            "epoch": session.epoch,
            "revision": revision,
            "current_revision": session.revision,
            "status": state,
            "live_clients": len(live),
            "applied_clients": applied,
        }


store = SessionStore()


@router.get("/{session_id}")
def read_session(
    session_id: str,
    client_id: str | None = Query(default=None, max_length=96),
    rendered_revision: int | None = Query(default=None, ge=0),
):
    with store.lock:
        session = store.get(session_id)
        if client_id is not None:
            store.heartbeat(session, client_id)
            client = session.clients[client_id]
            # A live client can lose its frame (focus, graphics context, network)
            # before the heartbeat expires. Zero explicitly invalidates proof.
            if rendered_revision is not None and client.ack and client.ack["revision"] != rendered_revision:
                client.ack = None
        return {
            **store.status(session),
            "selection": session.selection,
            "overlays": campus_data()["overlays"],
        }


@router.post("/{session_id}/commands", status_code=202)
def send_command(session_id: str, command: Command):
    selection = select_command(command.command)
    with store.lock:
        session = store.get(session_id)
        session.revision += 1
        session.selection = selection
        for client in session.clients.values():
            client.ack = None
        return {
            **store.status(session),
            "building": selection["building"],
            "entrance_count": len(selection["entrances"]["features"]),
            "source": selection["source"],
        }


@router.get("/{session_id}/status")
def read_status(
    session_id: str,
    revision: int | None = Query(default=None, ge=0),
    epoch: str | None = Query(default=None, max_length=64),
):
    with store.lock:
        session = store.get(session_id)
        if epoch is not None and epoch != session.epoch:
            raise HTTPException(409, "Map session restarted or expired; send the command again.")
        return store.status(session, revision)


@router.post("/{session_id}/ack")
def acknowledge(session_id: str, ack: Acknowledgement):
    with store.lock:
        session = store.get(session_id)
        if ack.epoch != session.epoch or ack.revision != session.revision or not session.selection:
            raise HTTPException(409, "Stale map acknowledgement; poll the current selection again.")
        client = session.clients.get(ack.client_id)
        if client is None or store.clock() - client.last_seen > LIVE_SECONDS:
            raise HTTPException(409, "Map client is not live; poll the session before acknowledging.")
        expected = {f["id"] for f in session.selection["entrances"]["features"]}
        if len(ack.entrance_ids) != len(set(ack.entrance_ids)) or set(ack.entrance_ids) != expected:
            raise HTTPException(422, "Rendered entrance IDs do not match the selected physical doorways.")
        longitude, latitude = ack.center
        if not all(math.isfinite(value) for value in ack.center) or not (
            -180 <= longitude <= 180 and -85.05112878 <= latitude <= 85.05112878
        ):
            raise HTTPException(422, "Camera center must be finite [longitude, latitude] within Web Mercator coverage.")
        target_center = session.selection["building"]["center"]
        if any(abs(actual - target) > 1e-7 for actual, target in zip(ack.center, target_center)):
            raise HTTPException(422, "The camera center does not match the selected building's inventory coordinates.")
        if not all(math.isfinite(value) for value in ack.center_pixel) or (
            abs(ack.center_pixel[0] - ack.viewport.width / 2) > 1
            or abs(ack.center_pixel[1] - ack.viewport.height / 2) > 1
        ):
            raise HTTPException(422, "The building coordinate is not at the physical center of the map viewport.")
        west, south, east, north = ack.bounds
        if not all(math.isfinite(value) for value in ack.bounds) or not (
            -180 <= west <= east <= 180 and -90 <= south <= north <= 90
        ):
            raise HTTPException(422, "Visible bounds must be finite [west, south, east, north].")
        target = session.selection["bounds"]
        tolerance = 1e-7
        if not (
            west <= target[0] + tolerance and south <= target[1] + tolerance
            and east >= target[2] - tolerance and north >= target[3] - tolerance
        ):
            raise HTTPException(422, "The camera frame does not contain every selected entrance.")
        if not (west - tolerance <= longitude <= east + tolerance and south - tolerance <= latitude <= north + tolerance):
            raise HTTPException(422, "The camera frame does not contain its building center.")
        client.ack = {
            "revision": ack.revision,
            "renderer": ack.renderer,
            "entrance_ids": ack.entrance_ids,
            "bounds": ack.bounds,
            "center": ack.center,
            "center_pixel": ack.center_pixel,
            "viewport": ack.viewport.model_dump(),
        }
        client.last_seen = store.clock()
        return store.status(session)

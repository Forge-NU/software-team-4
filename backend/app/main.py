import os

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text
from sqlalchemy.exc import OperationalError

from app.core.db import DbSession

from app.routers import (
    auth,
    bathrooms,
    buildings,
    chat,
    dining,
    events,
    map_routes,
    map_sessions,
    users,
)


app = FastAPI(title="Campus Nav API")

# A development bridge, bound to loopback by default. Native clients do not use
# CORS; browser clients must use an explicitly configured Expo origin.
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        origin.strip()
        for origin in os.environ.get(
            "MAP_ALLOWED_ORIGINS", "http://localhost:8081,http://127.0.0.1:8081"
        ).split(",")
        if origin.strip()
    ],
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type", "Authorization"],
    # Chrome treats the Expo web app calling localhost as private-network access.
    allow_private_network=True,
)
app.include_router(auth.router)
app.include_router(bathrooms.router)
app.include_router(users.router)
app.include_router(buildings.router)
app.include_router(chat.router)
app.include_router(dining.router)
app.include_router(events.router)
app.include_router(map_sessions.router)
app.include_router(map_routes.campus_router)
app.include_router(map_routes.router)


@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/health/db")
def health_db(db: DbSession):
    try:
        postgis_version = db.execute(text("SELECT postgis_lib_version()")).scalar_one()
    except OperationalError as exc:
        raise HTTPException(status_code=503, detail="Database unavailable") from exc
    return {"status": "ok", "postgis": postgis_version}

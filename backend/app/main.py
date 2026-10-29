import os

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.routers import buildings, map_sessions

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
    allow_headers=["Content-Type"],
)
app.include_router(buildings.router)
app.include_router(map_sessions.router)


@app.get("/health")
def health():
    return {"status": "ok"}

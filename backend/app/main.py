from fastapi import FastAPI, HTTPException
from sqlalchemy import text
from sqlalchemy.exc import OperationalError

from app.core.db import DbSession
from app.routers import buildings, dining

app = FastAPI(title="Campus Nav API")

app.include_router(buildings.router)
app.include_router(dining.router)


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

from fastapi import FastAPI

from app.routers.auth import router as auth_router
from app.routers.buildings import router as buildings_router
from app.routers.users import router as users_router
from app.schemas.dining import router as dining_router

app = FastAPI(title="Campus Nav API")

app.include_router(auth_router)
app.include_router(users_router)
app.include_router(buildings_router)
app.include_router(dining_router)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}

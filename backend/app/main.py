from fastapi import FastAPI

from app.routers import buildings

app = FastAPI(title="Campus Nav API")

app.include_router(buildings.router)


@app.get("/health")
def health():
    return {"status": "ok"}

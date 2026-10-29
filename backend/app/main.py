from fastapi import FastAPI

from app.routers import buildings, chat

app = FastAPI(title="Campus Nav API")

app.include_router(buildings.router)
app.include_router(chat.router)


@app.get("/health")
def health():
    return {"status": "ok"}

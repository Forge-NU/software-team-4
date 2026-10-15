from fastapi import FastAPI

app = FastAPI(title="Campus Nav API")


@app.get("/health")
def health():
    return {"status": "ok"}
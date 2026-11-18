from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

# backend/.env, so settings load the same way no matter which directory the app is started from.
ENV_FILE = Path(__file__).resolve().parents[2] / ".env"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=ENV_FILE, extra="ignore")

    database_url: str

    # Used for both indexing and searching the knowledge base. Changing the model means
    # changing EMBEDDING_DIMENSIONS in app/embeddings.py too, plus a migration and a re-ingest.
    embedding_model: str = "nomic-embed-text"
    ollama_base_url: str = "http://localhost:11434"


settings = Settings()

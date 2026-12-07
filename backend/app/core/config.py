from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

# backend/.env, so settings load the same way no matter which directory the app is started from.
ENV_FILE = Path(__file__).resolve().parents[2] / ".env"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=ENV_FILE, extra="ignore")

    database_url: str
    # Local pgRouting database. Empty until the walking graph is loaded.
    forge_routing_dsn: str | None = None


settings = Settings()

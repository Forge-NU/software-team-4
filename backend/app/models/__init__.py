# Import every model here so Base.metadata (and Alembic) knows about all tables.

from app.models.building import Building

__all__ = ["Building"]

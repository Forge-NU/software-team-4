"""Many-to-many link tables. They only hold the two IDs, so they're plain tables rather than models."""

from sqlalchemy import Column, ForeignKey, Table

from app.core.db import Base

# Which buildings each physical doorway serves. Most doorways serve one building; a shared doorway
# (e.g. between Hayden and Richards) has a row for each.
entrance_buildings = Table(
    "entrance_buildings",
    Base.metadata,
    Column(
        "entrance_id",
        ForeignKey("building_entrances.entrance_id", ondelete="CASCADE"),
        primary_key=True,
    ),
    Column(
        "building_id",
        ForeignKey("buildings.building_id", ondelete="CASCADE"),
        primary_key=True,
        index=True,
    ),
)

building_categories = Table(
    "building_categories",
    Base.metadata,
    Column(
        "building_id",
        ForeignKey("buildings.building_id", ondelete="CASCADE"),
        primary_key=True,
    ),
    Column(
        "category_id",
        ForeignKey("categories.category_id", ondelete="CASCADE"),
        primary_key=True,
        index=True,
    ),
)

place_categories = Table(
    "place_categories",
    Base.metadata,
    Column(
        "place_id", ForeignKey("places.place_id", ondelete="CASCADE"), primary_key=True
    ),
    Column(
        "category_id",
        ForeignKey("categories.category_id", ondelete="CASCADE"),
        primary_key=True,
        index=True,
    ),
)

dining_categories = Table(
    "dining_categories",
    Base.metadata,
    Column(
        "dining_id",
        ForeignKey("dining_locations.dining_id", ondelete="CASCADE"),
        primary_key=True,
    ),
    Column(
        "category_id",
        ForeignKey("categories.category_id", ondelete="CASCADE"),
        primary_key=True,
        index=True,
    ),
)

building_resource_types = Table(
    "building_resource_types",
    Base.metadata,
    Column(
        "building_id",
        ForeignKey("buildings.building_id", ondelete="CASCADE"),
        primary_key=True,
    ),
    Column(
        "resource_type_id",
        ForeignKey("resource_types.resource_type_id", ondelete="CASCADE"),
        primary_key=True,
        index=True,
    ),
)

place_resource_types = Table(
    "place_resource_types",
    Base.metadata,
    Column(
        "place_id", ForeignKey("places.place_id", ondelete="CASCADE"), primary_key=True
    ),
    Column(
        "resource_type_id",
        ForeignKey("resource_types.resource_type_id", ondelete="CASCADE"),
        primary_key=True,
        index=True,
    ),
)

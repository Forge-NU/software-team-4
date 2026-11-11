# Database Schema

The PostgreSQL + PostGIS schema as of migration `8ab43d5f91f0` (align schema with Airtable). It was read from a database upgraded with `alembic upgrade head`, so it shows what is actually in Postgres. GitHub renders the diagram below; elsewhere, paste it into [mermaid.live](https://mermaid.live).

```mermaid
erDiagram
    buildings {
        integer building_id PK
        varchar external_id UK "Airtable ID, e.g. BLDG_SNELL"
        varchar record_state
        varchar name UK "not null"
        varchar abbreviation
        varchar address
        text description
        integer number_of_floors
        boolean has_bathrooms "null = unknown"
        text bathroom_locations_note
        geometry location "POINT 4326, not null"
        varchar source "not null"
        timestamptz last_verified_at
    }

    building_entrances {
        integer entrance_id PK
        varchar external_id UK "e.g. ENT_HAYDEN_01"
        varchar record_state
        varchar name
        varchar approach_type "unknown, level, ramp, steps, mixed"
        geometry location "POINT 4326"
        varchar source "not null"
        timestamptz last_verified_at
    }

    entrance_buildings {
        integer entrance_id PK, FK
        integer building_id PK, FK
    }

    dining_locations {
        integer dining_id PK
        varchar external_id UK
        varchar record_state
        integer building_id FK "optional"
        varchar name "not null"
        varchar address
        text description
        geometry location "POINT 4326, not null"
        boolean accepts_husky_dollars
        boolean accepts_dining_dollars
        varchar source "not null"
        timestamptz last_verified_at
    }

    places {
        integer place_id PK
        varchar external_id UK "e.g. PLACE_SNELL_LIBRARY_CLASSROOMS"
        varchar record_state
        integer building_id FK "optional, null for outdoor places"
        varchar name "not null"
        text description
        integer floor "negative = basement"
        varchar room_number
        text availability_note
        geometry location "POINT 4326"
        varchar source "not null"
        timestamptz last_verified_at
    }

    opening_hours {
        integer opening_hours_id PK
        integer building_id FK "exactly one of the three is set"
        integer place_id FK
        integer dining_id FK
        smallint day_of_week "0 = Monday ... 6 = Sunday"
        integer opens_at "seconds after midnight, 0 to 86399"
        integer closes_at "after opens_at, up to 172800"
    }

    categories {
        integer category_id PK
        varchar external_id UK "e.g. CAT_CAFE"
        varchar record_state
        varchar label "not null"
        varchar applies_to "building, place, dining"
        text description
        integer parent_id FK
        varchar source "not null"
        timestamptz last_verified_at
    }

    building_categories {
        integer building_id PK, FK
        integer category_id PK, FK
    }

    place_categories {
        integer place_id PK, FK
        integer category_id PK, FK
    }

    dining_categories {
        integer dining_id PK, FK
        integer category_id PK, FK
    }

    resource_types {
        integer resource_type_id PK
        varchar external_id UK "e.g. RES_PRINT"
        varchar record_state
        varchar label "not null"
        text description
        varchar source "not null"
        timestamptz last_verified_at
    }

    building_resource_types {
        integer building_id PK, FK
        integer resource_type_id PK, FK
    }

    place_resource_types {
        integer place_id PK, FK
        integer resource_type_id PK, FK
    }

    events {
        integer event_id PK
        varchar title "not null"
        text description "not null"
        integer building_id FK "optional"
        varchar location_name "not null"
        timestamptz start_time "not null"
        timestamptz end_time "not null, >= start_time"
        varchar category "career, clubs, social, sports"
        varchar source_url
        varchar source "not null"
        timestamptz last_verified_at
    }

    buildings ||--o{ entrance_buildings : "served by"
    building_entrances ||--o{ entrance_buildings : serves
    buildings |o--o{ places : contains
    buildings |o--o{ dining_locations : houses
    buildings |o--o{ events : hosts
    buildings |o--o{ opening_hours : "open during"
    places |o--o{ opening_hours : "open during"
    dining_locations |o--o{ opening_hours : "open during"
    categories |o--o{ categories : "parent of"
    buildings ||--o{ building_categories : ""
    categories ||--o{ building_categories : ""
    places ||--o{ place_categories : ""
    categories ||--o{ place_categories : ""
    dining_locations ||--o{ dining_categories : ""
    categories ||--o{ dining_categories : ""
    buildings ||--o{ building_resource_types : ""
    resource_types ||--o{ building_resource_types : ""
    places ||--o{ place_resource_types : ""
    resource_types ||--o{ place_resource_types : ""
```

## What happens when a row is deleted

| Deleting a… | Effect |
|---|---|
| building | Its places, opening hours, entrance links, category links and resource type links are deleted. Its dining locations and events stay, with `building_id` set to NULL. The entrances themselves stay, since a doorway can serve other buildings. |
| entrance | Its building links are deleted. |
| place or dining location | Its opening hours and category links are deleted (and resource type links, for places). |
| category | Its links are deleted; child categories stay, with `parent_id` set to NULL. |
| resource type | Its links are deleted. |

## Notes

- **Locations** are PostGIS points in WGS 84 (SRID 4326), stored longitude first. The seed CSVs write them as separate `latitude` and `longitude` columns.
- **`external_id`** holds the record's stable ID from the Forge Campus Data Airtable base and is how the importer matches rows. It is empty for rows that only exist in the seed data, such as Curry Student Center.
- **`record_state`** is copied as is from Airtable's editorial status (`draft`, `ready`, `complete`, …).
- **Opening hours** are in Boston local time (America/New_York). "Open 24 hours" is 0 to 86400, and a window that runs past midnight closes after 86400 (e.g. 25200 to 93600 is 7 AM to 2 AM). A day with no rows is closed.
- **Places vs. resource types:** a place is one specific spot (a classroom, a restroom, a printer); a resource type says a building or place offers a kind of service at all (printing, scanning).
- **Events** are not linked to Airtable yet; they have no `external_id`.

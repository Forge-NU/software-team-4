# 0001: Bathrooms get their own table

Status: Proposed (pending team review on the #21 PR)

## Context

Issue #21 asked whether bathrooms should live in the `resources` table or in a table of their own. The schema rewrite in PR #52 models resources generically (`places` and `resource_types`) and adds building-level `has_bathrooms` and `bathroom_locations_note` columns.

Bathrooms need data per restroom: which floor it is on, whether it is gender-neutral, whether it is accessible, and where to find it. A generic resource row and a building-level flag cannot hold that for each restroom in a building.

## Decision

Bathrooms get their own `bathrooms` table, one row per restroom.

This change ships only the hardcoded endpoints, `GET /bathrooms` (optional `building_id` and `floor` filters) and `GET /bathrooms/{id}`. The table is handed to the schema owner so it lands with the rest of the schema work, the same way events went from hardcoded endpoints (#34) to a table (#51).

Proposed columns:

- `bathroom_id`: integer, primary key
- `building_id`: integer, NOT NULL, foreign key to `buildings.building_id` with ON DELETE CASCADE, indexed
- `name`: varchar, NOT NULL
- `floor`: integer, NOT NULL (negative means basement)
- `room_number`: varchar
- `location_description`: text
- `is_accessible`: boolean, NOT NULL
- `is_gender_neutral`: boolean, NOT NULL
- `source`: varchar, NOT NULL
- `last_verified_at`: timestamptz

## Consequences

- Filtering by floor, accessibility and gender-neutral status is a plain query on one table.
- The schema gains one more table, and its migration has to be coordinated with the schema owner.
- Until the table exists, the endpoints serve hardcoded data and the building-level `has_bathrooms` flag from #52 stays separate from it.

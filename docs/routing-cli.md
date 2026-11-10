# Richards/Hayden pgRouting CLI

This pilot calculates the shortest mapped walking distance between two distinct stable
entrance IDs. Run the commands from the application repository root. The pilot uses a
dedicated local database and does not need a running app, GraphHopper, QGIS, or Airtable.

## Start and load

Install the standalone CLI dependencies with Python 3.11 or newer. The Docker command
starts PostgreSQL 16 with PostGIS 3.5 and pgRouting 3.8 on an available loopback port.
The credentials below are for this local container.

```shell
python -m pip install -r scripts/requirements-routing.txt
docker run -d --name forge-routing-pilot -p 127.0.0.1::5432 -e POSTGRES_USER=campus -e POSTGRES_PASSWORD=campus -e POSTGRES_DB=forge_routing pgrouting/pgrouting:16-3.5-3.8
docker exec forge-routing-pilot pg_isready -U campus -d forge_routing
docker port forge-routing-pilot 5432
```

Wait for PostgreSQL to accept connections. Substitute the printed port for `<PORT>`.
In PowerShell, set the connection string and pass the folder containing the QGIS
project and its `data/review` directory.

```powershell
$env:FORGE_ROUTING_DSN = 'postgresql://campus:campus@127.0.0.1:<PORT>/forge_routing'
python scripts/campus_route.py load 'C:/path/to/qgis-campus-map'
python scripts/campus_route.py route ENT_RICHARDS_02 ENT_HAYDEN_01
```

In Bash, use `export FORGE_ROUTING_DSN='postgresql://campus:campus@127.0.0.1:<PORT>/forge_routing'`
with the same load and route commands. With an existing local PostgreSQL server, use a
dedicated database and a loader role that can create the pilot schema and install
PostGIS and pgRouting, or have an administrator enable both extensions first. A successful
load prints the graph and inventory versions, edge count, and attached entrance IDs.

The CLI reads building associations from the app's validated, Airtable-derived
`backend/app/data/campus/inventory.json` by default. To use another validated export
with the same format, pass `load ... --inventory /path/to/inventory.json`. One
physical doorway may have two building associations. The app's building schema and
development database configuration are independent of the pilot.

## Use the Map tab

After loading the graph, start FastAPI and Expo using the [map setup](map-cli.md).
Set the same `FORGE_ROUTING_DSN` in the FastAPI terminal before starting the
backend. In the Map tab, choose **Start from** to see all eight pilot doors.
Choose **Arrive at** to select Richards Hall, Hayden Hall, or Dunkin Donuts.
The map centers on the destination's building and displays its attached doors.
Tap a doorway on the map or choose an **Arrival entrance** from the list.
The selected pin is outlined in blue. Select **Show walking route** to begin.
For the 168.95 m example, choose Richards Hall Entrance 2 and Hayden Hall
Entrance 1. The map fits the blue route and marks the start in green and the
finish in red. A new terminal entrance selection returns the map to its building
view.

The destination list includes buildings with attached pilot doors and places
inside those buildings. Place-to-building links come from the bundled Airtable
Places snapshot. Dunkin Donuts inherits Hayden Hall's entrance choices,
including the shared doors. The outdoor route ends at the chosen building door.
The bundled map applies the verified Airtable correction for the Richards and
Hayden building centers while retaining the saved doorway geometry.

The Map tab uses `GET /map/pilot-route/options` for the entrance and destination
lists and `GET /map/pilot-route` to calculate the walk. The flat entrance list is
also available at `GET /map/pilot-route/entrances`.
The query takes `from_building_entrance_id` and `to_building_entrance_id` and
shares the CLI's pgRouting query. Requests with `accessible=true` return HTTP
422 because the pilot lacks a verified accessible profile.

## Source and topology

| Saved GeoPackage | Layer | Use |
| --- | --- | --- |
| `campus-walking-edits.gpkg` | `walking_edits` | 44 surface walking lines in EPSG:26986 |
| `campus-path-additions.gpkg` | `campus_path_additions` | Five manually drawn approaches in EPSG:26986 |
| `campus-entrance-edits.gpkg` | `entrance_edits` | Eight saved doorway points in EPSG:4326 |
| `ramp-illustrations.gpkg` | `ramp_illustrations` | One display-only feature, excluded |

The saved QGIS files contain five approaches even though the initial project build
report says zero. The approach IDs are populated and their doorway fields are blank.
The [attachment list](../scripts/campus_route_graph.py) identifies the five matching
approaches and three doorways that already touch named walking lines. It uses the
saved geometry as evidence for those choices. All five approaches meet both named
features to well under 1 cm. The 1 cm check absorbs coordinate round-off and stops
the import if a named contact moves beyond tolerance. For a changed approach,
review the saved geometry in QGIS and update the attachment list if necessary.

The graph splits walking lines at saved vertices and joins shared vertices. Where
a reviewed approach lands inside a walking segment, it splits that named segment
at the attachment. Geometric crossings without a shared vertex do not create a
junction. The source extract excludes bridges and tunnels. The importer also
filters marked non-surface or restricted ways. Edges are bidirectional for this
pilot. Unknown access is allowed for the ordinary walking profile and does not
establish public access or accessibility. OSM linework is © OpenStreetMap
contributors, available under the [Open Database License](https://www.openstreetmap.org/copyright).

Run `load` again after saving edits in QGIS. Each successful load atomically replaces
the graph in `forge_routing_pilot` and prints a fingerprint of the graph and inventory.
A failed load leaves the previous graph available. Route results refer to the most
recent committed load at query start.

## Results and verification

The route example returned **168.95 m** using PostgreSQL 16.9, PostGIS 3.5.2, and
pgRouting 3.8.0. The graph had 213 edges from 44 surface ways and five approaches,
and all eight pilot doors were in the same component. The reverse query returned
the same distance and reversed the LineString coordinates.

A successful result includes ordered GeoJSON LineString coordinates in WGS84
`[longitude, latitude]`, distance in meters, both entrance IDs and their building
associations, and the input versions. Cost is the sum of projected line lengths.
`duration_s` and `instructions` are null. The graph includes steps and lacks
continuous step-free evidence, so accessibility is `unverified`.

| Example request | Exit | Error |
| --- | --- | --- |
| Unknown ID, such as `ENT_DOES_NOT_EXIST` | 3 | `unknown_entrance` |
| Known inventory ID outside the graph, such as `ENT_SNELL_REG_01` | 4 | `unattached_entrance` |
| Two attached doors in separate components | 4 | `no_route` |
| Identical entrance IDs | 2 | `same_entrance` |
| `--accessible` | 2 | `accessibility_unverified` |
| Database or extension failure | 5 | `database_error` |

To exercise `no_route`, clone the loaded pilot into a disposable database.
In that copy, keep the `ENT_RICHARDS_02` approach edge
(`PATH_a7f6e4f7d9334728b77f083857df4cab`) and remove the other edges incident
to its source vertex. Point `FORGE_ROUTING_DSN` at the copy and rerun the
example. Both entrances still have vertices and the route is disconnected.

## Issue #19 follow-up

The issue's query parameters select a fixed pair of entrances. Automatic pair
selection needs a building-ID contract, eligible doorway filtering, and a comparison
of reachable pair costs. Shared doors make building membership alone insufficient
to infer a same-building request from an entrance pair. The HTTP contract still
needs to define unknown IDs, same-building requests, unattached and disconnected
routes, and database unavailability. Its 502 criterion names GraphHopper, while
its description names pgRouting. A time objective needs a defensible walking model,
and an accessible route needs verified data across both approaches and every
traversed segment. Turn instructions, broader campus coverage, arbitrary-origin snapping,
and the public navigation endpoint are follow-up work.

[Issue #19](https://github.com/Forge-NU/software-team-4/issues/19) ·
[pgRouting Dijkstra](https://raw.githubusercontent.com/pgRouting/pgrouting/v3.8.0/doc/dijkstra/pgr_dijkstra.rst) ·
[PostGIS length](https://postgis.net/docs/ST_Length.html)

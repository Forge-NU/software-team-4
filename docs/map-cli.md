# Terminal-controlled campus map

The separate Node terminal sends entrance selections to the existing FastAPI
application. The open Campus Map tab polls that session, replaces its entrance
markers, centers the building's stored coordinates in the compact MapLibre
frame, and adjusts zoom to keep every selected entrance visible. The map
acknowledges the rendered markers and center before the terminal reports
**Displayed**. The terminal does not
add a command box to the mobile UI or connect the prototype category controls.

## Run locally

Use Node 22+ and Python 3.12. These commands start from the repository root.
The API is a local development bridge with in-memory state: run one worker,
bind to loopback for desktop use, and do not deploy it as a public service.

```powershell
python -m venv backend/.venv
backend/.venv/Scripts/python.exe -m pip install fastapi==0.143.2 uvicorn==0.54.0 httpx==0.28.1 pytest==9.1.1 pydantic==2.14.1 starlette==1.8.0 pydantic-settings==2.16.0 SQLAlchemy==2.1.6 "psycopg[binary]==3.3.6"
if (!(Test-Path backend/.env)) { Copy-Item backend/.env.example backend/.env }
cd backend
.venv/Scripts/python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

This Windows-compatible dependency subset comes from `backend/requirements.txt`.
The full existing requirements file contains `uvloop`, which does not support
Windows. The API requires a `DATABASE_URL` at startup. The value in
`backend/.env.example` is sufficient for entrance commands, which read the
committed inventory. To use database endpoints such as `/health/db`, follow the
[database setup](../README.md#3-database-setup).

Start the frontend in a second terminal, then enter through the existing welcome
flow and open its Map tab. See the frontend setup for native development builds;
the native MapLibre module requires a development build rather than Expo Go.

```powershell
cd frontend
npm ci
npx expo start --web
```

The frontend uses `EXPO_PUBLIC_MAP_API_URL` and `EXPO_PUBLIC_MAP_SESSION` (default
`campus`). On web, the default API uses the page's protocol and hostname on port
8000. Native builds require an explicit API URL and show a configuration message
until it is set. These values are public connection settings, never credentials.
Restart Expo after changing them.

For example, from `frontend/` for an Android emulator:

```powershell
$env:EXPO_PUBLIC_MAP_API_URL = 'http://10.0.2.2:8000'
$env:EXPO_PUBLIC_MAP_SESSION = 'campus'
npx expo run:android
```

In a third terminal at the repository root:

```powershell
node scripts/map-cli.mjs
# At forge-map>:
/entrances Richards_Hall
/entrances Hayden_Hall
/enterances Hayden_Hall
/quit
```

Equivalent one-shot commands:

```powershell
node scripts/map-cli.mjs /entrances Richards_Hall
node scripts/map-cli.mjs /enterances Hayden_Hall --wait 15
node scripts/map-cli.mjs --api http://127.0.0.1:8000 --session campus /entrances "Richard's Hall"
```

The API resolves building names case-insensitively with whitespace, underscores
and apostrophes normalized. Stable IDs such as `BLDG_RICHARDS` also work. Unknown
and ambiguous names return an error with candidates; the service does not guess
partial or fuzzy names. Both command spellings are supported.

Both command spellings use the building's saved `[longitude, latitude]` as the
exact center of the visible map frame. Zoom adapts to the selected entrance
positions and the measured container size, including square and rectangular
layouts. All entrance markers remain visible with a 28-point margin. A building
point away from its door cluster therefore needs a wider view. The coordinates
remain the saved inventory facts; the camera does not relocate the building or
doors. A missing, nonnumeric, nonfinite or unsupported building coordinate pair
returns HTTP 422 with an actionable error instead of silently choosing another
anchor. Update and review the building record before sending that command again.

CLI defaults are `--api http://127.0.0.1:8000`, `--session campus`, and `--wait 12`
seconds. `FORGE_MAP_API_URL` and `FORGE_MAP_SESSION` set terminal defaults; flags
override them. `--help` lists usage. Exit codes are 0 for a confirmed rendered
frame, 2 for queued/offline/timed out/superseded, and 1 for invalid requests or an
unavailable API. REPL commands continue after errors.

A closed map tab, background app, failed renderer or disconnected client leaves
the command queued. Open a connected Map tab to apply the **latest** selection.
Every command creates a new revision, including repeats, so old display receipts
cannot confirm a later request. A later command supersedes an earlier one.

## Devices, emulators and browser origins

The frontend and CLI must target the same API and session. A physical device's
`localhost` is that device, not the development computer. For a trusted local
network, bind the backend to `0.0.0.0` and configure the app with the computer's
LAN address; an Android emulator normally uses `10.0.2.2` to reach its host.
Keep any local HTTP platform permissions within the development configuration.

Browser requests are allowed from `http://localhost:8081` and
`http://127.0.0.1:8081` by default. To use another Expo/browser origin, set
`MAP_ALLOWED_ORIGINS` to a comma-separated list of exact origins **before**
starting FastAPI. CORS is not authentication. This bridge has no production auth,
cross-worker coordination or durable command queue; restart/expiry resets its
session epoch and the CLI must resend its command.

## Data and map behavior

The committed bundle in `backend/app/data/campus/` contains the validated
Airtable inventory captured **October 28, 2026, 21:46:03.554 UTC**, after all eight
QGIS doorway corrections were synced and verified. The terminal prints that
capture time and the inventory content hash. It does not claim a new Airtable
sync. `manifest.json` records provenance, geometry hashes and the subsequent
read-only source check, including the additional blank record that prevents
publishing a new validated full capture.

Richards and Hayden each have five points. Two physical doors are shared, so
their union is eight unique points: seven steps entrances and one ramp entrance.
Shared doorway IDs remain stable. The shared steps doorway retains the stable
ID `ENT_RICHARDS_HAYDEN_ACCESS_01`; its old accessibility-related name does not
establish accessibility. Unknown attributes remain null. A ramp icon does not
certify a complete step-free route.

QGIS supplies exported geographic geometry; MapLibre renders the application.
The app uses a reviewed local style derived from OpenFreeMap Liberty. All base
style labels and icons are removed at every zoom, including business POIs,
building/street names and road shields. The app adds its inventory-controlled
entrance icons separately. Both 2D building fills and 3D building extrusions are
removed; thin, flat building outlines retain spatial context. The QGIS authoring
project keeps its existing styling. Removing these visual layers does not move
the stored doorway coordinates. The zoom calculation reserves 28 logical pixels
around the selected markers. The camera uses zero inset so the saved building
point projects to the physical center of the actual compact container. Native
rendering uses MapLibre React Native 11.5;
the same Expo screen uses MapLibre GL JS 6.16.0 on web for browser support.
The npm `postinstall` step prepares its matching ESM worker in Expo's `public/`
directory; the web renderer sets that worker URL explicitly because Metro does
not publish GL JS 6's worker from `import.meta.url`. Run
`node frontend/scripts/prepare-map-worker.mjs` from the repository root if an
installation skipped lifecycle scripts. Attribution links stay below the compact
map so they cannot cover the selected doorways.
The base style and its source provenance are saved in
`frontend/src/map/campus-base-style.json` and `campus-base-style.source.json`.
Its vector geometry still comes from OpenFreeMap. To deliberately review a new
upstream style, run `node frontend/scripts/prepare-campus-style.mjs` from the
repository root and inspect the generated diff; this is separate from routine
installation. The style generator removes external symbols and building
shading before either renderer sees the style, avoiding an initial flash of
unwanted labels or 3D geometry.
The five user-drawn approaches and one display-only ramp illustration preserve
their unassigned doorway fields. The illustration is `routable=false`; neither
proximity nor its drawing implies a graph connection. The 44 unchanged OSM
surface ways retain OSM provenance. No QGIS process is needed at runtime.

This feature is independent of routing. Kenny's PR #32 and issue #19 use
GraphHopper 11.1; earlier external planning mentioned pgRouting. No competing
routing engine, route graph, inferred doorway attachment or route endpoint is
introduced here. The existing category filters and route preview remain team
prototype work.

## Development bridge contract

All paths below start at `/map/sessions/{session}`. Session/client identifiers
use 1–96 letters, digits, dots, underscores or hyphens and begin with a letter
or digit. Responses expose an epoch UUID and increasing revision.

| Request | Purpose |
| --- | --- |
| `GET ?client_id=<id>&rendered_revision=<n>` | Poll selection/overlays, heartbeat the client and invalidate its previous receipt when its current proof revision differs. Use 0 when no frame proof is valid. |
| `POST /commands` with `{command}` | Validate/resolve selection; return HTTP 202 and receipt. |
| `POST /ack` | Record verified renderer, unique IDs, actual camera center, projected building center, visible bounds and viewport for the current epoch/revision. |
| `GET /status?revision=<n>&epoch=<uuid>` | Check a specific command without creating a client heartbeat. |

Selection shape:

```text
{
  building: {id, name, center: [longitude, latitude]},
  entrances: GeoJSON FeatureCollection (feature.id = stable entrance_id),
  bounds: [west, south, east, north],
  source: {fetchCompletedAt, inventoryVersion, mode: "committed_snapshot", ...}
}
```

Poll responses also include `overlays.approaches`, `overlays.illustrations` and
`overlays.surface_ways` as FeatureCollections. Coordinates are WGS84
`[longitude, latitude]`. Null selection means no command has been sent.

The renderer sends an acknowledgement only after it confirms the current
entrance markers and centered camera frame. Its payload contains `client_id`,
`epoch`, `revision`, `entrance_ids`, actual `center: [longitude,latitude]`,
the building's projected `center_pixel: [x,y]`, visible
`bounds: [west,south,east,north]`, `viewport: {width,height}`, and
`renderer: "web" | "native"`. The API rejects stale epochs/revisions,
missing/extra/duplicate IDs, invalid viewport dimensions, frames that omit an
entrance, camera centers that differ from the saved building point, and projected
building points more than one logical pixel from `[width/2,height/2]`. The center
comparison allows `1e-7` degrees for floating-point precision. Applied-client
status receipts retain both center fields for inspection. This is an application
render receipt, not an independent guarantee of graphics-driver output.

A heartbeat is live for five seconds. `applied` requires a matching receipt from
a currently live client; `queued` means a live client has not acknowledged;
`offline` means no live client; `superseded` means a newer revision exists.
The frontend includes `rendered_revision` on every heartbeat so lost render
proof can invalidate a receipt immediately. Omitting this optional query keeps
the original heartbeat behavior for other callers.
Expired clients must acknowledge again after reconnecting. Sessions expire
after one hour without requests. The service accepts at most 32 sessions and
16 live clients per session and reports capacity limits explicitly.

## Verify

```powershell
# From backend/:
.venv/Scripts/python.exe -m pytest tests -q
# From the repository root:
node --test scripts/map-cli.test.mjs
node --experimental-strip-types --test frontend/scripts/building-camera.test.mjs
```

Backend tests cover the corrected 5/5/8 inventory, aliases and ambiguity,
replacement/repeat revisions, saved building centers, exact shared identity, stale epochs,
acknowledgement validation, disconnection/reconnection, expiry/capacity, and the
existing building routes. CLI tests cover success, offline state, invalid input,
API errors, supersession and false display receipts. Frontend lint, typecheck
and live UI/terminal checks are also required before delivery.

The frontend Playwright configuration starts the API and Expo automatically when
their health URLs are unavailable, and reuses running local servers. Install the
pinned Python subset above before `npm run test:e2e`. Its API launcher prefers
`backend/.venv/Scripts/python.exe` on Windows or `backend/.venv/bin/python` on
other platforms; if no repository venv exists, `FORGE_MAP_TEST_PYTHON` selects a
Python executable, falling back to `python`.

The Starlette TestClient may emit an upstream deprecation warning for its
existing `httpx` integration; the repository's pinned versions still run these
tests successfully.

Verified on October 29, 2026: 45 backend tests, 73 Node tests (inventory, CLI,
worker preparation, the base-style policy and building-centered camera math),
Expo lint, TypeScript checking, all six Playwright tests
(including the live external CLI driving the actual web MapLibre canvas), and
Android JavaScript/Hermes export. The live map test covers Richards/Hayden,
five unique markers each, eight in their union, aliases, repeated selections,
building coordinates at frame center in square and rectangular layouts,
unknown input, compact viewport resizing, offline commands and reopening a
queued selection. Android prebuild passed in an isolated copy; APK compilation
was stopped to free resources before completion. Native device/emulator runtime
and iOS builds remain unverified. A separate Android development-server start
was rejected by automatic approval review with the supplied reason "blocked by
policy"; it was not retried through another method.

The browser map test uses an isolated backend session, so other open app windows
cannot satisfy its render receipts or prevent its offline assertions. It also
checks that the running app never requests an unfiltered provider style.

`expo install --check` also reports pre-existing available patch updates for
Expo, Expo Router and `@expo/ui`; this feature preserves those team dependency
versions. The required lint/typecheck pass with the installed versions.

## Team integration

This branch starts at main `fd8305c` and adapts Shashank's native MapLibre work
from PR #12 into the current compact map card. It does not stack on that old
branch. PR #12's current merge conflicts are `frontend/package-lock.json`,
`frontend/src/app/_layout.tsx`, and the modify/delete conflict in
`frontend/src/app/index.tsx` (main moved screens into tabs).

Shreyas owns the existing map filters, Akarsh the tab/header structure, Rhea the
map/header consistency work, Issac onboarding, and Leven the route preview.
Their current navigation and prototype controls are retained. Kenny's routing
PR #32 is separate. Issue #22's broader real-POI/category filter integration and
issue #19's route endpoint are outside this entrance-display feature.

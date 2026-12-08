# software-team-4

# Campus Nav

A Northeastern-specific campus navigation app for new and returning students. Because of co-op, NU-in, and Global Scholars, students are constantly arriving on or returning to the Boston campus. Standard map apps only give directions, so this app adds the campus details they don't have: bathrooms, printers and other building resources, Husky Card and dining locations, accessibility features, and tunnel routes.

## Tech Stack

**Current**

- **Frontend:** React Native (Expo, TypeScript, Expo Router)
- **Backend:** Python, FastAPI
- **Database:** PostgreSQL with PostGIS (local, via Docker), SQLAlchemy + Alembic

**Planned**

- **Hosting:** AWS, managed with Terraform (see [infra/README.md](infra/README.md))
- **Routing:** GraphHopper (outdoor), with tunnel routing to be finalized
- **Map display:** MapLibre

## Repo Structure

```
software-team-4/
├── frontend/     React Native app (Expo)
├── backend/      FastAPI server
│   └── graphhopper/   Local routing server (jar + config)
├── infra/        AWS infrastructure as code (Terraform)
├── .gitignore
└── README.md
```

## Prerequisites

- Git
- Node.js (current LTS)
- Python 3.12 or newer
- [Docker Desktop](https://www.docker.com/products/docker-desktop/) (runs the local database)
- Java 17 or newer and osmium-tool (for the GraphHopper routing server)
- A native development build on your phone/simulator, or a browser for the Expo web target

## Getting Started

### 1. Clone the repo

```bash
git clone <repo-url>
cd software-team-4
```

### 2. Backend setup

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env               # Windows: copy .env.example .env
```

Reactivate the virtual environment every time you open a new terminal.

Sign in, Create Account and Continue as Guest go through Supabase. Ask the team for the project URL and anon key, and put them in `backend/.env`:

```
SUPABASE_URL=https://<project>.supabase.co
SUPABASE_ANON_KEY=<anon key>
```

Without them those three buttons show "Something went wrong on our end." and you can't get past the Welcome screen.

### 3. Database setup

Make sure Docker Desktop is running, then from `backend/`:

```bash
docker compose up -d --wait        # start PostgreSQL + PostGIS on localhost:5432
alembic upgrade head               # create the tables
python -m app.initial_data         # load the seed data from data/seed/
```

The database keeps its data between restarts. Stop it with `docker compose stop` and start it again with `docker compose up -d`.

### 4. Run the backend

```bash
fastapi dev app/main.py --host 0.0.0.0
```

- API runs at `http://localhost:8000`
- Interactive API docs: `http://localhost:8000/docs`
- Database check: `http://localhost:8000/health/db` should return the PostGIS version

Walking routes on the Map tab need their own routing database. Set it up with [docs/routing-cli.md](docs/routing-cli.md) and set `FORGE_ROUTING_DSN` in this terminal before starting the backend. Without it the Map tab says "Walking routes are unavailable right now." and everything else still works.

### 5. GraphHopper setup (routing server)

GraphHopper calculates walking routes from an OpenStreetMap file of Boston. The GraphHopper 11.1 jar and `config.yml` are in `backend/graphhopper/`. The map file is too large for git, so each person downloads and crops it once.

Install Java and osmium (one time):

```bash
brew install openjdk@21 osmium-tool
echo 'export PATH="/opt/homebrew/opt/openjdk@21/bin:$PATH"' >> ~/.zshrc   # then open a new terminal
java -version                                                              # should say 21
```

On Linux: `sudo apt install openjdk-21-jre osmium-tool`. On Windows, run the steps below in WSL.

Build the Boston map (one time). Download the Massachusetts map from [Geofabrik](https://download.geofabrik.de/north-america/us/massachusetts.html), crop it to Boston, Cambridge, and Brookline, then delete the full state file:

```bash
cd backend/graphhopper
curl -L -o massachusetts-latest.osm.pbf https://download.geofabrik.de/north-america/us/massachusetts-latest.osm.pbf
osmium extract -b -71.19,42.30,-70.99,42.40 massachusetts-latest.osm.pbf -o boston.osm.pbf
rm massachusetts-latest.osm.pbf
```

`-b` is the crop box as `west,south,east,north`. To cover a different area, change those numbers, delete `graph-cache/`, and run the commands again.

Start the server (in its own terminal):

```bash
cd backend/graphhopper
java -Xmx1g -jar graphhopper-web-11.1.jar server config.yml
```

- Runs at `http://localhost:8989` with a `foot` (walking) profile; open it in a browser for a map UI
- The first start builds `graph-cache/` (a few seconds); later starts reuse it
- After changing `config.yml` or the map, delete `graph-cache/` so it rebuilds

Test it with a route from Snell Library to ISEC:

```bash
curl "http://localhost:8989/route?point=42.3384,-71.0880&point=42.3377,-71.0870&profile=foot"
```

A working server returns JSON with `paths[0].distance` (about 236 meters) and `paths[0].time` (about 3 minutes, in milliseconds).
To get a newer map, delete `boston.osm.pbf` and `graph-cache/`, then repeat the map steps.

### 6. Frontend setup

In a separate terminal:

```bash
cd frontend
npm install
npx expo start --web
```

For native maps, create a development build with `npx expo run:android` or
`npx expo run:ios` (macOS). MapLibre includes native code and requires that build.

### Terminal-controlled map

The separate terminal can select Richards/Hayden entrances in the running Map
tab. Follow [the setup and command guide](docs/map-cli.md) for the API, native
device addresses, source snapshot, acknowledgement behavior and verification.

```bash
node scripts/map-cli.mjs /entrances Richards_Hall
node scripts/map-cli.mjs /enterances Hayden_Hall
```

### 7. Connect the frontend to the backend

The app reads all campus data from the backend. Nothing in `frontend/` calls Airtable. Airtable is only a source for the import tooling in `tools/campus-inventory/`, which loads the database. The Map tab's pins come from these endpoints:

| Pins       | Endpoint     | Where the pin goes                                       |
| ---------- | ------------ | -------------------------------------------------------- |
| Buildings  | `/buildings` | the building's latitude/longitude                        |
| Dining     | `/dining`    | the dining location's latitude/longitude                 |
| Restrooms  | `/bathrooms` | the restroom's own point, or its building's if it has none |
| Events     | `/events`    | the event's building (events without a building aren't shown) |

The Explore campus checkboxes only choose which of the loaded pins are drawn; they don't refetch. `frontend/src/map/map-filters.ts` defines each filter and its pin color. Dormitories, Academic buildings and Study spaces come from each building's categories in `/buildings` (`CAT_BUILDING_RESIDENTIAL`, `CAT_BUILDING_ACADEMIC`, `CAT_STUDY_SPACE`, linked in `backend/data/seed/building_categories.csv`). A building with none of these doesn't get a pin.

Requests go through `frontend/src/api/client.ts`. `frontend/src/map/place-pins.ts` is the only file that turns responses into map pins. If one endpoint fails, the other categories still show, and the map offers a Retry.

You usually don't need to set anything: the app picks a backend address that works for web, the iOS simulator and the Android emulator. To override it, set `EXPO_PUBLIC_API_URL` in `frontend/.env`:

| Testing on       | Value                                    |
| ---------------- | ---------------------------------------- |
| Physical phone   | `http://<your-computer's-local-IP>:8000` |
| iOS Simulator    | `http://localhost:8000`                  |
| Android Emulator | `http://10.0.2.2:8000`                   |

Restart `npx expo start` after changing `.env`.

**Campus Wi-Fi note:** university networks often block devices from reaching each other. If your phone can't reach the backend, use a simulator or connect both devices to a phone hotspot.

## Working with the Database

All commands run from `backend/` with the virtual environment active.

| Task | Command |
| --- | --- |
| Open a SQL shell | `docker compose exec db psql -U campus -d campus_nav` |
| Reload seed data after editing the CSVs | `python -m app.initial_data` |
| Reset everything (deletes all data) | `docker compose down -v`, then rerun the three commands in [Database setup](#3-database-setup) |
| See the current migration | `alembic current` |

**Schema diagram:** see [docs/database-schema.md](docs/database-schema.md) for every table, its columns and how the tables link.

**Seed data** lives in `backend/data/seed/`, one CSV per table. Keep the header row as is: columns match the database, except locations are written as separate `latitude` and `longitude` columns. Every row needs its ID, since other files refer to rows by ID. `entrance_buildings.csv` links each entrance to the buildings it serves, one row per pair. Opening hours in `opening_hours.csv` are seconds after midnight, Boston time, with 0 for Monday. Seeding replaces everything in those tables, so anything added to the database by hand is removed. It only runs against a database on your own machine.

**Changing the schema:**

1. Edit or add a model in `app/models/` (new models must also be imported in `app/models/__init__.py`)
2. Generate a migration: `alembic revision --autogenerate -m "short description"`
3. Read the new file in `app/alembic/versions/` and check it does what you expect
4. Apply it: `alembic upgrade head`
5. Update the seed CSVs if columns changed

### Troubleshooting

- **`docker: command not found`:** Docker Desktop's command-line tools aren't on your PATH. In Docker Desktop, open Settings → Advanced and choose to install them, or on macOS run `sudo ln -sf /Applications/Docker.app/Contents/Resources/bin/docker /usr/local/bin/docker`.
- **`role "campus" does not exist` or `password authentication failed`:** another PostgreSQL install on your computer is using port 5432, so you're connecting to it instead of Docker. Check with `lsof -iTCP:5432 -sTCP:LISTEN` (macOS/Linux). Either stop it (for Homebrew: `brew services stop postgresql@14`, using your version), or set `DB_PORT=5433` in `backend/.env`, change the port in `DATABASE_URL` to `5433`, and run `docker compose up -d` again.
- **`/health/db` returns 503:** the database isn't running. Start Docker Desktop, then `docker compose up -d --wait`.
- **Apple Silicon Macs:** the PostGIS image is Intel-only and runs through emulation. It works, just a little slower to start.

## Tests and Linting

From `backend/` with the virtual environment active:

```bash
pytest           # run tests
ruff check .     # lint
```

From `frontend/`:

```bash
npx tsc --noEmit                  # type check
npx expo lint                     # lint
npx playwright install chromium   # one time, downloads the test browser
npm run test:e2e                  # browser tests
```

Before a demo, run through the [manual test checklist](docs/manual-testing.md) on a clean clone.

## Contributing

- `main` is protected. All changes go through a pull request with at least one approval
- Create a branch for each task:

```bash
  git checkout -b feature/<short-description>
```

- Commit, push your branch, and open a pull request on GitHub
- Link each pull request to its GitHub issue
- Never commit `.env`, `.venv/`, or `node_modules/`
- If you install a new Python package, update `requirements.txt`:

```bash
  pip freeze > requirements.txt
```

## MVP Features

1. Building to building navigation
2. Building resource navigation (printers, microwaves, IT office)
3. Husky Card / dining dollars locations
4. Accessibility locations
5. Authentication
6. Bathroom locations

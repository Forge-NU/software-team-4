# software-team-4

# Campus Nav

A Northeastern-specific campus navigation app for new and returning students. Because of co-op, NU-in, and Global Scholars, students are constantly arriving on or returning to the Boston campus. Standard map apps only give directions, so this app adds the campus details they don't have: bathrooms, printers and other building resources, Husky Card and dining locations, accessibility features, and tunnel routes.

## Tech Stack

**Current**

- **Frontend:** React Native (Expo, TypeScript, Expo Router)
- **Backend:** Python, FastAPI
  **Planned**
- **Hosting:** AWS
- **Database:** PostgreSQL with PostGIS
- **Routing:** GraphHopper (outdoor), with tunnel routing to be finalized
- **Map display:** MapLibre

## Repo Structure

```
campus-nav/
├── frontend/     React Native app (Expo)
├── backend/      FastAPI server
│   └── graphhopper/   Local routing server (jar + config)
├── .gitignore
└── README.md
```

## Prerequisites

- Git
- Node.js (current LTS)
- Python 3.12
- Java 17 or newer and osmium-tool (for the GraphHopper routing server)
- Expo Go on your phone, or an iOS Simulator / Android Emulator

## Getting Started

### 1. Clone the repo

```bash
git clone <repo-url>
cd campus-nav
```

### 2. Backend setup

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install -r requirements.txt
fastapi dev app/main.py --host 0.0.0.0
```

- API runs at `http://localhost:8000`
- Interactive API docs: `http://localhost:8000/docs`
- Reactivate the virtual environment every time you open a new terminal

### 3. GraphHopper setup (routing server)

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

### 4. Frontend setup

In a separate terminal:

```bash
cd frontend
npm install
cp .env.example .env
npx expo start
```

Scan the QR code with Expo Go, or press `i` (iOS Simulator) or `a` (Android Emulator).

### 5. Connect the frontend to the backend

Set `EXPO_PUBLIC_API_URL` in `frontend/.env` based on how you're testing:

| Testing on       | Value                                    |
| ---------------- | ---------------------------------------- |
| Physical phone   | `http://<your-computer's-local-IP>:8000` |
| iOS Simulator    | `http://localhost:8000`                  |
| Android Emulator | `http://10.0.2.2:8000`                   |

Restart `npx expo start` after changing `.env`.

**Campus Wi-Fi note:** university networks often block devices from reaching each other. If your phone can't reach the backend, use a simulator or connect both devices to a phone hotspot.

## Tests and Linting

From `backend/` with the virtual environment active:

```bash
pytest           # run tests
ruff check .     # lint
```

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

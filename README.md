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
├── .gitignore
└── README.md
```

## Prerequisites

- Git
- Node.js (current LTS)
- Python 3.12
- A native development build on your phone/simulator, or a browser for the Expo web target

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

### 3. Frontend setup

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

### 4. Connect the frontend to the backend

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

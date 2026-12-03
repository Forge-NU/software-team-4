# Manual Test Checklist

We use this before demos to try the app the way a student would. Each tester starts from a clean clone, follows the [README](../README.md) exactly, and fills in their column. Anything missing or wrong in the README counts as a bug too.

## How to run a test session

1. Clone the repo into a new folder. Don't reuse your normal checkout, since it already has a `.venv`, `node_modules` and `.env`.
2. Follow the README from step 1. Write down every step that fails or is unclear.
3. Go through the checklist below on your device. Mark each row **Pass**, **Fail** or **Skip** (with a reason) and add notes.
4. For every Fail, take a screenshot and file a bug with **New issue > Bug report**. One bug per issue. Add the severity label after creating it.
5. Put the issue number in the Notes column and in [Bugs found](#bugs-found).
6. When a blocker or major is fixed, retest that row and update the result.

**Severity**

- **blocker:** a student can't get past it (can't sign in, app crashes, a setup step fails)
- **major:** a feature doesn't work, but the rest of the app does
- **minor:** looks wrong or is confusing, but works

## Testers

We need at least 3 testers, with at least one iOS and one Android device or simulator between them.

| Tester | Device | OS / browser | Date |
| --- | --- | --- | --- |
| Akarsh | Web (Chrome, 400 x 820 window) | macOS | 2026-12-03 |
| | iOS device or simulator | | |
| | Android device or emulator | | |

## Checklist

Results in the Web column are from the first run on 2026-12-03 (main at `678d32d`).

### Setup (README on a clean clone)

| # | Check | Web | iOS | Android | Notes |
| --- | --- | --- | --- | --- | --- |
| S1 | Backend install: venv, `pip install -r requirements.txt`, copy `.env` | Pass | | | Used Python 3.14. README said 3.12 only. |
| S2 | Database: `docker compose up -d --wait`, `alembic upgrade head`, `python -m app.initial_data` | Pass | | | Port 5432 was taken by a local Postgres. The Troubleshooting fix (`DB_PORT`) worked. |
| S3 | `/health/db` returns the PostGIS version | Pass | | | |
| S4 | Supabase keys set, so sign in and guest work | Fail | | | Not in the README or `.env.example`. Sign in, create account and guest all return 503. README and `.env.example` updated. You still need the values from the team. |
| S5 | Walking routes database (`FORGE_ROUTING_DSN`) | Fail | | | The README never linked [routing-cli.md](routing-cli.md), and loading needs the QGIS project folder, which isn't in the repo. Link added. |
| S6 | GraphHopper server | Skip | | | The app doesn't call it yet. |
| S7 | Frontend: `npm install`, `npx expo start --web` | Pass | | | |
| S8 | Backend `pytest` and `ruff check .` | Pass | | | 102 tests pass. ruff finds 1 import-order issue in `app/main.py`. |
| S9 | Frontend `npx tsc --noEmit` and `npx expo lint` | Pass | | | tsc is clean. lint has 4 errors in `AiChatScreen.tsx`. |
| S10 | Frontend `npm run test:e2e` | Fail | | | Needs `npx playwright install chromium` first (now in the README). 19 of 21 passed. The expired-session test timed out (fixed in this branch). The map-cli test failed once and passed on rerun. |

### Onboarding and account

| # | Check | Web | iOS | Android | Notes |
| --- | --- | --- | --- | --- | --- |
| A1 | Welcome shows the HuskyNav logo and Sign In, Create Account, Continue as Guest | Pass | | | |
| A2 | Empty or badly formed email shows an error on Sign In and Create Account | Pass | | | |
| A3 | Create an account with a real email, confirm it, sign in | Skip | | | Needs Supabase keys (S4). |
| A4 | Wrong password shows "Wrong email or password." | Skip | | | Needs Supabase keys (S4). |
| A5 | Continue as Guest opens the Map tab | Pass | | | Guest call was faked because there were no Supabase keys. |
| A6 | Close and reopen the app: still signed in | Pass | | | |
| A7 | Profile shows your email, or "Guest" with the guest note | Pass | | | |
| A8 | Log Out goes back to Welcome | Pass | | | |

### Map tab

| # | Check | Web | iOS | Android | Notes |
| --- | --- | --- | --- | --- | --- |
| M1 | Pins show for buildings, dining, restrooms and events, with counts under the map | Pass | | | 4 buildings, 3 dining, 8 restrooms, 2 events from the seed data. |
| M2 | Explore campus filters change which pins show | Fail | | | The checkboxes toggle but the pins and counts stay the same. Filters aren't wired up yet (see the map filter branches). |
| M3 | Locate button centers on you and shows the blue dot | Pass | | | |
| M4 | Drag the start pin, pick a destination, choose an entrance, route draws | Skip | | | Needs the routing database (S5). Shows "Walking routes are unavailable right now." |
| M5 | Tunnel route option | Skip | | | Needs the routing database (S5). |
| M6 | Terminal map commands (`node scripts/map-cli.mjs /entrances Richards_Hall`) | Pass | | | Checked by the map-cli e2e test. |
| M7 | OpenStreetMap credit shows on the map | Pass | | | |

### Route tab

| # | Check | Web | iOS | Android | Notes |
| --- | --- | --- | --- | --- | --- |
| R1 | Typing in From or To suggests buildings (with a Tunnel tag) | Pass | | | |
| R2 | Start route shows a route | Fail | | | Button only logs to the console. Not built yet. |
| R3 | Indoor routing only switch toggles | | | | Not checked yet. |

### Events tab

| # | Check | Web | iOS | Android | Notes |
| --- | --- | --- | --- | --- | --- |
| E1 | Events load from the backend with category and place | Pass | | | |
| E2 | Category chips filter the list | Pass | | | Clubs went from 3 events to 1. |
| E3 | Details opens the event card | Pass | | | |
| E4 | Route on an event opens the Route tab with the place filled in | Fail | | | Opens the Route tab, but To stays empty. |

### AI tab

| # | Check | Web | iOS | Android | Notes |
| --- | --- | --- | --- | --- | --- |
| I1 | Ask "where can I print?" and get a reply | Fail | | | Your message shows, then nothing. The screen never calls `/chat`. |
| I2 | Send button is disabled when the box is empty | Pass | | | |
| I3 | Looks like the other tabs | Fail | | | No red header like the other tabs. |

### Failure cases

| # | Check | Web | iOS | Android | Notes |
| --- | --- | --- | --- | --- | --- |
| F1 | Backend stopped: Map and Events show an error with Retry, app doesn't crash | Pass | | | Map: "Couldn't load campus places. Check your connection." Events: "Couldn't load events." |
| F2 | No internet after the app is open | Pass | | | Pins already loaded stay. Events shows the error and Try again. On web the page can't reload offline, so try this one on a phone too. |
| F3 | Location denied, then tap the locate button | Pass | | | Shows how to turn location back on. Map stays on campus. |
| F4 | Empty search: blank From/To, blank AI message | Pass | | | Start route and Send stay disabled. The backend also rejects a blank chat message (422). |
| F5 | Login expires while using the app | Pass | | | Goes back to Welcome. |
| F6 | Missing login: open a tab link with no saved session | Pass | | | `/profile` goes to Welcome. |
| F7 | Saved login is no longer valid when you reopen the app | Skip | | | Needs Supabase keys. Without them the backend returns 503, not 401, so the app keeps you signed in. The e2e test covers the 401 case. |

## Bugs found

File each one with the Bug report template, then put the issue number here.

| Issue | Severity | Summary | Status |
| --- | --- | --- | --- |
| # | blocker | Supabase setup missing from README and `.env.example`, so nobody can sign in on a clean clone (S4) | README fixed in this branch. Values still need to be shared with the team. |
| # | major | AI tab never sends the question to `/chat` (I1) | Open, `feature/chat-screen-connected-to-backend` |
| # | major | Map filters don't change the pins (M2) | Open, `feature/59-map-filters`, `feature/72-map-top-filters` |
| # | major | Route tab Start route does nothing (R2) | Open, `feature/route-page-map` |
| # | major | Walking routes need a QGIS folder that isn't in the repo (S5) | Open |
| # | minor | README step numbers repeat, `cd campus-nav` is the wrong folder, Python version too strict, no frontend test steps | Fixed in this branch |
| # | minor | Expired-session e2e test times out waiting for `networkidle` (S10) | Fixed in this branch |
| # | minor | map-cli e2e test is flaky (S10) | Open |
| # | minor | Event Route button doesn't fill in the destination (E4) | Open |
| # | minor | AI tab has no red header (I3) | Open |
| # | minor | Lint errors on main: `AiChatScreen.tsx` (4) and ruff import order in `app/main.py` (S8, S9) | Open |

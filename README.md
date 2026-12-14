# Campus Twin

A mobile-first web app that shows which classrooms on the Main and Novus campuses are free right now (or at any
chosen time), and for how long. Rooms sit on a low-poly 3D map, with a 2D list for keyboard users and devices
without WebGL. Students keep the data current by uploading their section's routine PDF; moderators review it.

> **Placeholder data.** The campus layout, room list and routine shipped here are invented for development, and
> the app says so on every page. [What the project still needs](docs/needed-from-owner.md) lists the real files
> to collect, and [Replacing the placeholder data](#replacing-the-placeholder-data) says where each one goes.

## What is in the MVP

| Area | What works |
| --- | --- |
| Map | Campus → building → floor → room, colour **and** icon per status, "free until", room search, shareable links, a strip of free rooms on the start screen |
| Walking | Walk through the campus at eye height: click or tap the floor to go there, drag to look round. From the entrance to the lobby, the library and the other places in the photos. The flat map turns all the way round |
| Time | "Now" (campus time, Asia/Dhaka) or any day and time; semester switch |
| Status | Occupied, Free, Probably free, Unknown, Closed. No data is never shown as free (see below) |
| List view | Filters by status, building, floor, type and length of free gap; WebGL fallback |
| My routine | A student's section for the next seven days, with cancellations, closed rooms and makeup classes. Remembered on the device, no account needed |
| Uploads | PDF upload with a sandboxed parser, editable parse preview, manual entry. An upload that only repeats the section's published routine is confirmed without a moderator |
| Moderation | Upload queue with the classes an approval would remove, conflict resolution, student reports, date-specific room changes (cancel, makeup, booking, closure) |
| Admin | Semesters and holidays, campuses and buildings, rooms and aliases, master routine CSV, expected sections CSV, coverage, users, audit log |

**Free vs Probably free.** An empty room is *Free* only when at least 90% of the sections that can use its building
have a routine, uploaded or official. Otherwise it shows *Probably free*, and a building without any published class
shows *Unknown*. An uploaded routine with far fewer classes than the rest of its department does not count, and a
room that two routines disagree about is never more than *Probably free* that day.

## Run it locally

Needs Python 3.12 and Node 22 or newer.

```bash
# API: http://127.0.0.1:8000 (interactive docs at /docs)
cd backend
python -m venv .venv
.venv\Scripts\activate            # macOS/Linux: source .venv/bin/activate
pip install -r requirements-dev.txt
copy .env.example .env            # macOS/Linux: cp .env.example .env  (turns on dev sign-in)
python -m app.seed --reset        # placeholder campuses, rooms and a Fall 2026 routine
python -m app.load_campus data/edu_main.json   # the real Main campus, in place of the made-up one
uvicorn app.main:create_app --factory --reload

# Web app: http://localhost:5173 (proxies /api to the API above)
cd frontend
npm install
npm run dev
```

Sign in at `/sign-in` with any email in development. The seed makes `admin@example.edu` an admin and
`moderator@example.edu` a moderator. Dev sign-in only exists when `CT_AUTH_MODE=dev` is set: without it the
API expects Supabase settings and refuses to start, so a forgotten variable can never open dev sign-in in
production. The placeholder seed needs it too, so `--reset` cannot wipe a production database.

After an update that changes the tables, run the seed again: in development it recreates them.

## Tests

```bash
cd backend  && pytest --cov=app                  # API, availability engine, parser, publishing rules
cd frontend && npm run typecheck && npm test     # types, unit and component tests (Vitest)
cd frontend && npm run test:coverage
cd frontend && npx playwright install chromium && npm run e2e   # real browser, mobile and desktop
```

The end-to-end run starts its own API on port 8100 with a separate database (`backend/var/e2e.db`) and its
own web server on port 5174, so it never touches your development data.

## Configuration

All API settings are environment variables prefixed `CT_`; see [backend/.env.example](backend/.env.example).
Web app settings are in [frontend/.env.example](frontend/.env.example). Anything prefixed `VITE_` ends up in the
public bundle.

For production:

1. Create a Supabase project. Use its Postgres as `CT_DATABASE_URL` and its Auth for magic-link sign-in.
2. On the API set `CT_AUTH_MODE=supabase`, `CT_SUPABASE_JWKS_URL`, `CT_JWT_ISSUER`, `CT_ALLOWED_EMAIL_DOMAINS`,
   `CT_ADMIN_EMAILS` and `CT_CORS_ORIGINS`. On the web app set `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` and
   `VITE_API_URL`.
3. Run `alembic upgrade head` in `backend/` with `CT_DATABASE_URL` set, before the first start and after every
   update. It creates the tables and closes them to Supabase's public Data API; the API refuses to start on an
   older schema. [supabase/rls.sql](supabase/rls.sql) checks the result.
4. In Supabase Auth, keep "Confirm email" on and switch off every sign-in method except email magic links.
   The API trusts the token's email address, and addresses in `CT_ADMIN_EMAILS` are always admins.
5. Run the API on Linux with a persistent `CT_UPLOAD_DIR`, behind a reverse proxy that terminates TLS, caps
   request bodies at about 6 MB and rate-limits by IP. The API limits uploads and reports per user, but has
   no per-IP limit of its own. The parser's memory cap needs Linux or macOS; on Windows only its time limit
   applies. Raw PDFs are deleted once reviewed, and after 14 days at the latest.

### Deploy on Vercel

[vercel.json](vercel.json) deploys both apps as one Vercel project with two services: `frontend` (the Vite
build, public on every path) and `backend` (the API, public on `/api/*`, started from
[backend/vercel_app.py](backend/vercel_app.py)). The browser calls the API on the same domain, so there is no
CORS and `VITE_API_URL` stays unset. Neither service calls the other from server code, so there are no bindings.

Set these in the Vercel project's Environment Variables (Production), never in a file in git:

| Variable | Value |
| --- | --- |
| `CT_DATABASE_URL` | Supabase **transaction** pooler URL, `postgresql+psycopg://…pooler.supabase.com:6543/postgres` |
| `CT_DATABASE_POOL` | `transaction` (one fresh connection each time, no prepared statements) |
| `CT_AUTH_MODE` | `supabase` |
| `CT_SUPABASE_JWKS_URL`, `CT_JWT_ISSUER` | `https://<project-ref>.supabase.co/auth/v1/.well-known/jwks.json` and `…/auth/v1` |
| `CT_ALLOWED_EMAIL_DOMAINS`, `CT_ADMIN_EMAILS` | as in production above |
| `CT_UPLOAD_DIR` | `/tmp/campus-twin-uploads` (the only writable folder) |
| `CT_RAW_PDF_PURGE_INTERVAL_SECONDS` | `0` (functions do not run a background loop) |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | read when the frontend is built |

In Supabase Auth → URL Configuration, add the Vercel domain to the Site URL and Redirect URLs. Run
`alembic upgrade head` from your machine against the same database before the first deploy and after every
update that changes the tables. Limits to know: files in `/tmp` live only as long as one function instance, so a
raw PDF can be gone before a moderator reviews it (its parsed rows stay in the database); check a real routine
upload after the first deploy.

## Replacing the placeholder data

| Data | Where it goes |
| --- | --- |
| Campuses, buildings and floors | Admin → Campuses: code, name, departments, number of floors, place on the map in metres, optional 3D model |
| Rooms | Admin → Rooms, or `POST /api/v1/admin/rooms` |
| 3D models | Export each building from Blender as `.glb` and give its URL as the building's 3D model. Name each room mesh after the room's `mesh_name` (for example `MAIN_AB1_F3_R301`) and each floor node with a `_F<level>` suffix |
| Official routine | Admin → Routine data → master routine CSV with columns `campus, day, start, end, course_code, department, batch, section, room, teacher` |
| Expected sections | Admin → Routine data → expected sections CSV with columns `department, batch, label` |
| Local room names | Admin → Rooms → aliases (for example `LAB1` → `AB1-105`) |
| Semester calendar | Admin → Semesters: dates, weekend days, opening hours, holidays |

Start from an empty database instead of running `app.seed`, so the placeholder users, rooms and classes are gone.
A placeholder building keeps its label even when an admin renames it, because its rooms and classes are still
made up.

## The campus model

`frontend/scripts/campus-model/` builds the 3D models of East Delta University's Main campus: run
`npm run build:campus` in `frontend/` after changing it. `backend/data/edu_main.json` lists its buildings and
the rooms known so far; run `python -m app.load_campus data/edu_main.json` after changing that.

The same command works out where people can walk, from the floors, walls, doors and stairs of the models, and saves it
in `frontend/public/models/edu/walk.json`. Run it after changing a model or moving a stop of the photo tour. It prints
the stops that cannot be reached on foot.

It is a first draft from the owner's photos. Outlines were measured on satellite imagery, with building and road
locations from OpenStreetMap (© OpenStreetMap contributors). Heights, and most of the inside, are estimates, and
the map says so.

## Project layout

```
backend/    FastAPI app (app/), tests (tests/), runtime data (var/, git-ignored)
frontend/   React app (src/), Playwright tests (e2e/)
supabase/   SQL that checks the database is closed to the public Data API
docs/       Architecture notes and decisions
```

See [docs/architecture.md](docs/architecture.md) for how the pieces fit together and why.

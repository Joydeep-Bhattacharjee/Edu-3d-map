# Campus Twin architecture

Notes for developers who will maintain or extend the MVP.

## Shape

```
Browser (React, R3F)  ──HTTPS──▶  FastAPI  ──SQLAlchemy──▶  Postgres (Supabase), SQLite in development
        │                            │
        └── Supabase Auth (magic link): JWT checked by the API against the project's JWKS
                                     └── PDF parser in a child process with time and memory limits
```

The browser never talks to the database. The API owns every rule: availability, coverage, publishing, roles and
rate limits. The web app only hides what a user cannot use.

## Backend (`backend/app`)

| Module | Job |
| --- | --- |
| `services/availability_rules.py` | Pure engine: from a day's weekly sessions and date overrides, the status of a room at a given minute and how long it lasts. No database; fully unit-tested |
| `services/availability.py` | Loads a campus, semester, sessions and overrides, then runs the engine for every room |
| `services/coverage.py` | Which sections have a routine, and per building their share compared with `CT_COVERAGE_THRESHOLD` |
| `services/publishing.py` | Turns parsed rows into class sessions: merges identical slots, flags overlaps as conflicts, retires a section's older upload |
| `services/review.py` | What approving an upload would change, then approve or reject |
| `services/conflicts.py` | Rows held back because a published class is in the way: settles them again whenever published classes change, and applies a moderator's choice |
| `services/auto_publish.py` | Confirms an upload that only repeats the section's published routine |
| `services/uploads.py` | Upload lifecycle: checks, duplicate detection by hash, rate limits, parse job, submit, raw-file purge |
| `services/overrides.py` | Refuses a makeup class or booking on a closed day or outside opening hours, where the map would not show it |
| `services/section_routine.py` | My routine: one section's classes for seven real dates |
| `services/semesters.py`, `services/campus_data.py` | Semester calendar rules; campuses, buildings, floors and rooms |
| `services/master_import.py` | All-or-nothing CSV import of the official routine and of the expected sections list |
| `services/room_resolver.py` | Matches room text from routines ("R-301", "AB1 301", aliases) to rooms |
| `parser/` | pdfplumber reader. `tables.py` reads ruled tables (one class per row, or a grid with the days down or across), `cells.py` the classes in one piece of text, `normalize.py` days, times and course codes, `routine_pdf.py` pages and plain text lines. Runs in a child process (`sandbox.py`); drops student names and IDs |
| `routers/` | Thin HTTP layer: `public`, `sections`, `account`, `uploads`, `moderation`, `admin`, `campus_data` |

### Availability precedence

For a room at a moment, the first match wins:

1. **Closed**: holiday, weekend, outside opening hours, or a closure override.
2. **Occupied**: a makeup class or booking override.
3. A **cancellation** removes that day's weekly class from the remaining checks.
4. **Occupied**: a published weekly class (disputed classes still count, and are flagged).
5. Otherwise **Unknown** when there is no semester or the room's building has no published class, **Free**
   when the building's section coverage reaches the threshold, and **Probably free** in every other case. A room
   with a disputed class that day is never more than Probably free.

Trust is decided per building, never per semester: importing a master routine for one department says nothing
about the others. An archived semester answers for past dates only.

### Coverage

A building's coverage is the share of the expected sections of its departments that have a routine. Official
routines always count. An uploaded one counts from `CT_MIN_SECTION_CLASSES` (3) classes or half the median of its
department, whichever is more, so that a one-row upload cannot turn "Probably free" into "Free".

"Until" follows back-to-back blocks: a room with classes from 10:00 to 11:30 and 11:30 to 13:00 shows
"occupied until 13:00".

Times are campus local (Asia/Dhaka) in minutes since midnight, using half-open intervals `[start, end)`.
Stored timestamps are UTC.

## Frontend (`frontend/src`)

| Folder | Job |
| --- | --- |
| `api/` | Typed fetch client and TanStack Query hooks. Server state lives only here |
| `store/` | Zustand map state (campus, building, floor, room, time, semester). Everything but the semester is mirrored to the URL for shareable links, and opening a building or room adds a history entry, so Back closes it |
| `lib/` | Pure helpers: campus clock, status wording, room search and filters |
| `features/map/` | 3D scene (lazy chunk with three.js), procedural and glTF buildings, DOM label layer |
| `features/list/` | 2D list: the keyboard path and the WebGL fallback |
| `features/routine/` | My routine: the student's section, remembered on the device by name |
| `features/room/` | Room panel: status, current and next class, day timeline, report form |
| `features/upload/` | Upload, parse preview editor, manual entry |
| `features/admin/` | Moderator and admin screens |

## Decisions

**No data is not free.** Every empty slot is qualified by coverage. This is the product's main promise, so the
API enforces it, not the UI.

**Uploads never silently replace published data.** Overlaps become conflicts for a moderator to settle, and
a crowd-sourced row can never replace a class from the master routine. Auto-publish happens only when every
row matches what is already published, and it never removes anything. When a class is published again after
a re-import or a section's re-upload, its old session is revived, so date-specific cancellations keep working.

**Nothing goes missing in silence.** An approval replaces the section's older routine, so a class the parser lost
would show an occupied room as free. The parser turns a cell it cannot read into a row the student has to fix, the
moderator sees which classes an approval removes (and has to confirm when it is half of them or more), and a row
held back by a conflict is published as soon as nothing is in its way.

**Semesters are chosen by date.** A calendar can have several active semesters with separate dates, so next
term can be set up early. Activating a semester archives only active semesters whose dates overlap it.

**The parser is untrusted code's neighbour.** PDFs are parsed in a separate process with a time limit and, on
Linux and macOS, a memory and CPU limit, at most `CT_PARSER_WORKERS` (2) at a time. Scanned PDFs without a text layer are rejected (OCR is out of MVP scope).
Every parse result goes through the student's preview and then a moderator.

**Procedural buildings first, glTF when ready.** Buildings are generated from footprint and room layout data, so
the map works before anyone models the campus. A building switches to its Blender model through `model_url`.
Rooms are matched by mesh name, so remodelling does not break status colours. If a model fails to load, the
procedural building is shown instead.

**Made-up data says so.** `app.seed` marks its buildings `is_placeholder`. While the chosen campus has one, a
banner shows on every page and the map labels the building itself (PRD section 0). Admins cannot take the mark
off: a new name would leave the made-up rooms and classes behind. The made-up semester has a calendar of its own,
so a real campus added later does not share it. Where a real building or its rooms have no known position, the
map says so.

**Labels are DOM, not WebGL.** Building and room labels are real buttons over the canvas, moved each frame by a
projector inside the scene. They stay sharp, can be reached with Tab and are read by screen readers. This also
avoids drei `<Html>`, which mounts a separate React root per label.

**The router does not use React transitions.** The map store changes at once. With transitions the router learned
of the new URL later, and a quick Back on a busy phone left the room open (`useTransitions={false}` in `main.tsx`).

**three.js loads only with the map.** The 3D scene is a lazy chunk (about 290 kB gzipped). The entry bundle is
about 110 kB gzipped, and the list, upload and admin pages never download three.js.

**Sync SQLAlchemy behind plain `def` endpoints.** FastAPI runs them in a thread pool. This is simpler than async
drivers for a small, read-heavy API; revisit it if request volume calls for it.

**Privacy by default.** Raw PDFs are deleted after review and never kept beyond `CT_RAW_PDF_RETENTION_DAYS`
(14). Student names and IDs are dropped at parse time. Teacher names are hidden from students unless
`CT_SHOW_TEACHER_NAMES=true`. Reports and uploads are tied to the signed-in account for moderation and audit only.

## Known limits

- The parser is tested on invented layouts only (`backend/tests/routine_layouts.py`). The PRD's target of 95% of
  rows needs at least ten of the university's real routine PDFs as a test set.
- No OCR for scanned routines, and no push notifications (both P1 in the PRD).
- A makeup class belongs to a room and a course, not a section. My routine shows it to every section that takes
  the course, with a note to check.
- Users can be demoted but not blocked.
- No per-IP rate limit in the API; put one in the reverse proxy.
- The parse job runs inside the API process. If that stops, the upload is marked as failed by the next upload
  or hourly clean-up, once it is five minutes old (15 parser timeouts).

## Assumptions to confirm with the university

The files and answers still needed are in [needed-from-owner.md](needed-from-owner.md).

- Weekend is Friday and Saturday, and opening hours are 08:00 to 18:00 (both set per semester and editable).
- In routines, times from 1:00 to 6:59 written without AM/PM are afternoon classes. In a grid, a slot that seems
  to start before the one to its left is an evening class.
- 90% section coverage is enough to call an empty slot "Free".
- Raw PDFs are kept for at most 14 days; parsed rows are kept with the semester.
- Teacher names stay hidden from students.

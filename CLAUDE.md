# Campus Twin: rules for AI coding agents

From section 0 of the PRD. They apply to developers too.

1. **No 3D modelling or scene code without the owner's material.** Ask for the photos and the other items in
   [docs/needed-from-owner.md](docs/needed-from-owner.md), then wait for them. Scene code is
   `frontend/src/features/map/` and any `.glb` model.
2. **No PDF parser work without real routines.** Ask for 2-3 real routine PDFs with names and IDs blurred. The
   parser is `backend/app/parser/`.
3. **Never invent buildings, floor counts, room numbers or layouts.** If a photo leaves something out or unclear,
   ask.
4. **Everything else can go ahead** (schema, API, availability rules). Label test data and placeholder blocks as
   placeholders: made-up buildings have `is_placeholder` set, and only `backend/app/seed.py` makes them.
5. **One building first.** Show the first modelled building to the owner and get approval before modelling the rest.

The map and the parser were first written before these rules, on made-up data. Fixing a bug in them is fine. New
modelling, layouts or routine formats wait for the owner.

How the code fits together: [docs/architecture.md](docs/architecture.md). Running and testing it:
[README.md](README.md).

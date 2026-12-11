"""Parser worker entry point: python -m app.parser.worker <pdf path> <max pages> [building code ...].

Prints one JSON object on stdout. Runs in its own process so a hostile or broken
PDF cannot hang or exhaust the API process.
"""

from __future__ import annotations

import json
import logging
import sys
from pathlib import Path

from app.parser.routine_pdf import ParseError, parse_routine_pdf


def main(argv: list[str]) -> int:
    logging.basicConfig(level=logging.WARNING, stream=sys.stderr)
    if len(argv) < 3:
        sys.stderr.write("usage: python -m app.parser.worker <pdf> <max_pages> [building_code ...]\n")
        return 2
    try:
        rows = parse_routine_pdf(Path(argv[1]), max_pages=int(argv[2]), building_codes=frozenset(argv[3:]))
        result: dict[str, object] = {"ok": True, "rows": [r.to_dict() for r in rows]}
    except ParseError as exc:
        result = {"ok": False, "code": exc.code, "message": exc.message}
    except Exception:
        logging.exception("Unexpected parser failure")
        result = {"ok": False, "code": "parse_failed", "message": "Could not read this PDF."}
    sys.stdout.write(json.dumps(result))
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))

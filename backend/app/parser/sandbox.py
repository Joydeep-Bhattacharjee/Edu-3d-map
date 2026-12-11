"""Run the parser in a child process with time and memory limits (PRD 9, security).

Memory limits use RLIMIT_AS on Linux and macOS. Windows has no equivalent in the
standard library, so there only the time limit applies; production runs on Linux.
"""

from __future__ import annotations

import json
import logging
import os
import subprocess
import sys
from collections.abc import Callable, Iterable
from pathlib import Path
from typing import Any

from app.config import BACKEND_ROOT

logger = logging.getLogger(__name__)

_FAILED = {"ok": False, "code": "parse_failed", "message": "Could not read this PDF."}


def _limits(memory_mb: int, cpu_seconds: int) -> Callable[[], None] | None:
    if os.name != "posix":
        return None

    def apply() -> None:
        import resource

        memory = memory_mb * 1024 * 1024
        resource.setrlimit(resource.RLIMIT_AS, (memory, memory))
        resource.setrlimit(resource.RLIMIT_CPU, (cpu_seconds, cpu_seconds))

    return apply


# Variables the interpreter needs to start on each platform. Everything else, the API's
# CT_* secrets included, stays out of reach of code that reads untrusted PDFs.
_PASSED_ENV = ("PATH", "SYSTEMROOT", "WINDIR", "TEMP", "TMP", "TMPDIR", "LANG", "LC_ALL")


def child_env() -> dict[str, str]:
    env = {key: os.environ[key] for key in _PASSED_ENV if key in os.environ}
    env["PYTHONPATH"] = str(BACKEND_ROOT)
    env["PYTHONIOENCODING"] = "utf-8"
    return env


def run_parser(
    path: Path, *, max_pages: int, timeout_seconds: int, memory_mb: int, building_codes: Iterable[str] = ()
) -> dict[str, Any]:
    path = path.resolve()  # the child runs in another folder, where a relative path means nothing
    # -P: do not put the working directory on sys.path; -s: no user site-packages.
    command = [sys.executable, "-P", "-s", "-m", "app.parser.worker", str(path), str(max_pages), *building_codes]
    try:
        completed = subprocess.run(  # noqa: S603 - fixed argv, no shell
            command,
            cwd=path.parent,
            env=child_env(),
            capture_output=True,
            text=True,
            timeout=timeout_seconds,
            check=False,
            preexec_fn=_limits(memory_mb, timeout_seconds),  # noqa: PLW1509
        )
    except subprocess.TimeoutExpired:
        return {
            "ok": False,
            "code": "parse_timeout",
            "message": "Reading this PDF took too long. Try a smaller file or enter rows manually.",
        }
    if completed.returncode != 0:
        # stderr can quote PDF text (student names): log the exit code only.
        logger.warning("Parser exited with code %s", completed.returncode)
        return dict(_FAILED)
    try:
        result = json.loads(completed.stdout)
    except json.JSONDecodeError:
        logger.warning("Parser returned invalid JSON")
        return dict(_FAILED)
    return result if isinstance(result, dict) else dict(_FAILED)

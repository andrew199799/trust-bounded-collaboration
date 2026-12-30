"""CLI entrypoint for launching the optional local loopback TBC Workbench."""
from __future__ import annotations

import argparse
from pathlib import Path
import sys
import uvicorn

from .server import create_app

_LOOPBACK_HOSTS = frozenset({"127.0.0.1", "localhost", "::1"})


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="tbc-workbench",
        description="Launch the optional local loopback TBC Workbench (experimental).",
    )
    parser.add_argument("--host", default="127.0.0.1", help="Bind address (default: 127.0.0.1)")
    parser.add_argument("--port", type=int, default=8788, help="Bind port (default: 8788)")
    parser.add_argument("--db", default="tbc_workbench.sqlite3", help="SQLite state path")
    parser.add_argument("--exports", default="tbc_exports", help="Atomic export directory")
    parser.add_argument(
        "--allow-non-loopback",
        action="store_true",
        help="Explicitly allow binding a non-loopback address (not recommended).",
    )
    args = parser.parse_args(argv)
    if args.host.strip().lower() not in _LOOPBACK_HOSTS and not args.allow_non_loopback:
        print(
            "Refusing to bind non-loopback host without --allow-non-loopback.",
            file=sys.stderr,
        )
        return 2
    app = create_app(db_path=Path(args.db), exports_dir=Path(args.exports))
    uvicorn.run(app, host=args.host, port=args.port)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

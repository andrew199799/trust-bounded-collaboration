"""Local launcher for Midnight Showrunner 2027 powered by TBC 1.1.0 (L1 + L2 + L3).

Run from the repository checkout after `pip install -e ".[workbench]"`:
    python examples/midnight_showrunner/app.py
"""
from __future__ import annotations

import argparse
from contextlib import asynccontextmanager
from pathlib import Path
import shutil
import sys
import tempfile
from typing import Any, AsyncIterator

from fastapi import HTTPException
from fastapi.responses import RedirectResponse
from fastapi.staticfiles import StaticFiles
import uvicorn

HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

from showrunner_pack import SYNTHETIC_RADAR_PNG, FireworksShowPack  # noqa: E402
from tbc_kernel import DecisionConflictError  # noqa: E402
from tbc_workbench import create_app  # noqa: E402

WEB_DIR = HERE / "web"
SANDBOX_BOOTSTRAP_SHA256 = "sha256-hfuoliLQrRwHlUiA8FvDgf/m74Kae/VBwkDpK0aidBA="
GAME_CSP = (
    f"default-src 'self'; script-src 'self' '{SANDBOX_BOOTSTRAP_SHA256}'; style-src 'self'; "
    "img-src 'self' data: blob:; connect-src 'self' https://api.openai.com "
    "https://generativelanguage.googleapis.com https://api.deepseek.com https://openrouter.ai; "
    "worker-src blob: data:; child-src blob: data:; frame-src blob:; "
    "form-action 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'"
)


def build_showrunner_app(
    *,
    db_path: Path | str | None = None,
    exports_dir: Path | str | None = None,
    auth_token: str | None = None,
) -> Any:
    """Create a FastAPI app wrapping TBC Workbench + FireworksShowPack + Midnight Showrunner UI."""
    ephemeral_dir: Path | None = None
    if db_path is None or exports_dir is None:
        ephemeral_dir = Path(tempfile.mkdtemp(prefix="tbc_midnight_2027_"))
        db_path = db_path or (ephemeral_dir / "showrunner.sqlite3")
        exports_dir = exports_dir or (ephemeral_dir / "exports")

    pack = FireworksShowPack(initial_budget=2500, simulate_midnight_timeout_once=True)
    app = create_app(
        db_path=db_path,
        exports_dir=exports_dir,
        packs=[pack],
        auth_token=auth_token,
    )
    app.state.showrunner_pack = pack
    app.state.ephemeral_dir = ephemeral_dir

    if ephemeral_dir is not None:
        inner_lifespan = app.router.lifespan_context

        @asynccontextmanager
        async def managed_lifespan(target_app: Any) -> AsyncIterator[None]:
            try:
                async with inner_lifespan(target_app):
                    yield
            finally:
                shutil.rmtree(ephemeral_dir, ignore_errors=True)

        app.router.lifespan_context = managed_lifespan

    @app.get("/api/showrunner/state")
    async def showrunner_state() -> dict[str, Any]:
        return {
            "initial_budget": pack.initial_budget,
            "remaining_budget": pack.remaining_budget,
            "launched_shows": list(pack.launched_shows.values()),
            "launch_calls": pack.launch_calls,
        }

    @app.post("/api/showrunner/tasks/{task_id}/attach-wind-radar")
    async def attach_wind_radar(task_id: str) -> dict[str, Any]:
        detail = app.state.kernel.get_task(task_id)
        if detail is None:
            raise HTTPException(status_code=404, detail=f"Task not found: {task_id}")
        art_id = detail["task"]["latest_artifact_id"]
        if not art_id:
            raise HTTPException(status_code=409, detail="Task has no artifact yet.")
        meta = app.state.kernel.put_attachment_bytes(
            SYNTHETIC_RADAR_PNG,
            filename="crosswind_radar_2357.png",
            description="23:57 Riverfront wind radar snapshot",
            role="meaning_bearing",
        )
        try:
            new_art = app.state.kernel.attach_artifact_media(art_id, meta, actor="Weather Desk")
        except DecisionConflictError as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from None
        return {"artifact": new_art, "detail": app.state.kernel.get_task(task_id)}

    @app.middleware("http")
    async def game_sandbox_csp(request: Any, call_next: Any) -> Any:
        response = await call_next(request)
        path = request.url.path
        if path == "/game" or path.startswith("/game/"):
            response.headers["Content-Security-Policy"] = GAME_CSP
        return response

    app.mount("/game", StaticFiles(directory=str(WEB_DIR), html=True), name="midnight_showrunner_web")

    @app.get("/play")
    async def play_index() -> RedirectResponse:
        return RedirectResponse(url="/game/")

    return app


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Launch Midnight Showrunner 2027 (TBC 1.1.0 showcase).")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8790)
    args = parser.parse_args(argv)
    if args.host not in ("127.0.0.1", "localhost", "::1"):
        print("Local showcase binds loopback only by default.", file=sys.stderr)
        return 2
    app = build_showrunner_app()
    print(f"[Midnight Showrunner 2027] Open http://{args.host}:{args.port}/game/ in your browser.", file=sys.stderr)
    uvicorn.run(app, host=args.host, port=args.port)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

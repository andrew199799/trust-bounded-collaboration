"""Optional local loopback FastAPI + SSE shell wrapping TBCKernel (L3, experimental)."""
from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager
import json
import os
from pathlib import Path
import sys
from typing import Any, AsyncIterator

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles
from starlette.middleware.trustedhost import TrustedHostMiddleware

from tbc_kernel import (
    AcceptanceUpdateRequest,
    AttachmentError,
    AttachmentIntegrityError,
    DecisionConflictError,
    DecisionRequest,
    DomainPack,
    MissionCreate,
    PublishAbortRequest,
    PublishDefinitiveError,
    PublishReconcileRequest,
    TBCKernel,
    TaskCreate,
    atomic_private_write,
)
from tbc_kernel.engine import UNSET

from .security import WorkbenchSecurity

__version__ = "1.1.0"
STATIC_DIR = Path(__file__).resolve().parent / "static"


def create_app(
    *,
    db_path: Path | str = "tbc_workbench.sqlite3",
    exports_dir: Path | str = "tbc_exports",
    packs: list[DomainPack] | None = None,
    auth_token: str | None = None,
    allowed_hosts: list[str] | None = None,
    token_file: Path | str | None = None,
) -> FastAPI:
    """Create a local loopback FastAPI app around TBCKernel.

    Hosts with their own backend and UI should embed `tbc_kernel.TBCKernel` directly
    in-process rather than running this optional Workbench server.
    """
    security = WorkbenchSecurity.resolve(
        auth_token=auth_token,
        allowed_http_hosts=allowed_hosts,
    )

    resolved_token_file: Path | None = None
    env_token_file = os.environ.get("TBC_WORKBENCH_TOKEN_FILE", "").strip()
    if token_file is not None:
        resolved_token_file = Path(token_file).expanduser().resolve()
    elif env_token_file:
        resolved_token_file = Path(env_token_file).expanduser().resolve()
    elif security.token_generated and str(db_path) != ":memory:":
        resolved_token_file = Path(db_path).expanduser().resolve().parent / "workbench.token"

    kernel = TBCKernel(
        db_path=db_path,
        exports_dir=exports_dir,
        packs=packs,
        role_policy=security.check_role,
        lock_state=False,
        reconcile_on_startup=False,
    )

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
        written_token_file: Path | None = None
        try:
            kernel.acquire_lock()
            kernel.reconcile_interrupted_tasks()
            if resolved_token_file is not None:
                written_token_file = atomic_private_write(resolved_token_file, security.auth_token + "\n")
            if security.token_generated:
                hint = f"  Token file (private ACL): {written_token_file}\n" if written_token_file else ""
                print(
                    "[TBC Workbench] Generated per-launch local access token (reusable until server exits).\n"
                    f"{hint}"
                    "  Send header: Authorization: Bearer <token>\n"
                    "  (or set TBC_WORKBENCH_TOKEN for a fixed local token)",
                    file=sys.stderr,
                    flush=True,
                )
            yield
        finally:
            kernel.close()
            if written_token_file is not None:
                try:
                    written_token_file.unlink(missing_ok=True)
                except OSError:
                    pass

    app = FastAPI(
        title="TBC Workbench (Experimental)",
        version=__version__,
        lifespan=lifespan,
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
    )
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=list(security.allowed_http_hosts))

    @app.middleware("http")
    async def security_and_auth_middleware(request: Request, call_next: Any) -> Response:
        path = request.url.path
        if path.startswith("/api/") and path != "/api/health":
            header = request.headers.get("authorization", "")
            supplied = header[7:].strip() if header.lower().startswith("bearer ") else None
            if supplied is None and path == "/api/events":
                supplied = request.query_params.get("token")
            if not security.token_matches(supplied):
                return JSONResponse(
                    status_code=401,
                    content={"detail": "Missing or invalid Workbench Bearer token."},
                    headers={"WWW-Authenticate": "Bearer"},
                )
        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("Referrer-Policy", "no-referrer")
        response.headers.setdefault("X-Frame-Options", "DENY")
        if not path.startswith("/api/attachments/"):
            response.headers.setdefault(
                "Content-Security-Policy",
                "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob:; "
                "form-action 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'",
            )
        return response

    app.state.kernel = kernel
    app.state.security = security

    @app.get("/api/health")
    async def health() -> dict[str, str]:
        return {"status": "ok", "version": __version__, "maturity": "experimental"}

    @app.get("/api/packs")
    async def list_packs() -> dict[str, Any]:
        return {"packs": kernel.list_packs()}

    @app.get("/api/missions")
    async def list_missions() -> dict[str, Any]:
        return {"missions": kernel.list_missions()}

    @app.post("/api/missions")
    async def create_mission(req: MissionCreate) -> dict[str, Any]:
        try:
            return kernel.create_mission(req)
        except (ValueError, KeyError) as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from None

    @app.post("/api/missions/{mission_id}/tasks")
    async def create_task(mission_id: str, req: TaskCreate) -> dict[str, Any]:
        try:
            return {"task": kernel.create_task(mission_id, req)}
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from None
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from None

    @app.get("/api/queue")
    async def decision_queue() -> dict[str, Any]:
        return {"items": kernel.list_decision_queue()}

    @app.get("/api/tasks/{task_id}")
    async def get_task(task_id: str) -> dict[str, Any]:
        detail = kernel.get_task(task_id)
        if detail is None:
            raise HTTPException(status_code=404, detail=f"Task not found: {task_id}")
        return detail

    @app.post("/api/tasks/{task_id}/start")
    async def start_task(task_id: str) -> dict[str, Any]:
        try:
            task = kernel.start_task(task_id)
            return {"task": task}
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from None
        except DecisionConflictError as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from None

    @app.post("/api/tasks/{task_id}/acceptance")
    async def update_acceptance(task_id: str, req: AcceptanceUpdateRequest) -> dict[str, Any]:
        expected_latest = (
            req.expected_latest_artifact_id
            if "expected_latest_artifact_id" in req.model_fields_set
            else UNSET
        )
        try:
            return kernel.orchestrator.update_acceptance(
                task_id, req, expected_latest_artifact_id=expected_latest
            )
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from None
        except DecisionConflictError as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from None

    @app.post("/api/tasks/{task_id}/decisions")
    async def apply_decision(task_id: str, req: DecisionRequest) -> dict[str, Any]:
        expected_latest = (
            req.expected_latest_artifact_id
            if "expected_latest_artifact_id" in req.model_fields_set
            else UNSET
        )
        try:
            return kernel.decide(task_id, req, expected_latest_artifact_id=expected_latest)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from None
        except DecisionConflictError as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from None
        except PublishDefinitiveError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from None
        except Exception as exc:
            if req.decision_type == "ACCEPT_AND_PUBLISH":
                raise HTTPException(
                    status_code=502,
                    detail=f"Publish outcome uncertain; reconcile receipt before retrying ({type(exc).__name__}).",
                ) from None
            raise HTTPException(
                status_code=500,
                detail=f"Decision handler failed ({type(exc).__name__}).",
            ) from None

    @app.post("/api/tasks/{task_id}/publish/reconcile")
    async def reconcile_publish(task_id: str, req: PublishReconcileRequest) -> dict[str, Any]:
        try:
            return kernel.orchestrator.reconcile_publish_receipt(task_id, req)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from None
        except DecisionConflictError as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from None
        except PublishDefinitiveError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from None
        except Exception as exc:
            raise HTTPException(
                status_code=502,
                detail=f"Reconciliation retry outcome uncertain ({type(exc).__name__}).",
            ) from None

    @app.post("/api/tasks/{task_id}/publish/abort")
    async def abort_publish(task_id: str, req: PublishAbortRequest) -> dict[str, Any]:
        try:
            return kernel.orchestrator.abort_uncertain_publish(task_id, req)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from None
        except DecisionConflictError as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from None

    @app.get("/api/attachments/{ref}")
    async def get_attachment(ref: str) -> Response:
        try:
            data, mime = kernel.get_attachment_bytes(ref)
        except AttachmentIntegrityError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from None
        except AttachmentError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from None
        return Response(
            content=data,
            media_type=mime,
            headers={
                "X-Content-Type-Options": "nosniff",
                "Content-Security-Policy": "sandbox",
                "Cache-Control": "private, max-age=3600",
            },
        )

    @app.get("/api/calibration")
    async def calibration() -> dict[str, Any]:
        return kernel.calibration_summary()

    @app.get("/api/audit/chain")
    async def audit_chain() -> dict[str, Any]:
        return kernel.verify_decision_chain()

    @app.get("/api/events")
    async def events(request: Request) -> StreamingResponse:
        queue = kernel.bus.subscribe()

        async def stream() -> AsyncIterator[str]:
            try:
                yield "event: connected\ndata: {\"status\":\"ok\"}\n\n"
                while not await request.is_disconnected():
                    try:
                        event = await asyncio.wait_for(queue.get(), timeout=15.0)
                        yield f"event: {event['type']}\ndata: {json.dumps(event, ensure_ascii=False)}\n\n"
                    except asyncio.TimeoutError:
                        yield ": keepalive\n\n"
            finally:
                kernel.bus.unsubscribe(queue)

        return StreamingResponse(stream(), media_type="text/event-stream")

    if STATIC_DIR.is_dir():
        app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")

        @app.get("/")
        async def index() -> FileResponse:
            return FileResponse(STATIC_DIR / "index.html")

    return app

"""High-level embeddable TBCKernel facade (L2, experimental)."""
from __future__ import annotations

import asyncio
from pathlib import Path
from typing import Any

from .attachments import AttachmentStore
from .engine import (
    REVIEW_CONTEXT_MAX_CHARS,
    UNSET,
    EventBus,
    Orchestrator,
    RolePolicy,
)
from .errors import DecisionConflictError
from .models import (
    AcceptanceUpdateRequest,
    DecisionRequest,
    MissionCreate,
    PublishAbortRequest,
    PublishReconcileRequest,
    ReworkReason,
    TaskCreate,
    TaskStatus,
)
from .pack import DomainPack, PackRegistry
from .secrets import SecretStore
from .statelock import StateLock
from .storage import Store


class TBCKernel:
    """Embeddable Python SDK for bounded build -> independent review -> Human acceptance -> publish.

    Zero web framework or domain lock-in. Bridges every Human publish decision through
    L1 `tbc.evaluate()` to produce deterministic `tbc.receipt.v1` receipts.
    """

    def __init__(
        self,
        *,
        db_path: str | Path,
        exports_dir: str | Path,
        packs: list[DomainPack] | None = None,
        role_policy: RolePolicy | None = None,
        lock_state: bool = True,
        reconcile_on_startup: bool = True,
        secret_store: SecretStore | None = None,
        attachment_store: AttachmentStore | None = None,
        review_context_max_chars: int = REVIEW_CONTEXT_MAX_CHARS,
        require_distinct_models: bool = False,
    ) -> None:
        self._state_lock = StateLock(db_path)
        if lock_state:
            self._state_lock.acquire()
        try:
            self.store = Store(db_path, secret_store=secret_store, attachment_store=attachment_store)
            self.exports_dir = Path(exports_dir).resolve()
            self.packs = PackRegistry(packs)
            self.bus = EventBus()
            self.role_policy = role_policy
            self.require_distinct_models = bool(require_distinct_models)
            self.orchestrator = Orchestrator(
                self.store,
                self.exports_dir,
                self.packs,
                self.bus,
                role_policy=role_policy,
                review_context_max_chars=review_context_max_chars,
                require_distinct_models=self.require_distinct_models,
            )
            self.startup_recovery: dict[str, list[str]] = (
                self.reconcile_interrupted_tasks()
                if reconcile_on_startup
                else {"recovered_running_tasks": [], "interrupted_publishes": []}
            )
        except Exception:
            self._state_lock.release()
            raise

    def acquire_lock(self) -> None:
        self._state_lock.acquire()

    def reconcile_interrupted_tasks(self) -> dict[str, list[str]]:
        self.startup_recovery = self.store.reconcile_interrupted_state()
        return self.startup_recovery

    def close(self) -> None:
        for bg in list(self.orchestrator._active.values()):
            if not bg.done():
                bg.cancel()
        self.store.close()
        self._state_lock.release()

    def __enter__(self) -> TBCKernel:
        return self

    def __exit__(self, *_exc: object) -> None:
        self.close()

    def register_pack(self, pack: DomainPack) -> None:
        self.packs.register(pack)

    def list_packs(self) -> dict[str, dict[str, Any]]:
        return self.packs.list_descriptions()

    def create_mission(self, req: MissionCreate) -> dict[str, Any]:
        pack = self.packs.get(req.pack_id)
        default_b, default_r = pack.default_roles()
        builder = req.builder_config or default_b
        reviewer = req.reviewer_config or default_r
        if builder.secret_ref.strip() or reviewer.secret_ref.strip():
            raise ValueError(
                "Caller-supplied secret_ref is forbidden on create_mission; supply api_key or api_key_env instead."
            )
        self.orchestrator.validate_roles(builder, reviewer, check_policy=True)
        if req.auto_start:
            self._require_event_loop("create_mission(auto_start=True)")

        publish_target = req.publish_target.strip() or pack.default_publish_target
        mission = self.store.create_mission(
            title=req.title.strip(),
            goal=req.goal.strip(),
            acceptance=req.acceptance.strip(),
            pack_id=pack.pack_id,
            max_rounds=req.max_rounds,
            builder_config=builder.model_dump(),
            reviewer_config=reviewer.model_dump(),
            publish_target=publish_target,
            require_media_inspection=req.require_media_inspection,
        )
        task = self.store.create_task(
            mission_id=mission["id"],
            title=req.title.strip(),
            instructions=req.goal.strip(),
            max_rounds=req.max_rounds,
        )
        if req.auto_start:
            self.orchestrator.start_task(task["id"])
        self.bus.publish("mission_created", {"mission_id": mission["id"], "task_id": task["id"]})
        return {"mission": mission, "task": self.store.get_task(task["id"])}

    def create_task(self, mission_id: str, req: TaskCreate) -> dict[str, Any]:
        mission = self.store.get_mission(mission_id, redact=True)
        if mission is None:
            raise KeyError(f"Mission not found: {mission_id}")
        if req.auto_start:
            self._require_event_loop("create_task(auto_start=True)")
        task = self.store.create_task(
            mission_id=mission_id,
            title=req.title.strip(),
            instructions=req.instructions.strip(),
            max_rounds=req.max_rounds or mission["max_rounds"],
        )
        if req.auto_start:
            self.orchestrator.start_task(task["id"])
        return self.store.get_task(task["id"])  # type: ignore[return-value]

    @staticmethod
    def _require_event_loop(operation: str) -> None:
        try:
            asyncio.get_running_loop()
        except RuntimeError as exc:
            raise RuntimeError(
                f"{operation} requires a running asyncio event loop; pass auto_start=False and call "
                "asyncio.run(kernel.run_until_pause(task_id)) from synchronous code."
            ) from exc

    def start_task(self, task_id: str) -> dict[str, Any]:
        return self.orchestrator.start_task(task_id)

    async def run_until_pause(
        self,
        task_id: str,
        timeout: float = 120.0,
        *,
        cancel_on_timeout: bool = False,
    ) -> dict[str, Any]:
        """Run a DRAFT task until pause; idempotent on already-paused or terminal tasks."""
        task = self.store.get_task(task_id)
        if task is None:
            raise KeyError(f"Task not found: {task_id}")
        if self.orchestrator.is_running(task_id):
            return await self.orchestrator.wait_task(
                task_id, timeout=timeout, cancel_on_timeout=cancel_on_timeout
            )
        if task["status"] == "DRAFT":
            self.orchestrator.start_task(task_id)
            return await self.orchestrator.wait_task(
                task_id, timeout=timeout, cancel_on_timeout=cancel_on_timeout
            )
        if task["status"] == "PUBLISHING":
            raise DecisionConflictError(f"Task '{task_id}' is currently PUBLISHING.")
        detail = self.get_task(task_id)
        assert detail is not None
        return detail

    def get_task(self, task_id: str) -> dict[str, Any] | None:
        return self.orchestrator.get_task_detail(task_id)

    def list_missions(self) -> list[dict[str, Any]]:
        return self.store.list_missions()

    def list_tasks(self, *, mission_id: str | None = None) -> list[dict[str, Any]]:
        return self.store.list_tasks(mission_id=mission_id)

    def list_decision_queue(self) -> list[dict[str, Any]]:
        items: list[dict[str, Any]] = []
        for task in self.store.list_tasks():
            if task["status"] in ("AWAITING_ACCEPTANCE", "NEEDS_HUMAN", "FAILED"):
                detail = self.get_task(task["id"])
                if detail is not None:
                    items.append(
                        {
                            "task": detail["task"],
                            "mission": detail["mission"],
                            "approval_summary": detail["approval_summary"],
                        }
                    )
        return items

    def put_attachment_bytes(
        self,
        data: bytes,
        *,
        filename: str,
        description: str = "",
        role: str = "meaning_bearing",
    ) -> dict[str, Any]:
        return self.store.attachment_store.put_bytes(
            data, filename=filename, description=description, role=role
        )

    def get_attachment_bytes(self, ref: str) -> tuple[bytes, str]:
        return self.store.attachment_store.get_bytes(ref)

    def attach_artifact_media(
        self,
        artifact_id: str,
        attachment_meta: dict[str, Any],
        *,
        actor: str,
    ) -> dict[str, Any]:
        return self.orchestrator.attach_artifact_media(artifact_id, attachment_meta, actor=actor)

    def update_acceptance(
        self,
        task_id: str,
        *,
        actor: str,
        amendment: str,
        note: str = "",
        expected_status: TaskStatus | None = None,
        expected_acceptance_version: int | None = None,
        expected_latest_artifact_id: Any = UNSET,
    ) -> dict[str, Any]:
        kwargs: dict[str, Any] = {
            "actor": actor,
            "amendment": amendment,
            "note": note,
            "expected_status": expected_status,
            "expected_acceptance_version": expected_acceptance_version,
        }
        if expected_latest_artifact_id is not UNSET:
            kwargs["expected_latest_artifact_id"] = expected_latest_artifact_id
        req = AcceptanceUpdateRequest(**kwargs)
        return self.orchestrator.update_acceptance(task_id, req)

    def decide(
        self,
        task_id: str,
        req: DecisionRequest,
        *,
        expected_latest_artifact_id: Any = UNSET,
    ) -> dict[str, Any]:
        return self.orchestrator.apply_decision(
            task_id, req, expected_latest_artifact_id=expected_latest_artifact_id
        )

    def accept_and_publish(
        self,
        task_id: str,
        *,
        actor: str,
        note: str = "",
        override: bool = False,
        target_artifact_id: str | None = None,
        target_artifact_sha256: str | None = None,
        expected_latest_artifact_id: Any = UNSET,
        expected_status: TaskStatus | None = None,
        expected_acceptance_version: int | None = None,
    ) -> dict[str, Any]:
        kwargs: dict[str, Any] = {
            "decision_type": "ACCEPT_AND_PUBLISH",
            "actor": actor,
            "note": note,
            "override": override,
            "target_artifact_id": target_artifact_id,
            "target_artifact_sha256": target_artifact_sha256,
            "expected_status": expected_status,
            "expected_acceptance_version": expected_acceptance_version,
        }
        if expected_latest_artifact_id is not UNSET:
            kwargs["expected_latest_artifact_id"] = expected_latest_artifact_id
        return self.decide(task_id, DecisionRequest(**kwargs))

    def reject_for_rework(
        self,
        task_id: str,
        *,
        actor: str,
        feedback: str = "",
        acceptance_amendment: str = "",
        rework_reason: ReworkReason = "unknown",
        note: str = "",
        target_artifact_id: str | None = None,
        target_artifact_sha256: str | None = None,
        expected_latest_artifact_id: Any = UNSET,
        expected_status: TaskStatus | None = None,
        expected_acceptance_version: int | None = None,
    ) -> dict[str, Any]:
        kwargs: dict[str, Any] = {
            "decision_type": "REJECT_REWORK",
            "actor": actor,
            "note": note,
            "feedback": feedback,
            "acceptance_amendment": acceptance_amendment,
            "rework_reason": rework_reason,
            "target_artifact_id": target_artifact_id,
            "target_artifact_sha256": target_artifact_sha256,
            "expected_status": expected_status,
            "expected_acceptance_version": expected_acceptance_version,
        }
        if expected_latest_artifact_id is not UNSET:
            kwargs["expected_latest_artifact_id"] = expected_latest_artifact_id
        return self.decide(task_id, DecisionRequest(**kwargs))

    def extend_rounds(
        self,
        task_id: str,
        *,
        actor: str,
        extra_rounds: int = 1,
        note: str = "",
        expected_status: TaskStatus | None = None,
        expected_latest_artifact_id: Any = UNSET,
        expected_acceptance_version: int | None = None,
    ) -> dict[str, Any]:
        kwargs: dict[str, Any] = {
            "decision_type": "EXTEND_ROUNDS",
            "actor": actor,
            "note": note,
            "extra_rounds": extra_rounds,
            "expected_status": expected_status,
            "expected_acceptance_version": expected_acceptance_version,
        }
        if expected_latest_artifact_id is not UNSET:
            kwargs["expected_latest_artifact_id"] = expected_latest_artifact_id
        return self.decide(task_id, DecisionRequest(**kwargs))

    def retry_failed(
        self,
        task_id: str,
        *,
        actor: str,
        note: str = "",
        expected_status: TaskStatus | None = None,
        expected_latest_artifact_id: Any = UNSET,
        expected_acceptance_version: int | None = None,
    ) -> dict[str, Any]:
        kwargs: dict[str, Any] = {
            "decision_type": "RETRY_FAILED",
            "actor": actor,
            "note": note,
            "expected_status": expected_status,
            "expected_acceptance_version": expected_acceptance_version,
        }
        if expected_latest_artifact_id is not UNSET:
            kwargs["expected_latest_artifact_id"] = expected_latest_artifact_id
        return self.decide(task_id, DecisionRequest(**kwargs))

    def cancel_task(
        self,
        task_id: str,
        *,
        actor: str,
        note: str = "",
        expected_status: TaskStatus | None = None,
        expected_latest_artifact_id: Any = UNSET,
        expected_acceptance_version: int | None = None,
    ) -> dict[str, Any]:
        kwargs: dict[str, Any] = {
            "decision_type": "CANCEL",
            "actor": actor,
            "note": note,
            "expected_status": expected_status,
            "expected_acceptance_version": expected_acceptance_version,
        }
        if expected_latest_artifact_id is not UNSET:
            kwargs["expected_latest_artifact_id"] = expected_latest_artifact_id
        return self.decide(task_id, DecisionRequest(**kwargs))

    def reconcile_publish_receipt(
        self,
        task_id: str,
        *,
        actor: str,
        note: str = "",
        retry_if_unconfirmed: bool = False,
    ) -> dict[str, Any]:
        req = PublishReconcileRequest(
            actor=actor,
            note=note,
            retry_if_unconfirmed=retry_if_unconfirmed,
        )
        return self.orchestrator.reconcile_publish_receipt(task_id, req)

    def abort_uncertain_publish(
        self,
        task_id: str,
        *,
        actor: str,
        note: str,
    ) -> dict[str, Any]:
        req = PublishAbortRequest(actor=actor, note=note)
        return self.orchestrator.abort_uncertain_publish(task_id, req)

    def verify_decision_chain(self) -> dict[str, Any]:
        return self.store.verify_decision_chain()

    def calibration_summary(self) -> dict[str, Any]:
        return self.orchestrator.calibration_summary()

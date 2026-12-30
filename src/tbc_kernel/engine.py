"""Dual-role orchestrator, TBC L1 receipt bridge, concurrency locking, and fail-closed publish."""
from __future__ import annotations

import asyncio
import hashlib
import json
from pathlib import Path
import sqlite3
import time
from typing import Any, Callable

import tbc

from .attachments import AttachmentIntegrityError, normalize_attachment_role
from .errors import DecisionConflictError, PublishDefinitiveError
from .models import (
    AcceptanceUpdateRequest,
    DecisionRequest,
    PublishAbortRequest,
    PublishReconcileRequest,
    ReviewOutput,
    RoleConfig,
)
from .pack import DomainPack, PackRegistry, PublishResult
from .runners import extract_json_object, get_runner, normalize_token_usage
from .secrets import redact_secret_text
from .storage import Store, utc_now

REVIEW_CONTEXT_MAX_CHARS = 120_000

ALLOWED_REVIEW_FACTS = frozenset(
    {
        "SCHEMA_VALID",
        "SCHEMA_INVALID",
        "HAS_MEANING_BEARING_ATTACHMENTS",
        "HAS_SUPPLEMENTAL_UNREVIEWED_ATTACHMENTS",
        "ATTACHMENT_INTEGRITY_VERIFIED",
        "ACCEPTANCE_AMENDED",
        "PRIOR_ROUNDS_EXIST",
    }
)

DECISION_ALLOWED_FROM: dict[str, frozenset[str]] = {
    "ACCEPT_AND_PUBLISH": frozenset({"AWAITING_ACCEPTANCE", "NEEDS_HUMAN"}),
    "REJECT_REWORK": frozenset({"AWAITING_ACCEPTANCE", "NEEDS_HUMAN"}),
    "EXTEND_ROUNDS": frozenset({"AWAITING_ACCEPTANCE", "NEEDS_HUMAN", "FAILED"}),
    "RETRY_FAILED": frozenset({"FAILED", "NEEDS_HUMAN"}),
    "CANCEL": frozenset({"DRAFT", "AWAITING_ACCEPTANCE", "NEEDS_HUMAN", "FAILED"}),
}

RolePolicy = Callable[[RoleConfig], None]
UNSET = object()


class EventBus:
    """Lightweight in-process async pub/sub for live task progress updates."""

    def __init__(self) -> None:
        self._subscribers: set[asyncio.Queue[dict[str, Any]]] = set()

    def subscribe(self) -> asyncio.Queue[dict[str, Any]]:
        queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=256)
        self._subscribers.add(queue)
        return queue

    def unsubscribe(self, queue: asyncio.Queue[dict[str, Any]]) -> None:
        self._subscribers.discard(queue)

    def publish(self, event_type: str, payload: dict[str, Any]) -> None:
        event = {"type": event_type, "timestamp": utc_now(), "payload": payload}
        for queue in list(self._subscribers):
            try:
                queue.put_nowait(event)
            except asyncio.QueueFull:
                pass


def compute_review_facts(
    *,
    artifact: dict[str, Any],
    task: dict[str, Any],
    attachments_verified: bool,
) -> list[str]:
    """Produce deterministic, fixed-vocabulary facts for the independent Reviewer."""
    facts: list[str] = ["SCHEMA_VALID" if artifact.get("valid") else "SCHEMA_INVALID"]
    refs = artifact.get("media_refs") or []
    if any(r.get("role") == "meaning_bearing" for r in refs if isinstance(r, dict)):
        facts.append("HAS_MEANING_BEARING_ATTACHMENTS")
    if any(r.get("role") == "supplemental_unreviewed" for r in refs if isinstance(r, dict)):
        facts.append("HAS_SUPPLEMENTAL_UNREVIEWED_ATTACHMENTS")
    if refs and attachments_verified:
        facts.append("ATTACHMENT_INTEGRITY_VERIFIED")
    if int(task.get("acceptance_version") or 0) > 0:
        facts.append("ACCEPTANCE_AMENDED")
    if int(artifact.get("round_no") or 1) > 1:
        facts.append("PRIOR_ROUNDS_EXIST")
    assert all(f in ALLOWED_REVIEW_FACTS for f in facts)
    return facts


def _compute_media_scope(
    artifact: dict[str, Any],
    claimed_inspected_refs: list[str] | set[str],
) -> tuple[str, list[str], list[str], list[str]]:
    refs = [r for r in (artifact.get("media_refs") or []) if isinstance(r, dict)]
    attached_set = {str(r["ref"]) for r in refs if r.get("ref")}
    meaning_refs = [str(r["ref"]) for r in refs if r.get("role") == "meaning_bearing" and r.get("ref")]
    supplemental_refs = [str(r["ref"]) for r in refs if r.get("role") == "supplemental_unreviewed" and r.get("ref")]
    valid_inspected = sorted({str(ref) for ref in claimed_inspected_refs if str(ref) in attached_set})
    uninspected_meaning = [ref for ref in meaning_refs if ref not in valid_inspected]
    if not refs:
        mode = "none"
    elif meaning_refs and not uninspected_meaning and not supplemental_refs:
        mode = "inspected"
    else:
        mode = "metadata_only"
    return mode, valid_inspected, uninspected_meaning, supplemental_refs


def evaluate_artifact_pk_gate(
    *,
    mission: dict[str, Any],
    task: dict[str, Any],
    artifact: dict[str, Any],
    reviews: list[dict[str, Any]],
    pack: DomainPack,
) -> tuple[bool, str, dict[str, Any], list[str]]:
    """Fail-closed evaluation of whether `artifact` passed independent review and evidence rules."""
    unverified: list[str] = []
    if artifact.get("superseded_by_artifact_id"):
        return False, "Artifact has been superseded by a newer revision.", {}, ["superseded_artifact"]

    art_reviews = [r for r in reviews if r["artifact_id"] == artifact["id"]]
    latest_review = art_reviews[-1] if art_reviews else None
    scope = dict((latest_review or {}).get("review_scope") or {})
    mode, valid_inspected, uninspected_meaning, supplemental_refs = _compute_media_scope(
        artifact,
        scope.get("media_inspected_refs") or [],
    )

    reviewed_scope = {
        "reviewed_artifact_id": latest_review["artifact_id"] if latest_review else None,
        "verdict": latest_review["verdict"] if latest_review else None,
        "media_inspection_mode": mode,
        "media_inspected_refs": valid_inspected,
        "uninspected_meaning_bearing_refs": uninspected_meaning,
        "supplemental_unreviewed_refs": supplemental_refs,
    }

    if latest_review is None:
        unverified.append("Artifact revision has not been independently reviewed.")
    if uninspected_meaning:
        unverified.append(
            f"{len(uninspected_meaning)} meaning-bearing attachment(s) were not visually/aurally inspected by the Reviewer model."
        )
    if supplemental_refs:
        unverified.append(
            f"{len(supplemental_refs)} supplemental attachment(s) remain unreviewed."
        )

    if not artifact.get("valid"):
        return False, "Artifact failed schema validation.", reviewed_scope, unverified
    if latest_review is None:
        return False, "Artifact has no independent review record.", reviewed_scope, unverified
    if latest_review["verdict"] != "APPROVE":
        return False, f"Independent review verdict is {latest_review['verdict']}.", reviewed_scope, unverified
    if any(issue.get("severity") == "blocker" for issue in latest_review.get("issues") or []):
        return False, "Independent review recorded blocker issue(s).", reviewed_scope, unverified
    if supplemental_refs:
        return False, "Supplemental unreviewed attachment(s) prevent automatic PK approval.", reviewed_scope, unverified

    require_media = bool(mission.get("require_media_inspection")) or pack.requires_media_inspection(artifact)
    if require_media and uninspected_meaning:
        return False, "Required media inspection was not performed by the Reviewer model.", reviewed_scope, unverified
    return True, "Independent review passed all fail-closed checks.", reviewed_scope, unverified


def evaluate_publish_with_tbc_core(
    *,
    actor: str,
    mission: dict[str, Any],
    task: dict[str, Any],
    artifact: dict[str, Any],
    pk_approved: bool,
    override: bool,
    override_note: str,
    publish_target: str,
) -> tuple[dict[str, Any], str]:
    """Bridge L2 Human acceptance to L1 `tbc.evaluate()` and deterministic `tbc.receipt.v1`."""
    now = int(time.time())
    resource = publish_target.strip() or f"task/{task['id']}"
    action = {
        "actor": actor.strip(),
        "transition": "publish",
        "resource": resource,
        "payload": {
            "mission_id": mission["id"],
            "task_id": task["id"],
            "artifact_id": artifact["id"],
            "artifact_sha256": artifact["sha256"],
            "acceptance_version": int(task.get("acceptance_version") or 0),
            "human_override": bool(override),
        },
    }
    digest = tbc.action_digest(action)
    policy_digest = "sha256:" + hashlib.sha256(
        f"tbc.kernel.publish_policy.v1:{mission['pack_id']}".encode("utf-8")
    ).hexdigest()

    if override and not override_note.strip():
        policy_decision = "DENY"
        required_evidence: list[str] = ["independent-review"]
    elif override:
        policy_decision = "ALLOW"
        required_evidence = []
    else:
        policy_decision = "ALLOW"
        required_evidence = ["independent-review"]

    context = {
        "schema": "tbc.context.v1",
        "evaluation_time": now,
        "authenticated_actor": actor.strip(),
        "action_digest": digest,
        "grant": {
            "id": f"human-approval:{task['id']}:{artifact['id']}",
            "issuer": actor.strip(),
            "action_digest": digest,
            "not_before": now - 1,
            "expires_at": now + 60,
        },
        "policy": {
            "id": "tbc-kernel-publish-gate",
            "version": "1",
            "digest": policy_digest,
            "action_digest": digest,
            "decision": policy_decision,
            "not_before": now - 1,
            "expires_at": now + 60,
            "required_evidence_ids": required_evidence,
        },
        "evidence": [
            {
                "id": "independent-review",
                "subject_digest": digest,
                "verifier": "tbc-kernel",
                "observed_at": now - 1,
                "expires_at": now + 60,
                "passed": bool(pk_approved),
            }
        ],
    }
    request = {"schema": "tbc.request.v1", "action": action}
    receipt = tbc.evaluate(request, context=context)
    receipt_json = tbc.dumps_receipt(receipt)
    return receipt, receipt_json


def summarize_runs_usage(runs: list[dict[str, Any]]) -> dict[str, int]:
    prompt = sum(int(r.get("prompt_tokens") or 0) for r in runs)
    completion = sum(int(r.get("completion_tokens") or 0) for r in runs)
    cache_read = sum(int(r.get("cache_read_tokens") or 0) for r in runs)
    cache_write = sum(int(r.get("cache_write_tokens") or 0) for r in runs)
    return {
        "runs": len(runs),
        "prompt_tokens": prompt,
        "completion_tokens": completion,
        "cache_read_tokens": cache_read,
        "cache_write_tokens": cache_write,
        "total_tokens": prompt + completion,
    }


def _resolve_expected_latest(req: AcceptanceUpdateRequest | DecisionRequest, explicit: Any) -> Any:
    if explicit is not UNSET:
        return explicit
    if "expected_latest_artifact_id" in req.model_fields_set:
        return req.expected_latest_artifact_id
    return UNSET


class Orchestrator:
    """Executes bounded build -> independent review -> rework loops and Human decisions."""

    def __init__(
        self,
        store: Store,
        exports_dir: Path,
        packs: PackRegistry,
        bus: EventBus,
        *,
        role_policy: RolePolicy | None = None,
        review_context_max_chars: int = REVIEW_CONTEXT_MAX_CHARS,
        require_distinct_models: bool = False,
    ) -> None:
        self.store = store
        self.exports_dir = exports_dir
        self.packs = packs
        self.bus = bus
        self.role_policy = role_policy
        self.review_context_max_chars = int(review_context_max_chars)
        self.require_distinct_models = bool(require_distinct_models)
        self._active: dict[str, asyncio.Task[None]] = {}

    def validate_roles(self, builder_cfg: RoleConfig, reviewer_cfg: RoleConfig, *, check_policy: bool = True) -> None:
        if builder_cfg.role_id.strip() == reviewer_cfg.role_id.strip():
            raise ValueError("Builder and Reviewer must have distinct role_id values for cognitive independence.")
        if self.require_distinct_models:
            same_endpoint = (
                builder_cfg.runner.strip().lower() == reviewer_cfg.runner.strip().lower()
                and builder_cfg.base_url.strip().rstrip("/").lower()
                == reviewer_cfg.base_url.strip().rstrip("/").lower()
                and builder_cfg.model.strip().lower() == reviewer_cfg.model.strip().lower()
            )
            if same_endpoint:
                raise ValueError(
                    "require_distinct_models=True requires Builder and Reviewer to use different models or endpoints."
                )
        if check_policy and self.role_policy is not None:
            # Check runtime role policy without re-triggering secret_ref HTTP upload restriction
            # on already-stored secret_refs; clear secret_ref only when validating persisted roles.
            self.role_policy(builder_cfg)
            self.role_policy(reviewer_cfg)

    def is_running(self, task_id: str) -> bool:
        bg = self._active.get(task_id)
        return bg is not None and not bg.done()

    def start_task(self, task_id: str) -> dict[str, Any]:
        task = self.store.get_task(task_id)
        if task is None:
            raise KeyError(f"Task not found: {task_id}")
        if task["status"] != "DRAFT" or self.is_running(task_id):
            raise DecisionConflictError(
                f"start_task only accepts DRAFT tasks; task '{task_id}' is currently '{task['status']}'."
            )
        self._launch_loop(task_id)
        return self.store.get_task(task_id)  # type: ignore[return-value]

    def _launch_loop(self, task_id: str) -> None:
        self.store.update_task(task_id, status="RUNNING", last_error="")
        bg = asyncio.create_task(self._run_loop(task_id), name=f"tbc-task-{task_id}")
        self._active[task_id] = bg

        def _cleanup(done_task: asyncio.Task[None]) -> None:
            if self._active.get(task_id) is done_task:
                self._active.pop(task_id, None)

        bg.add_done_callback(_cleanup)

    async def wait_task(
        self,
        task_id: str,
        *,
        timeout: float = 120.0,
        cancel_on_timeout: bool = False,
    ) -> dict[str, Any]:
        bg = self._active.get(task_id)
        if bg is not None and not bg.done():
            try:
                await asyncio.wait_for(asyncio.shield(bg), timeout=timeout)
            except asyncio.TimeoutError:
                if cancel_on_timeout:
                    bg.cancel()
                    try:
                        await bg
                    except asyncio.CancelledError:
                        pass
                raise
        detail = self.get_task_detail(task_id)
        if detail is None:
            raise KeyError(f"Task not found: {task_id}")
        return detail

    async def _run_loop(self, task_id: str) -> None:
        try:
            task = self.store.get_task(task_id)
            if task is None:
                return
            mission = self.store.get_mission(task["mission_id"], redact=False)
            if mission is None:
                return
            pack = self.packs.get(mission["pack_id"])
            builder_cfg = RoleConfig(**mission["builder_config"])
            reviewer_cfg = RoleConfig(**mission["reviewer_config"])
            # Enforce cognitive independence and runtime role_policy at execution time as well.
            self.validate_roles(
                builder_cfg.model_copy(update={"secret_ref": ""}),
                reviewer_cfg.model_copy(update={"secret_ref": ""}),
                check_policy=True,
            )
            builder_runner = get_runner(builder_cfg.runner)
            reviewer_runner = get_runner(reviewer_cfg.runner)

            while True:
                task = self.store.get_task(task_id)
                if task is None or task["status"] != "RUNNING":
                    return
                next_round = int(task["current_round"]) + 1
                if next_round > int(task["max_rounds"]):
                    self.store.update_task(
                        task_id,
                        status="NEEDS_HUMAN",
                        last_error=f"Reached max_rounds ({task['max_rounds']}) without independent approval.",
                    )
                    self.bus.publish("task_paused", {"task_id": task_id, "status": "NEEDS_HUMAN"})
                    return

                self.store.update_task(task_id, current_round=next_round)
                artifacts = self.store.list_artifacts(task_id)
                reviews = self.store.list_reviews(task_id)
                prior_artifact = artifacts[-1] if artifacts else None
                prior_review = reviews[-1] if reviews else None
                prior_errors = prior_artifact["validation_errors"] if prior_artifact and not prior_artifact["valid"] else None

                builder_prompt = pack.build_builder_prompt(
                    mission=mission,
                    task=task,
                    round_no=next_round,
                    prior_artifact=prior_artifact,
                    prior_review=prior_review,
                    prior_schema_errors=prior_errors,
                )
                ctx = {
                    "pack": pack,
                    "mission": mission,
                    "task": task,
                    "title": task["title"],
                    "goal": mission["goal"],
                    "acceptance": mission["acceptance"],
                    "instructions": task["instructions"],
                    "acceptance_amendments": task["acceptance_amendments"],
                }
                b_res = await builder_runner.execute(
                    builder_cfg,
                    builder_cfg.system_prompt,
                    builder_prompt,
                    role="builder",
                    round_no=next_round,
                    context=ctx,
                    secret_store=self.store.secret_store,
                )
                self.store.record_run(
                    task_id=task_id,
                    round_no=next_round,
                    role="builder",
                    role_id=builder_cfg.role_id,
                    model=b_res.model,
                    status="OK",
                    duration_ms=b_res.duration_ms,
                    token_usage=normalize_token_usage(b_res.token_usage),
                )
                validation = pack.validate(b_res.text)
                artifact = self.store.create_artifact(
                    task_id=task_id,
                    round_no=next_round,
                    content=validation.normalized_content,
                    valid=validation.valid,
                    validation_errors=validation.errors,
                    media_refs=validation.media_refs,
                )
                self.bus.publish(
                    "artifact_created",
                    {"task_id": task_id, "artifact_id": artifact["id"], "round_no": next_round},
                )

                if prior_artifact is not None and artifact["sha256"] == prior_artifact["sha256"]:
                    self.store.update_task(
                        task_id,
                        status="NEEDS_HUMAN",
                        last_error=(
                            f"Stagnation circuit-breaker triggered: round {next_round} produced an identical "
                            f"artifact digest ({artifact['sha256'][:12]})."
                        ),
                    )
                    self.bus.publish("task_paused", {"task_id": task_id, "status": "NEEDS_HUMAN"})
                    return

                if not validation.valid:
                    if next_round >= int(task["max_rounds"]):
                        self.store.update_task(
                            task_id,
                            status="NEEDS_HUMAN",
                            last_error="Schema validation failed at max_rounds.",
                        )
                        self.bus.publish("task_paused", {"task_id": task_id, "status": "NEEDS_HUMAN"})
                        return
                    continue

                attachments_verified = True
                for ref_item in artifact["media_refs"]:
                    if isinstance(ref_item, dict) and ref_item.get("ref"):
                        try:
                            self.store.attachment_store.verify_ref(ref_item["ref"])
                        except AttachmentIntegrityError:
                            attachments_verified = False
                            break
                if not attachments_verified:
                    self.store.update_task(
                        task_id,
                        status="NEEDS_HUMAN",
                        last_error="Attachment integrity verification failed before independent review.",
                    )
                    self.bus.publish("task_paused", {"task_id": task_id, "status": "NEEDS_HUMAN"})
                    return

                engine_facts = compute_review_facts(
                    artifact=artifact,
                    task=task,
                    attachments_verified=attachments_verified,
                )
                reviewer_prompt = pack.build_reviewer_prompt(
                    mission=mission,
                    task=task,
                    round_no=next_round,
                    artifact=artifact,
                    engine_facts=engine_facts,
                )
                if len(reviewer_prompt) > self.review_context_max_chars:
                    self.store.update_task(
                        task_id,
                        status="NEEDS_HUMAN",
                        last_error=(
                            f"Reviewer context ({len(reviewer_prompt)} chars) exceeded budget "
                            f"({self.review_context_max_chars}); refusing silent truncation."
                        ),
                    )
                    self.bus.publish("task_paused", {"task_id": task_id, "status": "NEEDS_HUMAN"})
                    return

                r_res = await reviewer_runner.execute(
                    reviewer_cfg,
                    reviewer_cfg.system_prompt,
                    reviewer_prompt,
                    role="reviewer",
                    round_no=next_round,
                    context={**ctx, "artifact": artifact, "engine_facts": engine_facts},
                    attachments=artifact["media_refs"],
                    secret_store=self.store.secret_store,
                )
                self.store.record_run(
                    task_id=task_id,
                    round_no=next_round,
                    role="reviewer",
                    role_id=reviewer_cfg.role_id,
                    model=r_res.model,
                    status="OK",
                    duration_ms=r_res.duration_ms,
                    token_usage=normalize_token_usage(r_res.token_usage),
                )
                parsed_review = ReviewOutput(**extract_json_object(r_res.text))
                mode, valid_inspected, _uninspected, _supp = _compute_media_scope(
                    artifact,
                    r_res.media_inspected_refs or [],
                )
                review_scope = {
                    "media_inspected_refs": valid_inspected,
                    "media_inspection_mode": mode,
                }
                self.store.create_review(
                    task_id=task_id,
                    artifact_id=artifact["id"],
                    round_no=next_round,
                    verdict=parsed_review.verdict,
                    score=parsed_review.score,
                    summary=parsed_review.summary,
                    issues=[i.model_dump() for i in parsed_review.issues],
                    engine_facts=engine_facts,
                    review_scope=review_scope,
                )
                self.bus.publish(
                    "review_created",
                    {"task_id": task_id, "artifact_id": artifact["id"], "verdict": parsed_review.verdict},
                )

                if parsed_review.verdict == "ESCALATE_HUMAN":
                    self.store.update_task(
                        task_id,
                        status="NEEDS_HUMAN",
                        last_error=f"Reviewer escalated to Human: {parsed_review.summary}",
                    )
                    self.bus.publish("task_paused", {"task_id": task_id, "status": "NEEDS_HUMAN"})
                    return

                pk_ok, pk_reason, _scope, _unverified = evaluate_artifact_pk_gate(
                    mission=mission,
                    task=task,
                    artifact=artifact,
                    reviews=self.store.list_reviews(task_id),
                    pack=pack,
                )
                if pk_ok:
                    self.store.update_task(task_id, status="AWAITING_ACCEPTANCE", last_error="")
                    self.bus.publish("task_paused", {"task_id": task_id, "status": "AWAITING_ACCEPTANCE"})
                    return

                if parsed_review.verdict == "APPROVE" and not pk_ok:
                    self.store.update_task(task_id, status="NEEDS_HUMAN", last_error=pk_reason)
                    self.bus.publish("task_paused", {"task_id": task_id, "status": "NEEDS_HUMAN"})
                    return

                if next_round >= int(task["max_rounds"]):
                    self.store.update_task(
                        task_id,
                        status="NEEDS_HUMAN",
                        last_error=f"Reached max_rounds ({task['max_rounds']}) with verdict {parsed_review.verdict}.",
                    )
                    self.bus.publish("task_paused", {"task_id": task_id, "status": "NEEDS_HUMAN"})
                    return
        except asyncio.CancelledError:
            try:
                self.store.update_task(task_id, status="FAILED", last_error="Task execution cancelled.")
            except sqlite3.ProgrammingError:
                pass
            raise
        except Exception as exc:
            safe_err = redact_secret_text(str(exc))
            try:
                self.store.update_task(task_id, status="FAILED", last_error=safe_err)
                self.bus.publish("task_failed", {"task_id": task_id, "error": safe_err})
            except sqlite3.ProgrammingError:
                pass

    def build_approval_summary(
        self,
        *,
        mission: dict[str, Any],
        task: dict[str, Any],
        artifacts: list[dict[str, Any]],
        reviews: list[dict[str, Any]],
        intents: list[dict[str, Any]],
    ) -> dict[str, Any]:
        pack = self.packs.get(mission["pack_id"])
        latest_art = next((a for a in artifacts if a["id"] == task["latest_artifact_id"]), None)
        pending_intent = next((i for i in reversed(intents) if i["status"] in ("PENDING", "UNCERTAIN")), None)
        if latest_art is None:
            return {
                "target_artifact_id": None,
                "target_artifact_sha256": None,
                "latest_artifact_id": None,
                "acceptance_version": task["acceptance_version"],
                "publish_target": mission["publish_target"],
                "pk_approved": False,
                "pk_reason": "No artifact generated yet.",
                "reviewed_scope": {"media_inspection_mode": "none", "media_inspected_refs": []},
                "unverified_items": ["No artifact generated yet."],
                "pending_publish_intent": pending_intent,
                "can_quick_approve": False,
            }
        pk_ok, pk_reason, reviewed_scope, unverified = evaluate_artifact_pk_gate(
            mission=mission,
            task=task,
            artifact=latest_art,
            reviews=reviews,
            pack=pack,
        )
        if pending_intent is not None:
            unverified.append(
                f"Pending publish intent ({pending_intent['publish_key']}, status={pending_intent['status']}) requires reconciliation."
            )
        can_quick = (
            task["status"] == "AWAITING_ACCEPTANCE"
            and pk_ok
            and not unverified
            and pending_intent is None
        )
        return {
            "target_artifact_id": latest_art["id"],
            "target_artifact_sha256": latest_art["sha256"],
            "latest_artifact_id": task["latest_artifact_id"],
            "acceptance_version": task["acceptance_version"],
            "publish_target": mission["publish_target"],
            "pk_approved": pk_ok,
            "pk_reason": pk_reason,
            "reviewed_scope": reviewed_scope,
            "unverified_items": unverified,
            "pending_publish_intent": pending_intent,
            "can_quick_approve": can_quick,
        }

    def get_task_detail(self, task_id: str) -> dict[str, Any] | None:
        task = self.store.get_task(task_id)
        if task is None:
            return None
        mission = self.store.get_mission(task["mission_id"], redact=True)
        if mission is None:
            return None
        artifacts = self.store.list_artifacts(task_id)
        reviews = self.store.list_reviews(task_id)
        runs = self.store.list_runs(task_id)
        decisions = self.store.list_decisions(task_id)
        intents = self.store.list_publish_intents(task_id)
        approval_summary = self.build_approval_summary(
            mission=mission,
            task=task,
            artifacts=artifacts,
            reviews=reviews,
            intents=intents,
        )
        return {
            "mission": mission,
            "task": task,
            "artifacts": artifacts,
            "reviews": reviews,
            "runs": runs,
            "usage": summarize_runs_usage(runs),
            "decisions": decisions,
            "publish_intents": intents,
            "approval_summary": approval_summary,
        }

    def _assert_no_unresolved_publish_intent(self, task_id: str) -> None:
        latest_intent = self.store.get_latest_publish_intent(task_id)
        if latest_intent is not None and latest_intent["status"] in ("PENDING", "UNCERTAIN"):
            raise DecisionConflictError(
                f"Task '{task_id}' has an unresolved publish intent "
                f"({latest_intent['publish_key']}, status={latest_intent['status']}); "
                "reconcile or abort it before mutating task state."
            )

    def _assert_concurrency_guards(
        self,
        task: dict[str, Any],
        *,
        expected_status: str | None = None,
        expected_latest_artifact_id: Any = UNSET,
        expected_acceptance_version: int | None = None,
        require_acceptance_version_when_amended: bool = False,
    ) -> None:
        if expected_status is not None and task["status"] != expected_status:
            raise DecisionConflictError(
                f"Expected task status '{expected_status}', but current status is '{task['status']}'."
            )
        if expected_latest_artifact_id is not UNSET and task["latest_artifact_id"] != expected_latest_artifact_id:
            raise DecisionConflictError(
                f"Expected latest_artifact_id={expected_latest_artifact_id!r}, "
                f"but current latest_artifact_id={task['latest_artifact_id']!r}."
            )
        current_ver = int(task.get("acceptance_version") or 0)
        if expected_acceptance_version is not None:
            if int(expected_acceptance_version) != current_ver:
                raise DecisionConflictError(
                    f"Acceptance version conflict: expected v{expected_acceptance_version}, current is v{current_ver}."
                )
        elif require_acceptance_version_when_amended and current_ver > 0:
            raise DecisionConflictError(
                f"Explicit expected_acceptance_version (current v{current_ver}) is required once acceptance has been amended."
            )

    def update_acceptance(
        self,
        task_id: str,
        req: AcceptanceUpdateRequest,
        *,
        expected_latest_artifact_id: Any = UNSET,
    ) -> dict[str, Any]:
        task = self.store.get_task(task_id)
        if task is None:
            raise KeyError(f"Task not found: {task_id}")
        if task["status"] in ("RUNNING", "PUBLISHING", "PUBLISHED", "CANCELLED"):
            raise DecisionConflictError(f"Cannot amend acceptance while task is '{task['status']}'.")
        self._assert_no_unresolved_publish_intent(task_id)
        resolved_latest = _resolve_expected_latest(req, expected_latest_artifact_id)
        self._assert_concurrency_guards(
            task,
            expected_status=req.expected_status,
            expected_latest_artifact_id=resolved_latest,
            expected_acceptance_version=req.expected_acceptance_version,
            require_acceptance_version_when_amended=True,
        )
        new_ver = int(task["acceptance_version"]) + 1
        amendments = list(task["acceptance_amendments"])
        amendments.append(
            {
                "version": new_ver,
                "text": req.amendment.strip(),
                "actor": req.actor,
                "created_at": utc_now(),
            }
        )
        new_status = "NEEDS_HUMAN" if task["status"] == "AWAITING_ACCEPTANCE" else task["status"]
        self.store.update_task(
            task_id,
            acceptance_version=new_ver,
            acceptance_amendments=amendments,
            status=new_status,
            last_error="Acceptance criteria amended; prior approval invalidated." if new_status == "NEEDS_HUMAN" else task["last_error"],
        )
        self.store.append_decision(
            task_id=task_id,
            decision_type="ACCEPTANCE_AMENDED",
            actor=req.actor,
            target_artifact_id=task["latest_artifact_id"],
            note=req.note or req.amendment.strip(),
            metadata={"acceptance_version": new_ver},
        )
        self.bus.publish("acceptance_updated", {"task_id": task_id, "acceptance_version": new_ver})
        return self.get_task_detail(task_id)  # type: ignore[return-value]

    def attach_artifact_media(
        self,
        artifact_id: str,
        attachment_meta: dict[str, Any],
        *,
        actor: str,
    ) -> dict[str, Any]:
        """Attach immutable evidence by minting a NEW artifact revision and invalidating old approval."""
        artifact = self.store.get_artifact(artifact_id)
        if artifact is None:
            raise KeyError(f"Artifact not found: {artifact_id}")
        if artifact.get("superseded_by_artifact_id"):
            raise DecisionConflictError("Cannot attach media to an already superseded artifact revision.")
        task = self.store.get_task(artifact["task_id"])
        if task is None:
            raise KeyError(f"Task not found: {artifact['task_id']}")
        if task["status"] in ("RUNNING", "PUBLISHING", "PUBLISHED", "CANCELLED"):
            raise DecisionConflictError(f"Cannot attach media while task is '{task['status']}'.")
        self._assert_no_unresolved_publish_intent(task["id"])

        ref = str(attachment_meta.get("ref") or "").strip()
        raw_bytes, verified_mime = self.store.attachment_store.get_bytes(ref)
        verified_sha = hashlib.sha256(raw_bytes).hexdigest()
        raw_name = str(attachment_meta.get("name") or ref)
        safe_name, _ext, _mime = self.store.attachment_store._validate_filename(raw_name)
        canonical_meta = {
            "ref": ref,
            "name": safe_name,
            "sha256": verified_sha,
            "mime": verified_mime,
            "bytes": len(raw_bytes),
            "role": normalize_attachment_role(attachment_meta.get("role")),
            "description": str(attachment_meta.get("description") or "").strip(),
            "content_kind": "evidence_not_instructions",
        }

        new_refs = list(artifact["media_refs"]) + [canonical_meta]
        new_artifact = self.store.create_artifact(
            task_id=task["id"],
            round_no=artifact["round_no"],
            content=artifact["content"],
            valid=artifact["valid"],
            validation_errors=artifact["validation_errors"],
            media_refs=new_refs,
            supersede_artifact_id=artifact["id"],
        )
        if task["status"] == "AWAITING_ACCEPTANCE":
            self.store.update_task(
                task["id"],
                status="NEEDS_HUMAN",
                last_error="Post-review attachment minted a new revision; prior approval invalidated.",
            )
        self.store.append_decision(
            task_id=task["id"],
            decision_type="ATTACHMENT_ADDED",
            actor=actor.strip(),
            target_artifact_id=new_artifact["id"],
            target_artifact_sha256=new_artifact["sha256"],
            note=f"Attached {canonical_meta['name']} ({canonical_meta['role']})",
            metadata={"prior_artifact_id": artifact["id"], "attachment_ref": ref},
        )
        self.bus.publish(
            "artifact_attached",
            {"task_id": task["id"], "artifact_id": new_artifact["id"], "prior_artifact_id": artifact["id"]},
        )
        return new_artifact

    def apply_decision(
        self,
        task_id: str,
        req: DecisionRequest,
        *,
        expected_latest_artifact_id: Any = UNSET,
    ) -> dict[str, Any]:
        task = self.store.get_task(task_id)
        if task is None:
            raise KeyError(f"Task not found: {task_id}")
        allowed_from = DECISION_ALLOWED_FROM[req.decision_type]
        if task["status"] not in allowed_from:
            raise DecisionConflictError(
                f"Decision '{req.decision_type}' is not allowed from status '{task['status']}'."
            )
        self._assert_no_unresolved_publish_intent(task_id)
        resolved_latest = _resolve_expected_latest(req, expected_latest_artifact_id)
        require_ver = req.decision_type in ("ACCEPT_AND_PUBLISH", "REJECT_REWORK", "EXTEND_ROUNDS", "RETRY_FAILED")
        self._assert_concurrency_guards(
            task,
            expected_status=req.expected_status,
            expected_latest_artifact_id=resolved_latest,
            expected_acceptance_version=req.expected_acceptance_version,
            require_acceptance_version_when_amended=require_ver,
        )

        mission = self.store.get_mission(task["mission_id"], redact=True)
        assert mission is not None

        if req.decision_type in ("CANCEL", "EXTEND_ROUNDS", "RETRY_FAILED"):
            if req.target_artifact_id is not None or req.target_artifact_sha256 is not None:
                self._resolve_bound_artifact(task, req, allow_superseded=False)

        if req.decision_type == "CANCEL":
            self.store.update_task(task_id, status="CANCELLED", last_error=req.note or "Cancelled by Human.")
            decision = self.store.append_decision(
                task_id=task_id,
                decision_type="CANCEL",
                actor=req.actor,
                target_artifact_id=task["latest_artifact_id"],
                note=req.note,
            )
            self.bus.publish("task_cancelled", {"task_id": task_id})
            return {"decision": decision, "detail": self.get_task_detail(task_id)}

        if req.decision_type == "EXTEND_ROUNDS":
            new_max = int(task["max_rounds"]) + int(req.extra_rounds)
            self.store.update_task(task_id, max_rounds=new_max)
            decision = self.store.append_decision(
                task_id=task_id,
                decision_type="EXTEND_ROUNDS",
                actor=req.actor,
                note=req.note,
                metadata={"extra_rounds": req.extra_rounds, "new_max_rounds": new_max},
            )
            self._launch_loop(task_id)
            return {"decision": decision, "detail": self.get_task_detail(task_id)}

        if req.decision_type == "RETRY_FAILED":
            decision = self.store.append_decision(
                task_id=task_id,
                decision_type="RETRY_FAILED",
                actor=req.actor,
                note=req.note,
            )
            self._launch_loop(task_id)
            return {"decision": decision, "detail": self.get_task_detail(task_id)}

        if req.decision_type == "REJECT_REWORK":
            target_art = self._resolve_bound_artifact(task, req, allow_superseded=False)
            new_ver = int(task["acceptance_version"])
            amendments = list(task["acceptance_amendments"])
            if req.acceptance_amendment.strip():
                new_ver += 1
                amendments.append(
                    {
                        "version": new_ver,
                        "text": req.acceptance_amendment.strip(),
                        "actor": req.actor,
                        "created_at": utc_now(),
                    }
                )
            new_max = max(int(task["max_rounds"]), int(task["current_round"]) + 2)
            prior_reviews = [r for r in self.store.list_reviews(task_id) if target_art and r["artifact_id"] == target_art["id"]]
            prior_verdict = prior_reviews[-1]["verdict"] if prior_reviews else None
            self.store.update_task(
                task_id,
                human_feedback=req.feedback.strip(),
                acceptance_version=new_ver,
                acceptance_amendments=amendments,
                max_rounds=new_max,
                last_error="",
            )
            decision = self.store.append_decision(
                task_id=task_id,
                decision_type="REJECT_REWORK",
                actor=req.actor,
                target_artifact_id=target_art["id"] if target_art else None,
                target_artifact_sha256=target_art["sha256"] if target_art else None,
                note=req.note or req.feedback.strip(),
                metadata={
                    "rework_reason": req.rework_reason,
                    "prior_review_verdict": prior_verdict,
                    "acceptance_version": new_ver,
                },
            )
            self._launch_loop(task_id)
            return {"decision": decision, "detail": self.get_task_detail(task_id)}

        return self._execute_publish(task=task, mission=mission, req=req)

    def _resolve_bound_artifact(
        self,
        task: dict[str, Any],
        req: DecisionRequest,
        *,
        allow_superseded: bool = False,
    ) -> dict[str, Any] | None:
        target_id = req.target_artifact_id or task["latest_artifact_id"]
        if target_id is None:
            if req.target_artifact_sha256 is not None:
                raise DecisionConflictError("No artifact exists to match target_artifact_sha256.")
            return None
        artifact = self.store.get_artifact(target_id)
        if artifact is None or artifact["task_id"] != task["id"]:
            raise DecisionConflictError(f"Target artifact '{target_id}' does not belong to task '{task['id']}'.")
        if req.target_artifact_sha256 is not None and artifact["sha256"] != req.target_artifact_sha256:
            raise DecisionConflictError(
                f"Artifact digest mismatch: expected {req.target_artifact_sha256}, actual {artifact['sha256']}."
            )
        if not allow_superseded and artifact.get("superseded_by_artifact_id"):
            raise DecisionConflictError(
                f"Artifact '{artifact['id']}' was superseded by '{artifact['superseded_by_artifact_id']}'; "
                "cannot act on a superseded revision even with override=True."
            )
        return artifact

    def _execute_publish(
        self,
        *,
        task: dict[str, Any],
        mission: dict[str, Any],
        req: DecisionRequest,
    ) -> dict[str, Any]:
        if not (req.target_artifact_id and req.target_artifact_id.strip()) or not (
            req.target_artifact_sha256 and req.target_artifact_sha256.strip()
        ):
            raise DecisionConflictError(
                "ACCEPT_AND_PUBLISH requires explicit target_artifact_id and target_artifact_sha256."
            )
        artifact = self._resolve_bound_artifact(task, req, allow_superseded=False)
        if artifact is None:
            raise DecisionConflictError("Cannot accept and publish a task with no artifact.")

        pack = self.packs.get(mission["pack_id"])
        reviews = self.store.list_reviews(task["id"])
        pk_ok, pk_reason, _scope, _unverified = evaluate_artifact_pk_gate(
            mission=mission,
            task=task,
            artifact=artifact,
            reviews=reviews,
            pack=pack,
        )
        if not pk_ok and not req.override:
            raise DecisionConflictError(f"Fail-closed PK gate blocked publish: {pk_reason}")
        if req.override and not req.note.strip():
            raise DecisionConflictError("Human override requires an explicit non-empty approval note.")

        tbc_receipt, tbc_receipt_json = evaluate_publish_with_tbc_core(
            actor=req.actor,
            mission=mission,
            task=task,
            artifact=artifact,
            pk_approved=pk_ok,
            override=req.override,
            override_note=req.note,
            publish_target=mission["publish_target"],
        )
        if tbc_receipt["decision"] != "ALLOW":
            raise DecisionConflictError(
                f"TBC Core evaluation denied publish: {tbc_receipt['reason_codes']}"
            )

        prior_status = task["status"]
        intent = self.store.create_or_reuse_publish_intent(
            task_id=task["id"],
            artifact_id=artifact["id"],
            artifact_sha256=artifact["sha256"],
            approved_by=req.actor,
            approval_note=req.note,
            human_override=req.override,
            pk_approved=pk_ok,
            publish_target=mission["publish_target"],
            tbc_receipt_json=tbc_receipt_json,
            mark_task_publishing=True,
        )
        return self._invoke_publish_hook(
            task=task,
            mission=mission,
            pack=pack,
            artifact=artifact,
            intent=intent,
            actor=req.actor,
            note=req.note,
            override=req.override,
            pk_ok=pk_ok,
            prior_status=prior_status,
            tbc_receipt=tbc_receipt,
            tbc_receipt_json=tbc_receipt_json,
        )

    def _invoke_publish_hook(
        self,
        *,
        task: dict[str, Any],
        mission: dict[str, Any],
        pack: DomainPack,
        artifact: dict[str, Any],
        intent: dict[str, Any],
        actor: str,
        note: str,
        override: bool,
        pk_ok: bool,
        prior_status: str,
        tbc_receipt: dict[str, Any],
        tbc_receipt_json: str,
    ) -> dict[str, Any]:
        publish_key = intent["publish_key"]
        decision_payload = {
            "id": publish_key,
            "actor": intent["approved_by"],
            "note": note,
            "created_at": utc_now(),
            "metadata": {
                "human_override": bool(override),
                "pk_approved": bool(pk_ok),
                "attempt_id": intent["attempt_id"],
            },
        }
        try:
            pub_res: PublishResult = pack.publish(
                exports_root=self.exports_dir,
                publish_target=mission["publish_target"],
                mission=mission,
                task=task,
                artifact=artifact,
                decision=decision_payload,
                tbc_receipt=tbc_receipt,
            )
            if not isinstance(pub_res, PublishResult) or not pub_res.location:
                raise RuntimeError("Host publish hook returned an invalid PublishResult.")
        except PublishDefinitiveError as exc:
            safe_err = redact_secret_text(str(exc))
            self.store.finalize_publish_failure(
                publish_key=publish_key,
                task_id=task["id"],
                intent_status="FAILED_DEFINITIVE",
                task_status=prior_status,
                intent_error=safe_err,
                task_error=safe_err,
            )
            raise
        except BaseException as exc:
            safe_err = redact_secret_text(str(exc))
            self.store.finalize_publish_failure(
                publish_key=publish_key,
                task_id=task["id"],
                intent_status="UNCERTAIN",
                task_status="NEEDS_HUMAN",
                intent_error=safe_err,
                task_error=f"Publish outcome uncertain ({publish_key}): {safe_err}",
            )
            self.bus.publish("publish_uncertain", {"task_id": task["id"], "publish_key": publish_key})
            raise

        decision = self.store.finalize_publish_committed(
            publish_key=publish_key,
            task_id=task["id"],
            published_location=pub_res.location,
            decision_type="ACCEPT_AND_PUBLISH",
            actor=actor,
            target_artifact_id=artifact["id"],
            target_artifact_sha256=artifact["sha256"],
            note=note,
            metadata={
                "publish_key": publish_key,
                "approved_by": intent["approved_by"],
                "retry_actors": intent["retry_actors"],
                "human_override": bool(override),
                "pk_approved": bool(pk_ok),
                "published_location": pub_res.location,
                "publish_metadata": pub_res.metadata,
            },
            tbc_receipt_json=tbc_receipt_json,
        )
        self.bus.publish(
            "task_published",
            {"task_id": task["id"], "publish_key": publish_key, "location": pub_res.location},
        )
        return {
            "decision": decision,
            "publish_key": publish_key,
            "published_path": pub_res.location,
            "tbc_receipt": tbc_receipt,
            "detail": self.get_task_detail(task["id"]),
        }

    def reconcile_publish_receipt(
        self,
        task_id: str,
        req: PublishReconcileRequest,
    ) -> dict[str, Any]:
        task = self.store.get_task(task_id)
        if task is None:
            raise KeyError(f"Task not found: {task_id}")
        intent = self.store.get_latest_publish_intent(task_id)
        if intent is None or intent["status"] != "UNCERTAIN":
            raise DecisionConflictError(f"Task '{task_id}' has no UNCERTAIN publish intent to reconcile.")
        mission = self.store.get_mission(task["mission_id"], redact=True)
        artifact = self.store.get_artifact(intent["artifact_id"])
        assert mission is not None and artifact is not None
        pack = self.packs.get(mission["pack_id"])

        confirmed = pack.check_publish_receipt(
            publish_key=intent["publish_key"],
            exports_root=self.exports_dir,
            publish_target=intent["publish_target"],
            mission=mission,
            task=task,
            artifact=artifact,
        )
        raw_receipt_json = intent.get("tbc_receipt_json")
        if confirmed is not None:
            decision = self.store.finalize_publish_committed(
                publish_key=intent["publish_key"],
                task_id=task_id,
                published_location=confirmed.location,
                decision_type="PUBLISH_RECONCILED",
                actor=req.actor,
                target_artifact_id=artifact["id"],
                target_artifact_sha256=artifact["sha256"],
                note=req.note or "Reconciled committed host publish receipt.",
                metadata={
                    "publish_key": intent["publish_key"],
                    "approved_by": intent["approved_by"],
                    "reconciled_by": req.actor,
                    "human_override": bool(intent.get("human_override")),
                    "pk_approved": bool(intent.get("pk_approved")),
                    "published_location": confirmed.location,
                },
                tbc_receipt_json=raw_receipt_json,
                reconciled_by=req.actor,
            )
            self.bus.publish("publish_reconciled", {"task_id": task_id, "publish_key": intent["publish_key"]})
            return {
                "confirmed": True,
                "publish_key": intent["publish_key"],
                "published_path": confirmed.location,
                "decision": decision,
                "detail": self.get_task_detail(task_id),
            }

        if not req.retry_if_unconfirmed:
            return {
                "confirmed": False,
                "publish_key": intent["publish_key"],
                "published_path": None,
                "detail": self.get_task_detail(task_id),
            }

        # Reuse the exact same publish_key while faithfully preserving original override, pk_approved,
        # approval_note, approved_by, and raw L1 tbc_receipt_json.
        tbc_receipt = intent.get("tbc_receipt") or {}
        tbc_receipt_json = raw_receipt_json or ""
        reused = self.store.create_or_reuse_publish_intent(
            task_id=task_id,
            artifact_id=artifact["id"],
            artifact_sha256=artifact["sha256"],
            approved_by=intent["approved_by"],
            approval_note=intent.get("approval_note") or "",
            human_override=bool(intent.get("human_override")),
            pk_approved=bool(intent.get("pk_approved")),
            publish_target=intent["publish_target"],
            tbc_receipt_json=tbc_receipt_json,
            reuse_publish_key=intent["publish_key"],
            retry_actor=req.actor,
            mark_task_publishing=True,
        )
        effective_note = intent.get("approval_note") or req.note or f"Same-key publish retry by {req.actor}"
        if intent.get("approval_note") and req.note:
            effective_note = f"{intent['approval_note']} [retry by {req.actor}: {req.note}]"
        res = self._invoke_publish_hook(
            task=task,
            mission=mission,
            pack=pack,
            artifact=artifact,
            intent=reused,
            actor=req.actor,
            note=effective_note,
            override=bool(intent.get("human_override")),
            pk_ok=bool(intent.get("pk_approved")),
            prior_status="NEEDS_HUMAN",
            tbc_receipt=tbc_receipt,
            tbc_receipt_json=tbc_receipt_json,
        )
        return {"confirmed": True, "retried": True, **res}

    def abort_uncertain_publish(
        self,
        task_id: str,
        req: PublishAbortRequest,
    ) -> dict[str, Any]:
        task = self.store.get_task(task_id)
        if task is None:
            raise KeyError(f"Task not found: {task_id}")
        intent = self.store.get_latest_publish_intent(task_id)
        if intent is None or intent["status"] != "UNCERTAIN":
            raise DecisionConflictError(f"Task '{task_id}' has no UNCERTAIN publish intent to abort.")
        self.store.update_publish_intent(
            intent["publish_key"],
            status="ABORTED",
            reconciled_by=req.actor,
            last_error=req.note,
        )
        self.store.update_task(task_id, status="NEEDS_HUMAN", last_error=f"Publish intent aborted: {req.note}")
        decision = self.store.append_decision(
            task_id=task_id,
            decision_type="PUBLISH_ABORTED",
            actor=req.actor,
            target_artifact_id=intent["artifact_id"],
            target_artifact_sha256=intent["artifact_sha256"],
            note=req.note,
            metadata={"publish_key": intent["publish_key"], "approved_by": intent["approved_by"]},
        )
        return {"decision": decision, "publish_key": intent["publish_key"], "detail": self.get_task_detail(task_id)}

    def calibration_summary(self) -> dict[str, Any]:
        """Truthful outcome calibration separating confirmed defects from requirement changes."""
        decisions = self.store.list_decisions()
        rework_by_reason = {"defect": 0, "requirement_change": 0, "preference": 0, "unknown": 0}
        post_approve_total = 0
        post_approve_rework = 0
        post_approve_defect = 0
        unpaired_human = 0

        for dec in decisions:
            dtype = dec["decision_type"]
            meta = dec.get("metadata") or {}
            if dtype in ("ACCEPT_AND_PUBLISH", "PUBLISH_RECONCILED"):
                if meta.get("pk_approved"):
                    post_approve_total += 1
                else:
                    unpaired_human += 1
            elif dtype == "REJECT_REWORK":
                reason = str(meta.get("rework_reason") or "unknown")
                if reason not in rework_by_reason:
                    reason = "unknown"
                rework_by_reason[reason] += 1
                if meta.get("prior_review_verdict") == "APPROVE":
                    post_approve_total += 1
                    post_approve_rework += 1
                    if reason == "defect":
                        post_approve_defect += 1
                else:
                    unpaired_human += 1

        rework_rate = round(post_approve_rework / post_approve_total, 4) if post_approve_total else 0.0
        defect_rate = round(post_approve_defect / post_approve_total, 4) if post_approve_total else 0.0
        return {
            "denominators": {
                "post_approve_human_decisions": post_approve_total,
                "unpaired_human_decisions": unpaired_human,
            },
            "human_outcomes": {
                "post_approve_rework_count": post_approve_rework,
                "post_approve_defect_count": post_approve_defect,
                "rework_by_reason": rework_by_reason,
            },
            "rates": {
                "post_approve_rework_rate": rework_rate,
                "confirmed_defect_post_approve_rate": defect_rate,
            },
        }

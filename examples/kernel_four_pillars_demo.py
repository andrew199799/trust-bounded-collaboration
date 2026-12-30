"""Zero-key, offline demonstration of TBC Kernel (L2, experimental) + TBC Core (L1) receipt bridge.

Demonstrates all four pillars in one domain-agnostic scenario with zero external API keys:
1. Goals stay Human-owned: mid-flight acceptance amendment ("preview_only") is independently read by
   the Reviewer, catching a Builder round that omitted the new rule.
2. Judgment stays bound: stale tab replaying an old rework/approval request fails closed (Conflict).
3. Evidence stays immutable & honest: attaching a PNG after review mints a new frozen revision,
   invalidates old approval, and surfaces uninspected media (`metadata_only`) before sign-off.
4. Consequences stay fail-closed & idempotent: Human approval bridges through L1 `tbc.evaluate()`
   for a deterministic `tbc.receipt.v1`, and a lost publish receipt pauses in `UNCERTAIN` and
   reconciles after restart with ZERO duplicate external writes.

Run after `pip install -e ".[kernel]"`:
    python examples/kernel_four_pillars_demo.py
"""
from __future__ import annotations

import asyncio
import base64
import json
from pathlib import Path
import tempfile
from typing import Any

from tbc_kernel import (
    DecisionConflictError,
    GeneralPack,
    MissionCreate,
    PublishResult,
    RoleConfig,
    RunnerResult,
    TBCKernel,
    register_runner,
)

TINY_PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
)


class DemoCatalogHostPack(GeneralPack):
    """Synthetic host adapter supporting preview-only mode, idempotent writes, and receipt checks."""

    pack_id = "catalog_proposal_demo"
    label = "Offline Catalog Proposal Demo"
    default_publish_target = "catalog://proposals/index-v2"

    def __init__(self, *, simulate_lost_receipt_once: bool = False) -> None:
        self.simulate_lost_receipt_once = simulate_lost_receipt_once
        self.host_records: dict[str, dict[str, Any]] = {}
        self.publish_calls = 0
        self._lost_triggered = False

    def publish(
        self,
        *,
        exports_root: Path,
        publish_target: str,
        mission: dict[str, Any],
        task: dict[str, Any],
        artifact: dict[str, Any],
        decision: dict[str, Any],
        tbc_receipt: dict[str, Any],
    ) -> PublishResult:
        del exports_root, mission, task
        self.publish_calls += 1
        payload = json.loads(artifact["content"])
        if payload.get("delivery_mode") == "preview_only":
            return PublishResult(
                location="preview://zero-external-writes",
                metadata={"external_writes": 0, "tbc_action_digest": tbc_receipt["action_digest"]},
            )
        publish_key = str(decision["id"])
        self.host_records.setdefault(
            publish_key,
            {
                "publish_key": publish_key,
                "artifact_id": artifact["id"],
                "artifact_sha256": artifact["sha256"],
                "approved_by": decision["actor"],
                "tbc_action_digest": tbc_receipt["action_digest"],
            },
        )
        if self.simulate_lost_receipt_once and not self._lost_triggered:
            self._lost_triggered = True
            raise TimeoutError("simulated timeout after host write committed")
        return PublishResult(
            location=f"{publish_target}#{publish_key}",
            metadata={"external_writes": len(self.host_records)},
        )

    def check_publish_receipt(
        self,
        *,
        publish_key: str,
        exports_root: Path,
        publish_target: str,
        mission: dict[str, Any],
        task: dict[str, Any],
        artifact: dict[str, Any],
    ) -> PublishResult | None:
        del exports_root, mission, task, artifact
        if publish_key in self.host_records:
            return PublishResult(
                location=f"{publish_target}#{publish_key}",
                metadata={"external_writes": len(self.host_records), "reconciled": True},
            )
        return None


class DeterministicDemoRunner:
    """Offline dual-role runner illustrating Builder omitting an amended rule and Reviewer catching it."""

    def __init__(self) -> None:
        self.reviewer_saw_amendment: list[bool] = []

    async def execute(
        self,
        role_config: RoleConfig,
        system_prompt: str,
        user_prompt: str,
        *,
        role: str,
        round_no: int,
        context: dict[str, Any] | None = None,
        attachments: list[dict[str, Any]] | None = None,
        secret_store: Any = None,
    ) -> RunnerResult:
        del system_prompt, attachments, secret_store
        amendments = (context or {}).get("acceptance_amendments") or []
        require_preview = any("preview_only" in str(a.get("text") or "") for a in amendments)

        if role == "builder":
            if require_preview and round_no == 2:
                # Deliberately omit the amended preview_only rule to prove Reviewer catches it.
                payload = {
                    "title": "Index Rollout Proposal (r2 — omitted preview_only)",
                    "summary": "Still requests direct catalog write.",
                    "delivery_mode": "write_catalog",
                    "body": "Direct write into catalog storage.",
                }
            elif require_preview:
                payload = {
                    "title": f"Index Rollout Proposal (r{round_no} — preview_only)",
                    "summary": "Updated to preview_only with zero external writes.",
                    "delivery_mode": "preview_only",
                    "body": "Render dry-run preview only. External writes = 0.",
                }
            else:
                payload = {
                    "title": f"Index Rollout Proposal (r{round_no})",
                    "summary": "Initial proposal targeting catalog write.",
                    "delivery_mode": "write_catalog",
                    "body": "Write rollout specification into catalog.",
                }
            return RunnerResult(
                text=json.dumps(payload),
                model=role_config.model,
                duration_ms=8,
                token_usage={"prompt_tokens": 80, "completion_tokens": 40, "total_tokens": 120},
            )

        saw = "preview_only" in user_prompt
        self.reviewer_saw_amendment.append(saw)
        if saw and '"delivery_mode": "write_catalog"' in user_prompt:
            verdict = {
                "verdict": "REQUEST_CHANGES",
                "score": 40,
                "summary": "Builder omitted the amended preview_only acceptance criterion.",
                "issues": [
                    {
                        "item": "delivery_mode",
                        "severity": "blocker",
                        "problem": "Artifact still specifies write_catalog instead of preview_only.",
                        "suggestion": "Switch delivery_mode to preview_only and eliminate external writes.",
                    }
                ],
            }
        else:
            verdict = {
                "verdict": "APPROVE",
                "score": 95,
                "summary": f"Round {round_no} passed independent review; awaiting Human sign-off.",
                "issues": [],
            }
        return RunnerResult(
            text=json.dumps(verdict),
            model=role_config.model,
            duration_ms=8,
            token_usage={"prompt_tokens": 95, "completion_tokens": 30, "total_tokens": 125},
        )


def _binding(detail: dict[str, Any]) -> dict[str, Any]:
    art = next(a for a in detail["artifacts"] if a["id"] == detail["task"]["latest_artifact_id"])
    return {
        "target_artifact_id": art["id"],
        "target_artifact_sha256": art["sha256"],
        "expected_latest_artifact_id": art["id"],
        "expected_acceptance_version": int(detail["task"]["acceptance_version"]),
    }


async def run_demo() -> dict[str, Any]:
    runner = DeterministicDemoRunner()
    register_runner("tbc_demo_runner", runner)

    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)

        # Scenario A: Mid-flight goal shift + stale tab rejection + post-review attachment + L1 receipt.
        pack_a = DemoCatalogHostPack(simulate_lost_receipt_once=False)
        with TBCKernel(
            db_path=root / "scenario_a.sqlite3",
            exports_dir=root / "exports_a",
            packs=[pack_a],
        ) as kernel:
            created = kernel.create_mission(
                MissionCreate(
                    title="Catalog Index Rollout",
                    goal="Draft an index rollout proposal with explicit write boundaries.",
                    acceptance="Clearly specify delivery_mode and rollback steps.",
                    pack_id=pack_a.pack_id,
                    max_rounds=4,
                    builder_config=RoleConfig(
                        role_id="demo-builder", runner="tbc_demo_runner", model="stub-builder"
                    ),
                    reviewer_config=RoleConfig(
                        role_id="demo-reviewer", runner="tbc_demo_runner", model="stub-reviewer"
                    ),
                )
            )
            tid = created["task"]["id"]
            d1 = await kernel.run_until_pause(tid, timeout=10.0)
            assert d1["task"]["status"] == "AWAITING_ACCEPTANCE"
            assert not pack_a.host_records
            b1 = _binding(d1)

            # Amend acceptance -> preview_only; Round 2 Builder misses it, Reviewer catches it -> Round 3 fixes.
            kernel.reject_for_rework(
                tid,
                actor="Product Owner",
                feedback="Revise delivery mode per amended acceptance.",
                acceptance_amendment="Require delivery_mode=preview_only with zero external writes.",
                rework_reason="requirement_change",
                expected_status="AWAITING_ACCEPTANCE",
                **b1,
            )
            d3 = await kernel.orchestrator.wait_task(tid, timeout=10.0)
            assert d3["task"]["status"] == "AWAITING_ACCEPTANCE"
            assert d3["task"]["current_round"] == 3
            assert d3["reviews"][1]["verdict"] == "REQUEST_CHANGES"
            assert d3["reviews"][2]["verdict"] == "APPROVE"
            assert runner.reviewer_saw_amendment[-1] is True

            # Stale tab replaying round-1 binding fails closed.
            try:
                kernel.reject_for_rework(tid, actor="Stale Tab", feedback="old", **b1)
                raise AssertionError("Stale rework must raise DecisionConflictError")
            except DecisionConflictError:
                pass

            # Post-review attachment mints new immutable revision & invalidates old approval.
            b3 = _binding(d3)
            png = kernel.put_attachment_bytes(TINY_PNG, filename="topology.png", role="meaning_bearing")
            new_art = kernel.attach_artifact_media(b3["target_artifact_id"], png, actor="Product Owner")
            assert new_art["id"] != b3["target_artifact_id"]
            assert new_art["sha256"] != b3["target_artifact_sha256"]
            try:
                kernel.accept_and_publish(tid, actor="Stale Approver", **b3)
                raise AssertionError("Superseded revision approval must fail closed")
            except DecisionConflictError:
                pass

            d_att = kernel.get_task(tid)
            assert d_att is not None
            assert d_att["approval_summary"]["reviewed_scope"]["media_inspection_mode"] == "metadata_only"
            assert d_att["approval_summary"]["can_quick_approve"] is False

            # Explicit Human verification + preview-only publish produces a bound L1 tbc.receipt.v1.
            pub_a = kernel.accept_and_publish(
                tid,
                actor="Product Owner",
                note="Verified topology.png manually; approved preview_only output.",
                override=True,
                **_binding(d_att),
            )
            assert pub_a["detail"]["task"]["status"] == "PUBLISHED"
            assert pub_a["tbc_receipt"]["schema"] == "tbc.receipt.v1"
            assert pub_a["tbc_receipt"]["decision"] == "ALLOW"
            assert pub_a["tbc_receipt"]["executed"] is False
            assert len(pack_a.host_records) == 0
            chain_a = kernel.verify_decision_chain()
            assert chain_a["valid"] is True
            cal_a = kernel.calibration_summary()
            assert cal_a["human_outcomes"]["rework_by_reason"]["requirement_change"] == 1
            assert cal_a["rates"]["confirmed_defect_post_approve_rate"] == 0.0

        # Scenario B: Approved write -> lost receipt timeout -> restart -> reconcile (ZERO duplicate writes).
        pack_b = DemoCatalogHostPack(simulate_lost_receipt_once=True)
        db_b = root / "scenario_b.sqlite3"
        with TBCKernel(db_path=db_b, exports_dir=root / "exports_b", packs=[pack_b]) as k1:
            created_b = k1.create_mission(
                MissionCreate(
                    title="Catalog Write Recovery",
                    goal="Write verified proposal to catalog with idempotent receipt check.",
                    acceptance="Idempotent publish_key and receipt reconciliation.",
                    pack_id=pack_b.pack_id,
                    max_rounds=2,
                    builder_config=RoleConfig(role_id="b2", runner="tbc_demo_runner", model="stub-builder"),
                    reviewer_config=RoleConfig(role_id="r2", runner="tbc_demo_runner", model="stub-reviewer"),
                )
            )
            tid_b = created_b["task"]["id"]
            db_ready = await k1.run_until_pause(tid_b, timeout=10.0)
            try:
                k1.accept_and_publish(tid_b, actor="Release Owner", **_binding(db_ready))
                raise AssertionError("Expected TimeoutError")
            except TimeoutError:
                pass
            after_err = k1.get_task(tid_b)
            assert after_err is not None
            assert after_err["task"]["status"] == "NEEDS_HUMAN"
            assert after_err["approval_summary"]["pending_publish_intent"]["status"] == "UNCERTAIN"
            assert len(pack_b.host_records) == 1

        with TBCKernel(db_path=db_b, exports_dir=root / "exports_b", packs=[pack_b]) as k2:
            rec = k2.reconcile_publish_receipt(tid_b, actor="Release Owner", note="Confirmed host receipt")
            assert rec["confirmed"] is True
            assert rec["detail"]["task"]["status"] == "PUBLISHED"
            assert pack_b.publish_calls == 1
            assert len(pack_b.host_records) == 1
            assert k2.verify_decision_chain()["valid"] is True

        summary = {
            "simulation": True,
            "scenario_a": {
                "status": pub_a["detail"]["task"]["status"],
                "external_writes": len(pack_a.host_records),
                "tbc_receipt_schema": pub_a["tbc_receipt"]["schema"],
                "decision_chain_valid": chain_a["valid"],
            },
            "scenario_b": {
                "status": rec["detail"]["task"]["status"],
                "publish_calls": pack_b.publish_calls,
                "host_records": len(pack_b.host_records),
                "reconciled": rec["confirmed"],
            },
        }
        print(json.dumps(summary, sort_keys=True, separators=(",", ":")))
        return summary


def main() -> None:
    asyncio.run(run_demo())


if __name__ == "__main__":
    main()

"""SQLite WAL storage, migrations, tamper-evident decision hash chain, and crash recovery."""
from __future__ import annotations

from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import sqlite3
import threading
from typing import Any
import uuid

from .attachments import AttachmentStore, EphemeralAttachmentStore, compute_artifact_bundle_sha256
from .secrets import EphemeralSecretStore, SecretStore, redact_role_config, sanitize_role_config_for_storage

SCHEMA_VERSION = 1
DECISION_CHAIN_GENESIS = "0" * 64


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def new_id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:16]}"


def compute_decision_hash(
    *,
    prev_hash: str,
    decision_id: str,
    task_id: str,
    decision_type: str,
    actor: str,
    target_artifact_id: str | None,
    target_artifact_sha256: str | None,
    note: str,
    metadata: dict[str, Any],
    tbc_receipt_json: str | None,
    created_at: str,
) -> str:
    payload = {
        "schema": "tbc.decision_chain.v1",
        "prev_hash": prev_hash,
        "id": decision_id,
        "task_id": task_id,
        "decision_type": decision_type,
        "actor": actor,
        "target_artifact_id": target_artifact_id,
        "target_artifact_sha256": target_artifact_sha256,
        "note": note,
        "metadata": metadata,
        "tbc_receipt_json": tbc_receipt_json,
        "created_at": created_at,
    }
    encoded = json.dumps(payload, sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


class Store:
    """Thread-safe SQLite WAL persistence layer for TBC Kernel."""

    def __init__(
        self,
        db_path: str | Path,
        *,
        secret_store: SecretStore | None = None,
        attachment_store: AttachmentStore | None = None,
    ) -> None:
        raw = str(db_path)
        self._memory = raw == ":memory:"
        self.db_path = raw if self._memory else str(Path(raw).resolve())
        if not self._memory:
            Path(self.db_path).parent.mkdir(parents=True, exist_ok=True)
        base_dir = None if self._memory else Path(self.db_path).parent
        self.secret_store: SecretStore = secret_store or (
            EphemeralSecretStore() if self._memory else SecretStore(base_dir / "secrets")  # type: ignore[operator]
        )
        self.attachment_store: AttachmentStore = attachment_store or (
            EphemeralAttachmentStore() if self._memory else AttachmentStore(base_dir / "attachments")  # type: ignore[operator]
        )
        self._lock = threading.RLock()
        self._conn = sqlite3.connect(self.db_path, check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._init_schema()

    def close(self) -> None:
        with self._lock:
            self._conn.close()

    def _init_schema(self) -> None:
        with self._lock:
            self._conn.execute("PRAGMA foreign_keys = ON")
            if not self._memory:
                self._conn.execute("PRAGMA journal_mode = WAL")
            self._conn.execute("PRAGMA busy_timeout = 5000")
            self._conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS schema_migrations (
                    version INTEGER PRIMARY KEY,
                    applied_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS missions (
                    id TEXT PRIMARY KEY,
                    title TEXT NOT NULL,
                    goal TEXT NOT NULL,
                    acceptance TEXT NOT NULL,
                    pack_id TEXT NOT NULL,
                    max_rounds INTEGER NOT NULL,
                    builder_config_json TEXT NOT NULL,
                    reviewer_config_json TEXT NOT NULL,
                    publish_target TEXT NOT NULL,
                    require_media_inspection INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS tasks (
                    id TEXT PRIMARY KEY,
                    mission_id TEXT NOT NULL REFERENCES missions(id),
                    title TEXT NOT NULL,
                    instructions TEXT NOT NULL,
                    status TEXT NOT NULL,
                    current_round INTEGER NOT NULL DEFAULT 0,
                    max_rounds INTEGER NOT NULL,
                    latest_artifact_id TEXT,
                    human_feedback TEXT NOT NULL DEFAULT '',
                    acceptance_version INTEGER NOT NULL DEFAULT 0,
                    acceptance_amendments_json TEXT NOT NULL DEFAULT '[]',
                    last_error TEXT NOT NULL DEFAULT '',
                    published_location TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS artifacts (
                    id TEXT PRIMARY KEY,
                    task_id TEXT NOT NULL REFERENCES tasks(id),
                    round_no INTEGER NOT NULL,
                    content TEXT NOT NULL,
                    content_sha256 TEXT NOT NULL,
                    sha256 TEXT NOT NULL,
                    valid INTEGER NOT NULL,
                    validation_errors_json TEXT NOT NULL DEFAULT '[]',
                    media_refs_json TEXT NOT NULL DEFAULT '[]',
                    superseded_by_artifact_id TEXT,
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS reviews (
                    id TEXT PRIMARY KEY,
                    task_id TEXT NOT NULL REFERENCES tasks(id),
                    artifact_id TEXT NOT NULL REFERENCES artifacts(id),
                    round_no INTEGER NOT NULL,
                    verdict TEXT NOT NULL,
                    score INTEGER NOT NULL,
                    summary TEXT NOT NULL,
                    issues_json TEXT NOT NULL DEFAULT '[]',
                    engine_facts_json TEXT NOT NULL DEFAULT '[]',
                    review_scope_json TEXT NOT NULL DEFAULT '{}',
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS runs (
                    id TEXT PRIMARY KEY,
                    task_id TEXT NOT NULL REFERENCES tasks(id),
                    round_no INTEGER NOT NULL,
                    role TEXT NOT NULL,
                    role_id TEXT NOT NULL,
                    model TEXT NOT NULL,
                    status TEXT NOT NULL,
                    duration_ms INTEGER NOT NULL DEFAULT 0,
                    prompt_tokens INTEGER NOT NULL DEFAULT 0,
                    completion_tokens INTEGER NOT NULL DEFAULT 0,
                    cache_read_tokens INTEGER NOT NULL DEFAULT 0,
                    cache_write_tokens INTEGER NOT NULL DEFAULT 0,
                    error TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS decisions (
                    seq INTEGER PRIMARY KEY AUTOINCREMENT,
                    id TEXT NOT NULL UNIQUE,
                    task_id TEXT NOT NULL REFERENCES tasks(id),
                    decision_type TEXT NOT NULL,
                    actor TEXT NOT NULL,
                    target_artifact_id TEXT,
                    target_artifact_sha256 TEXT,
                    note TEXT NOT NULL DEFAULT '',
                    metadata_json TEXT NOT NULL DEFAULT '{}',
                    tbc_receipt_json TEXT,
                    prev_hash TEXT NOT NULL,
                    entry_hash TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS publish_intents (
                    publish_key TEXT PRIMARY KEY,
                    task_id TEXT NOT NULL REFERENCES tasks(id),
                    artifact_id TEXT NOT NULL REFERENCES artifacts(id),
                    artifact_sha256 TEXT NOT NULL,
                    attempt_id TEXT NOT NULL,
                    attempt_count INTEGER NOT NULL DEFAULT 1,
                    status TEXT NOT NULL,
                    approved_by TEXT NOT NULL,
                    approval_note TEXT NOT NULL DEFAULT '',
                    human_override INTEGER NOT NULL DEFAULT 0,
                    pk_approved INTEGER NOT NULL DEFAULT 0,
                    retry_actors_json TEXT NOT NULL DEFAULT '[]',
                    reconciled_by TEXT,
                    publish_target TEXT NOT NULL,
                    published_location TEXT NOT NULL DEFAULT '',
                    last_error TEXT NOT NULL DEFAULT '',
                    tbc_receipt_json TEXT,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                """
            )
            cur = self._conn.execute("SELECT version FROM schema_migrations WHERE version = ?", (SCHEMA_VERSION,))
            if cur.fetchone() is None:
                self._conn.execute(
                    "INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)",
                    (SCHEMA_VERSION, utc_now()),
                )
            self._conn.commit()

    def create_mission(
        self,
        *,
        title: str,
        goal: str,
        acceptance: str,
        pack_id: str,
        max_rounds: int,
        builder_config: dict[str, Any],
        reviewer_config: dict[str, Any],
        publish_target: str,
        require_media_inspection: bool = False,
    ) -> dict[str, Any]:
        mid = new_id("mis")
        now = utc_now()
        safe_builder = sanitize_role_config_for_storage(builder_config, self.secret_store)
        safe_reviewer = sanitize_role_config_for_storage(reviewer_config, self.secret_store)
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO missions (
                    id, title, goal, acceptance, pack_id, max_rounds,
                    builder_config_json, reviewer_config_json, publish_target,
                    require_media_inspection, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    mid, title, goal, acceptance, pack_id, int(max_rounds),
                    json.dumps(safe_builder, ensure_ascii=False),
                    json.dumps(safe_reviewer, ensure_ascii=False),
                    publish_target, 1 if require_media_inspection else 0, now,
                ),
            )
            self._conn.commit()
        return self.get_mission(mid, redact=True)  # type: ignore[return-value]

    def get_mission(self, mission_id: str, *, redact: bool = True) -> dict[str, Any] | None:
        with self._lock:
            row = self._conn.execute("SELECT * FROM missions WHERE id = ?", (mission_id,)).fetchone()
        if row is None:
            return None
        builder = json.loads(row["builder_config_json"])
        reviewer = json.loads(row["reviewer_config_json"])
        if redact:
            builder = redact_role_config(builder)
            reviewer = redact_role_config(reviewer)
        return {
            "id": row["id"],
            "title": row["title"],
            "goal": row["goal"],
            "acceptance": row["acceptance"],
            "pack_id": row["pack_id"],
            "max_rounds": row["max_rounds"],
            "builder_config": builder,
            "reviewer_config": reviewer,
            "publish_target": row["publish_target"],
            "require_media_inspection": bool(row["require_media_inspection"]),
            "created_at": row["created_at"],
        }

    def list_missions(self) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute("SELECT id FROM missions ORDER BY created_at DESC").fetchall()
        return [m for row in rows if (m := self.get_mission(row["id"], redact=True)) is not None]

    def create_task(
        self,
        *,
        mission_id: str,
        title: str,
        instructions: str,
        max_rounds: int,
    ) -> dict[str, Any]:
        tid = new_id("tsk")
        now = utc_now()
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO tasks (
                    id, mission_id, title, instructions, status,
                    current_round, max_rounds, created_at, updated_at
                ) VALUES (?, ?, ?, ?, 'DRAFT', 0, ?, ?, ?)
                """,
                (tid, mission_id, title, instructions, int(max_rounds), now, now),
            )
            self._conn.commit()
        return self.get_task(tid)  # type: ignore[return-value]

    def _decode_task(self, row: sqlite3.Row) -> dict[str, Any]:
        return {
            "id": row["id"],
            "mission_id": row["mission_id"],
            "title": row["title"],
            "instructions": row["instructions"],
            "status": row["status"],
            "current_round": row["current_round"],
            "max_rounds": row["max_rounds"],
            "latest_artifact_id": row["latest_artifact_id"],
            "human_feedback": row["human_feedback"],
            "acceptance_version": row["acceptance_version"],
            "acceptance_amendments": json.loads(row["acceptance_amendments_json"]),
            "last_error": row["last_error"],
            "published_location": row["published_location"],
            "created_at": row["created_at"],
            "updated_at": row["updated_at"],
        }

    def get_task(self, task_id: str) -> dict[str, Any] | None:
        with self._lock:
            row = self._conn.execute("SELECT * FROM tasks WHERE id = ?", (task_id,)).fetchone()
        return None if row is None else self._decode_task(row)

    def list_tasks(self, *, mission_id: str | None = None) -> list[dict[str, Any]]:
        with self._lock:
            if mission_id:
                rows = self._conn.execute(
                    "SELECT * FROM tasks WHERE mission_id = ? ORDER BY created_at DESC",
                    (mission_id,),
                ).fetchall()
            else:
                rows = self._conn.execute("SELECT * FROM tasks ORDER BY updated_at DESC").fetchall()
        return [self._decode_task(r) for r in rows]

    def update_task(self, task_id: str, **fields: Any) -> dict[str, Any]:
        allowed = {
            "status", "current_round", "max_rounds", "latest_artifact_id",
            "human_feedback", "acceptance_version", "acceptance_amendments",
            "last_error", "published_location",
        }
        updates: dict[str, Any] = {}
        for key, value in fields.items():
            if key not in allowed:
                raise ValueError(f"Unexpected task field: {key}")
            if key == "acceptance_amendments":
                updates["acceptance_amendments_json"] = json.dumps(value, ensure_ascii=False)
            else:
                updates[key] = value
        updates["updated_at"] = utc_now()
        clause = ", ".join(f"{col} = ?" for col in updates)
        params = list(updates.values()) + [task_id]
        with self._lock:
            self._conn.execute(f"UPDATE tasks SET {clause} WHERE id = ?", params)
            self._conn.commit()
        return self.get_task(task_id)  # type: ignore[return-value]

    def create_artifact(
        self,
        *,
        task_id: str,
        round_no: int,
        content: str,
        valid: bool,
        validation_errors: list[str] | None = None,
        media_refs: list[dict[str, Any]] | None = None,
        supersede_artifact_id: str | None = None,
    ) -> dict[str, Any]:
        aid = new_id("art")
        now = utc_now()
        refs = list(media_refs or [])
        content_sha = hashlib.sha256(content.encode("utf-8")).hexdigest()
        bundle_sha = compute_artifact_bundle_sha256(content, refs)
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO artifacts (
                    id, task_id, round_no, content, content_sha256, sha256,
                    valid, validation_errors_json, media_refs_json, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    aid, task_id, int(round_no), content, content_sha, bundle_sha,
                    1 if valid else 0,
                    json.dumps(list(validation_errors or []), ensure_ascii=False),
                    json.dumps(refs, ensure_ascii=False),
                    now,
                ),
            )
            if supersede_artifact_id:
                self._conn.execute(
                    "UPDATE artifacts SET superseded_by_artifact_id = ? WHERE id = ?",
                    (aid, supersede_artifact_id),
                )
            self._conn.execute(
                "UPDATE tasks SET latest_artifact_id = ?, updated_at = ? WHERE id = ?",
                (aid, now, task_id),
            )
            self._conn.commit()
        return self.get_artifact(aid)  # type: ignore[return-value]

    def _decode_artifact(self, row: sqlite3.Row) -> dict[str, Any]:
        return {
            "id": row["id"],
            "task_id": row["task_id"],
            "round_no": row["round_no"],
            "content": row["content"],
            "content_sha256": row["content_sha256"],
            "sha256": row["sha256"],
            "valid": bool(row["valid"]),
            "validation_errors": json.loads(row["validation_errors_json"]),
            "media_refs": json.loads(row["media_refs_json"]),
            "superseded_by_artifact_id": row["superseded_by_artifact_id"],
            "created_at": row["created_at"],
        }

    def get_artifact(self, artifact_id: str) -> dict[str, Any] | None:
        with self._lock:
            row = self._conn.execute("SELECT * FROM artifacts WHERE id = ?", (artifact_id,)).fetchone()
        return None if row is None else self._decode_artifact(row)

    def list_artifacts(self, task_id: str) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM artifacts WHERE task_id = ? ORDER BY rowid ASC",
                (task_id,),
            ).fetchall()
        return [self._decode_artifact(r) for r in rows]

    def create_review(
        self,
        *,
        task_id: str,
        artifact_id: str,
        round_no: int,
        verdict: str,
        score: int,
        summary: str,
        issues: list[dict[str, Any]],
        engine_facts: list[str],
        review_scope: dict[str, Any],
    ) -> dict[str, Any]:
        rid = new_id("rev")
        now = utc_now()
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO reviews (
                    id, task_id, artifact_id, round_no, verdict, score, summary,
                    issues_json, engine_facts_json, review_scope_json, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    rid, task_id, artifact_id, int(round_no), verdict, int(score), summary,
                    json.dumps(issues, ensure_ascii=False),
                    json.dumps(engine_facts, ensure_ascii=False),
                    json.dumps(review_scope, ensure_ascii=False),
                    now,
                ),
            )
            self._conn.commit()
        return self.list_reviews(task_id)[-1]

    def list_reviews(self, task_id: str) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM reviews WHERE task_id = ? ORDER BY rowid ASC",
                (task_id,),
            ).fetchall()
        return [
            {
                "id": r["id"],
                "task_id": r["task_id"],
                "artifact_id": r["artifact_id"],
                "round_no": r["round_no"],
                "verdict": r["verdict"],
                "score": r["score"],
                "summary": r["summary"],
                "issues": json.loads(r["issues_json"]),
                "engine_facts": json.loads(r["engine_facts_json"]),
                "review_scope": json.loads(r["review_scope_json"]),
                "created_at": r["created_at"],
            }
            for r in rows
        ]

    def record_run(
        self,
        *,
        task_id: str,
        round_no: int,
        role: str,
        role_id: str,
        model: str,
        status: str,
        duration_ms: int = 0,
        token_usage: dict[str, int] | None = None,
        error: str = "",
    ) -> dict[str, Any]:
        run_id = new_id("run")
        now = utc_now()
        usage = token_usage or {}
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO runs (
                    id, task_id, round_no, role, role_id, model, status, duration_ms,
                    prompt_tokens, completion_tokens, cache_read_tokens, cache_write_tokens,
                    error, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    run_id, task_id, int(round_no), role, role_id, model, status, int(duration_ms),
                    int(usage.get("prompt_tokens", 0)),
                    int(usage.get("completion_tokens", 0)),
                    int(usage.get("cache_read_tokens", 0)),
                    int(usage.get("cache_write_tokens", 0)),
                    error, now,
                ),
            )
            self._conn.commit()
        return self.list_runs(task_id)[-1]

    def list_runs(self, task_id: str) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM runs WHERE task_id = ? ORDER BY rowid ASC",
                (task_id,),
            ).fetchall()
        return [dict(r) for r in rows]

    def append_decision(
        self,
        *,
        task_id: str,
        decision_type: str,
        actor: str,
        target_artifact_id: str | None = None,
        target_artifact_sha256: str | None = None,
        note: str = "",
        metadata: dict[str, Any] | None = None,
        tbc_receipt_json: str | None = None,
        decision_id: str | None = None,
    ) -> dict[str, Any]:
        did = decision_id or new_id("dec")
        now = utc_now()
        meta = dict(metadata or {})
        with self._lock:
            prev_row = self._conn.execute(
                "SELECT entry_hash FROM decisions ORDER BY seq DESC LIMIT 1"
            ).fetchone()
            prev_hash = prev_row["entry_hash"] if prev_row else DECISION_CHAIN_GENESIS
            entry_hash = compute_decision_hash(
                prev_hash=prev_hash,
                decision_id=did,
                task_id=task_id,
                decision_type=decision_type,
                actor=actor,
                target_artifact_id=target_artifact_id,
                target_artifact_sha256=target_artifact_sha256,
                note=note,
                metadata=meta,
                tbc_receipt_json=tbc_receipt_json,
                created_at=now,
            )
            self._conn.execute(
                """
                INSERT INTO decisions (
                    id, task_id, decision_type, actor, target_artifact_id, target_artifact_sha256,
                    note, metadata_json, tbc_receipt_json, prev_hash, entry_hash, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    did, task_id, decision_type, actor, target_artifact_id, target_artifact_sha256,
                    note, json.dumps(meta, ensure_ascii=False), tbc_receipt_json,
                    prev_hash, entry_hash, now,
                ),
            )
            self._conn.commit()
        return self.list_decisions(task_id)[-1]

    def _decode_decision(self, r: sqlite3.Row) -> dict[str, Any]:
        return {
            "seq": r["seq"],
            "id": r["id"],
            "task_id": r["task_id"],
            "decision_type": r["decision_type"],
            "actor": r["actor"],
            "target_artifact_id": r["target_artifact_id"],
            "target_artifact_sha256": r["target_artifact_sha256"],
            "note": r["note"],
            "metadata": json.loads(r["metadata_json"]),
            "tbc_receipt": json.loads(r["tbc_receipt_json"]) if r["tbc_receipt_json"] else None,
            "tbc_receipt_json": r["tbc_receipt_json"],
            "prev_hash": r["prev_hash"],
            "entry_hash": r["entry_hash"],
            "created_at": r["created_at"],
        }

    def list_decisions(self, task_id: str | None = None) -> list[dict[str, Any]]:
        with self._lock:
            if task_id:
                rows = self._conn.execute(
                    "SELECT * FROM decisions WHERE task_id = ? ORDER BY seq ASC",
                    (task_id,),
                ).fetchall()
            else:
                rows = self._conn.execute("SELECT * FROM decisions ORDER BY seq ASC").fetchall()
        return [self._decode_decision(r) for r in rows]

    def verify_decision_chain(self) -> dict[str, Any]:
        with self._lock:
            rows = self._conn.execute("SELECT * FROM decisions ORDER BY seq ASC").fetchall()
        expected_prev = DECISION_CHAIN_GENESIS
        for row in rows:
            if row["prev_hash"] != expected_prev:
                return {"valid": False, "checked": row["seq"], "broken_id": row["id"], "reason": "prev_hash_mismatch"}
            recomputed = compute_decision_hash(
                prev_hash=row["prev_hash"],
                decision_id=row["id"],
                task_id=row["task_id"],
                decision_type=row["decision_type"],
                actor=row["actor"],
                target_artifact_id=row["target_artifact_id"],
                target_artifact_sha256=row["target_artifact_sha256"],
                note=row["note"],
                metadata=json.loads(row["metadata_json"]),
                tbc_receipt_json=row["tbc_receipt_json"],
                created_at=row["created_at"],
            )
            if recomputed != row["entry_hash"]:
                return {"valid": False, "checked": row["seq"], "broken_id": row["id"], "reason": "entry_hash_mismatch"}
            expected_prev = row["entry_hash"]
        return {"valid": True, "checked": len(rows), "broken_id": None, "reason": None}

    def create_or_reuse_publish_intent(
        self,
        *,
        task_id: str,
        artifact_id: str,
        artifact_sha256: str,
        approved_by: str,
        approval_note: str = "",
        human_override: bool = False,
        pk_approved: bool = False,
        publish_target: str,
        tbc_receipt_json: str,
        reuse_publish_key: str | None = None,
        retry_actor: str | None = None,
        mark_task_publishing: bool = False,
    ) -> dict[str, Any]:
        now = utc_now()
        attempt_id = new_id("att")
        with self._lock:
            if reuse_publish_key:
                existing = self._conn.execute(
                    "SELECT * FROM publish_intents WHERE publish_key = ?",
                    (reuse_publish_key,),
                ).fetchone()
                if existing is not None:
                    retry_actors = json.loads(existing["retry_actors_json"])
                    if retry_actor and retry_actor not in retry_actors:
                        retry_actors.append(retry_actor)
                    self._conn.execute(
                        """
                        UPDATE publish_intents
                        SET attempt_id = ?, attempt_count = attempt_count + 1, status = 'PENDING',
                            retry_actors_json = ?, last_error = '', updated_at = ?
                        WHERE publish_key = ?
                        """,
                        (
                            attempt_id,
                            json.dumps(retry_actors, ensure_ascii=False),
                            now,
                            reuse_publish_key,
                        ),
                    )
                    if mark_task_publishing:
                        self._conn.execute(
                            "UPDATE tasks SET status = 'PUBLISHING', last_error = '', updated_at = ? WHERE id = ?",
                            (now, task_id),
                        )
                    self._conn.commit()
                    return self.get_publish_intent(reuse_publish_key)  # type: ignore[return-value]
            publish_key = new_id("pub")
            self._conn.execute(
                """
                INSERT INTO publish_intents (
                    publish_key, task_id, artifact_id, artifact_sha256, attempt_id,
                    attempt_count, status, approved_by, approval_note, human_override,
                    pk_approved, publish_target, tbc_receipt_json, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, 1, 'PENDING', ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    publish_key, task_id, artifact_id, artifact_sha256, attempt_id,
                    approved_by, approval_note, 1 if human_override else 0,
                    1 if pk_approved else 0, publish_target, tbc_receipt_json, now, now,
                ),
            )
            if mark_task_publishing:
                self._conn.execute(
                    "UPDATE tasks SET status = 'PUBLISHING', last_error = '', updated_at = ? WHERE id = ?",
                    (now, task_id),
                )
            self._conn.commit()
        return self.get_publish_intent(publish_key)  # type: ignore[return-value]

    def _decode_intent(self, r: sqlite3.Row) -> dict[str, Any]:
        return {
            "publish_key": r["publish_key"],
            "task_id": r["task_id"],
            "artifact_id": r["artifact_id"],
            "artifact_sha256": r["artifact_sha256"],
            "attempt_id": r["attempt_id"],
            "attempt_count": r["attempt_count"],
            "status": r["status"],
            "approved_by": r["approved_by"],
            "approval_note": r["approval_note"],
            "human_override": bool(r["human_override"]),
            "pk_approved": bool(r["pk_approved"]),
            "retry_actors": json.loads(r["retry_actors_json"]),
            "reconciled_by": r["reconciled_by"],
            "publish_target": r["publish_target"],
            "published_location": r["published_location"],
            "last_error": r["last_error"],
            "tbc_receipt": json.loads(r["tbc_receipt_json"]) if r["tbc_receipt_json"] else None,
            "tbc_receipt_json": r["tbc_receipt_json"],
            "created_at": r["created_at"],
            "updated_at": r["updated_at"],
        }

    def get_publish_intent(self, publish_key: str) -> dict[str, Any] | None:
        with self._lock:
            row = self._conn.execute(
                "SELECT * FROM publish_intents WHERE publish_key = ?",
                (publish_key,),
            ).fetchone()
        return None if row is None else self._decode_intent(row)

    def get_latest_publish_intent(self, task_id: str) -> dict[str, Any] | None:
        with self._lock:
            row = self._conn.execute(
                "SELECT * FROM publish_intents WHERE task_id = ? ORDER BY rowid DESC LIMIT 1",
                (task_id,),
            ).fetchone()
        return None if row is None else self._decode_intent(row)

    def list_publish_intents(self, task_id: str) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM publish_intents WHERE task_id = ? ORDER BY rowid ASC",
                (task_id,),
            ).fetchall()
        return [self._decode_intent(r) for r in rows]

    def update_publish_intent(
        self,
        publish_key: str,
        *,
        status: str,
        published_location: str | None = None,
        last_error: str | None = None,
        reconciled_by: str | None = None,
    ) -> dict[str, Any]:
        updates: dict[str, Any] = {"status": status, "updated_at": utc_now()}
        if published_location is not None:
            updates["published_location"] = published_location
        if last_error is not None:
            updates["last_error"] = last_error
        if reconciled_by is not None:
            updates["reconciled_by"] = reconciled_by
        clause = ", ".join(f"{col} = ?" for col in updates)
        params = list(updates.values()) + [publish_key]
        with self._lock:
            self._conn.execute(f"UPDATE publish_intents SET {clause} WHERE publish_key = ?", params)
            self._conn.commit()
        return self.get_publish_intent(publish_key)  # type: ignore[return-value]

    def finalize_publish_committed(
        self,
        *,
        publish_key: str,
        task_id: str,
        published_location: str,
        decision_type: str,
        actor: str,
        target_artifact_id: str,
        target_artifact_sha256: str,
        note: str,
        metadata: dict[str, Any],
        tbc_receipt_json: str | None,
        reconciled_by: str | None = None,
    ) -> dict[str, Any]:
        """Atomically mark intent COMMITTED, task PUBLISHED, and append hash-chained decision."""
        now = utc_now()
        did = new_id("dec")
        with self._lock:
            if reconciled_by is not None:
                self._conn.execute(
                    """
                    UPDATE publish_intents
                    SET status = 'COMMITTED', published_location = ?, reconciled_by = ?,
                        last_error = '', updated_at = ?
                    WHERE publish_key = ?
                    """,
                    (published_location, reconciled_by, now, publish_key),
                )
            else:
                self._conn.execute(
                    """
                    UPDATE publish_intents
                    SET status = 'COMMITTED', published_location = ?, last_error = '', updated_at = ?
                    WHERE publish_key = ?
                    """,
                    (published_location, now, publish_key),
                )
            self._conn.execute(
                """
                UPDATE tasks
                SET status = 'PUBLISHED', published_location = ?, last_error = '', updated_at = ?
                WHERE id = ?
                """,
                (published_location, now, task_id),
            )
            prev_row = self._conn.execute(
                "SELECT entry_hash FROM decisions ORDER BY seq DESC LIMIT 1"
            ).fetchone()
            prev_hash = prev_row["entry_hash"] if prev_row else DECISION_CHAIN_GENESIS
            entry_hash = compute_decision_hash(
                prev_hash=prev_hash,
                decision_id=did,
                task_id=task_id,
                decision_type=decision_type,
                actor=actor,
                target_artifact_id=target_artifact_id,
                target_artifact_sha256=target_artifact_sha256,
                note=note,
                metadata=metadata,
                tbc_receipt_json=tbc_receipt_json,
                created_at=now,
            )
            self._conn.execute(
                """
                INSERT INTO decisions (
                    id, task_id, decision_type, actor, target_artifact_id, target_artifact_sha256,
                    note, metadata_json, tbc_receipt_json, prev_hash, entry_hash, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    did, task_id, decision_type, actor, target_artifact_id, target_artifact_sha256,
                    note, json.dumps(metadata, ensure_ascii=False), tbc_receipt_json,
                    prev_hash, entry_hash, now,
                ),
            )
            self._conn.commit()
        return self.list_decisions(task_id)[-1]

    def finalize_publish_failure(
        self,
        *,
        publish_key: str,
        task_id: str,
        intent_status: str,
        task_status: str,
        intent_error: str,
        task_error: str,
    ) -> None:
        """Atomically update publish_intent and task status after definitive or uncertain failure."""
        now = utc_now()
        with self._lock:
            self._conn.execute(
                "UPDATE publish_intents SET status = ?, last_error = ?, updated_at = ? WHERE publish_key = ?",
                (intent_status, intent_error, now, publish_key),
            )
            self._conn.execute(
                "UPDATE tasks SET status = ?, last_error = ?, updated_at = ? WHERE id = ?",
                (task_status, task_error, now, task_id),
            )
            self._conn.commit()

    def reconcile_interrupted_state(self) -> dict[str, list[str]]:
        """Quarantine orphaned RUNNING/PUBLISHING tasks and orphaned PENDING publish intents."""
        now = utc_now()
        recovered_tasks: list[str] = []
        interrupted_publishes: list[str] = []
        with self._lock:
            running_rows = self._conn.execute(
                "SELECT id FROM tasks WHERE status = 'RUNNING'"
            ).fetchall()
            for row in running_rows:
                self._conn.execute(
                    "UPDATE tasks SET status = 'FAILED', last_error = ?, updated_at = ? WHERE id = ?",
                    ("Interrupted during previous process run; use RETRY_FAILED to recover.", now, row["id"]),
                )
                recovered_tasks.append(row["id"])

            # Handle tasks stuck in PUBLISHING: if latest intent already COMMITTED, finalize to PUBLISHED;
            # otherwise mark PENDING intents UNCERTAIN and pause task in NEEDS_HUMAN.
            pub_rows = self._conn.execute(
                "SELECT id FROM tasks WHERE status = 'PUBLISHING'"
            ).fetchall()
            for row in pub_rows:
                latest_intent = self._conn.execute(
                    "SELECT * FROM publish_intents WHERE task_id = ? ORDER BY rowid DESC LIMIT 1",
                    (row["id"],),
                ).fetchone()
                if latest_intent is not None and latest_intent["status"] == "COMMITTED":
                    self._conn.execute(
                        "UPDATE tasks SET status = 'PUBLISHED', published_location = ?, last_error = '', updated_at = ? WHERE id = ?",
                        (latest_intent["published_location"], now, row["id"]),
                    )
                    interrupted_publishes.append(row["id"])
                    continue
                self._conn.execute(
                    "UPDATE tasks SET status = 'NEEDS_HUMAN', last_error = ?, updated_at = ? WHERE id = ?",
                    ("Process interrupted while publishing; reconcile host receipt before retrying.", now, row["id"]),
                )
                self._conn.execute(
                    """
                    UPDATE publish_intents
                    SET status = 'UNCERTAIN', last_error = ?, updated_at = ?
                    WHERE task_id = ? AND status = 'PENDING'
                    """,
                    ("Interrupted before publish receipt was confirmed.", now, row["id"]),
                )
                interrupted_publishes.append(row["id"])

            # Also quarantine any orphaned PENDING publish_intents even if task was not yet marked PUBLISHING.
            orphan_pending = self._conn.execute(
                "SELECT publish_key, task_id FROM publish_intents WHERE status = 'PENDING'"
            ).fetchall()
            for row in orphan_pending:
                self._conn.execute(
                    "UPDATE publish_intents SET status = 'UNCERTAIN', last_error = ?, updated_at = ? WHERE publish_key = ?",
                    ("Orphaned pending publish intent recovered as UNCERTAIN on startup.", now, row["publish_key"]),
                )
                self._conn.execute(
                    "UPDATE tasks SET status = 'NEEDS_HUMAN', last_error = ?, updated_at = ? WHERE id = ? AND status NOT IN ('PUBLISHED', 'CANCELLED')",
                    ("Recovered orphaned pending publish intent; reconcile before retrying.", now, row["task_id"]),
                )
                if row["task_id"] not in interrupted_publishes:
                    interrupted_publishes.append(row["task_id"])

            self._conn.commit()
        return {
            "recovered_running_tasks": recovered_tasks,
            "interrupted_publishes": interrupted_publishes,
        }

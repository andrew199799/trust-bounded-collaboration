"""Tests for TBC Kernel (L2) storage, locking, secrets, attachments, crash recovery, and hash chain."""
from __future__ import annotations

import base64
import sqlite3

import pytest

from tbc_kernel import (
    AttachmentError,
    AttachmentIntegrityError,
    AttachmentStore,
    RoleConfig,
    SecretStore,
    StateLock,
    StateLockError,
    Store,
    TBCKernel,
    compute_artifact_bundle_sha256,
    redact_secret_text,
)

TINY_PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
)


def test_state_lock_blocks_second_writer_and_releases(tmp_path):
    db_path = tmp_path / "state.sqlite3"
    lock1 = StateLock(db_path)
    lock2 = StateLock(db_path)
    lock1.acquire()
    try:
        with pytest.raises(StateLockError):
            lock2.acquire()
    finally:
        lock1.release()
    with lock2:
        assert lock2.acquired is True


def test_secret_store_isolates_api_keys_out_of_sqlite(tmp_path):
    db_path = tmp_path / "kernel.sqlite3"
    raw_secret = "sk-test-super-secret-value-1234567890"
    store = Store(db_path)
    try:
        mission = store.create_mission(
            title="Secret isolation",
            goal="Keep raw secrets out of SQLite",
            acceptance="Zero plaintext API keys in DB rows",
            pack_id="general",
            max_rounds=2,
            builder_config=RoleConfig(
                role_id="b", runner="openai_compatible", model="m1", api_key=raw_secret
            ).model_dump(),
            reviewer_config=RoleConfig(role_id="r", runner="mock", model="m2").model_dump(),
            publish_target="out.json",
        )
        assert mission["builder_config"]["api_key"] is None
        assert mission["builder_config"]["has_secret"] is True
        secret_ref = mission["builder_config"]["secret_ref"]
        assert secret_ref.startswith("sec_")
        assert store.secret_store.get(secret_ref) == raw_secret
    finally:
        store.close()

    # Verify raw secret never appears anywhere inside SQLite database bytes.
    conn = sqlite3.connect(db_path)
    try:
        row = conn.execute("SELECT builder_config_json FROM missions").fetchone()
        assert raw_secret not in row[0]
    finally:
        conn.close()
    assert "[REDACTED]" in redact_secret_text(f"Authorization failed for {raw_secret}")


def test_attachment_store_allowlist_and_tamper_detection(tmp_path):
    att = AttachmentStore(tmp_path / "attachments", max_bytes=1024)
    meta = att.put_bytes(TINY_PNG, filename="diagram.png", description="Arch diagram", role="meaning_bearing")
    assert meta["content_kind"] == "evidence_not_instructions"
    data, mime = att.get_bytes(meta["ref"])
    assert data == TINY_PNG and mime == "image/png"

    with pytest.raises(AttachmentError):
        att.put_bytes(b"#!/bin/sh", filename="evil.sh")
    with pytest.raises(AttachmentError):
        att.put_bytes(b"x" * 2048, filename="big.txt")
    with pytest.raises(AttachmentError):
        att.put_bytes(b"ok", filename="note.txt", role="invalid_role")

    # Tampering stored bytes must fail closed with AttachmentIntegrityError.
    stored_path = (tmp_path / "attachments") / meta["ref"]
    stored_path.write_bytes(b"corrupted-bytes")
    with pytest.raises(AttachmentIntegrityError):
        att.get_bytes(meta["ref"])


def test_artifact_bundle_sha256_changes_on_attachment_change():
    base_sha = compute_artifact_bundle_sha256('{"title":"A","body":"B"}', [])
    att_sha = compute_artifact_bundle_sha256(
        '{"title":"A","body":"B"}',
        [{"ref": "a" * 64 + ".png", "sha256": "a" * 64, "bytes": 10, "role": "meaning_bearing"}],
    )
    assert base_sha != att_sha


def test_startup_crash_recovery_and_decision_hash_chain_tamper_detection(tmp_path):
    db_path = tmp_path / "crash.sqlite3"
    store = Store(db_path)
    mission = store.create_mission(
        title="Crash Recovery",
        goal="Recover orphaned running and publishing tasks",
        acceptance="Never auto-replay uncertain publish",
        pack_id="general",
        max_rounds=2,
        builder_config=RoleConfig(role_id="b", runner="mock", model="m1").model_dump(),
        reviewer_config=RoleConfig(role_id="r", runner="mock", model="m2").model_dump(),
        publish_target="out.json",
    )
    t_run = store.create_task(mission_id=mission["id"], title="Interrupted Run", instructions="run", max_rounds=2)
    store.update_task(t_run["id"], status="RUNNING")

    t_pub = store.create_task(mission_id=mission["id"], title="Interrupted Pub", instructions="pub", max_rounds=2)
    art = store.create_artifact(task_id=t_pub["id"], round_no=1, content='{"title":"t","body":"b"}', valid=True)
    intent = store.create_or_reuse_publish_intent(
        task_id=t_pub["id"],
        artifact_id=art["id"],
        artifact_sha256=art["sha256"],
        approved_by="Alice",
        publish_target="out.json",
        tbc_receipt_json='{"schema":"tbc.receipt.v1"}',
    )
    store.update_task(t_pub["id"], status="PUBLISHING")
    store.append_decision(task_id=t_pub["id"], decision_type="CANCEL", actor="Alice", note="seed")
    assert store.verify_decision_chain()["valid"] is True
    store.close()

    with TBCKernel(db_path=db_path, exports_dir=tmp_path / "exports") as kernel:
        assert t_run["id"] in kernel.startup_recovery["recovered_running_tasks"]
        assert t_pub["id"] in kernel.startup_recovery["interrupted_publishes"]
        assert kernel.get_task(t_run["id"])["task"]["status"] == "FAILED"
        pub_detail = kernel.get_task(t_pub["id"])
        assert pub_detail["task"]["status"] == "NEEDS_HUMAN"
        assert kernel.store.get_publish_intent(intent["publish_key"])["status"] == "UNCERTAIN"

        # Tamper with a decision row directly in SQLite and verify hash chain catches it.
        kernel.store._conn.execute("UPDATE decisions SET note = 'tampered'")
        kernel.store._conn.commit()
        check = kernel.verify_decision_chain()
        assert check["valid"] is False
        assert check["reason"] == "entry_hash_mismatch"

"""Security and API integration tests for the optional local TBC Workbench (L3, experimental)."""
from __future__ import annotations

import asyncio
import base64

from fastapi.testclient import TestClient

from tbc_kernel import GeneralPack, PublishResult
from tbc_workbench import create_app

TINY_PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
)


def _auth_headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def test_workbench_auth_host_guard_and_static_csp(tmp_path):
    token = "test-local-token-123456"
    app = create_app(
        db_path=tmp_path / "wb.sqlite3",
        exports_dir=tmp_path / "exp",
        auth_token=token,
    )
    with TestClient(app, base_url="http://127.0.0.1:8788") as client:
        # /api/health is accessible without token
        health = client.get("/api/health")
        assert health.status_code == 200
        assert health.json()["maturity"] == "experimental"

        # Protected API rejects missing or wrong token
        assert client.get("/api/queue").status_code == 401
        assert client.get("/api/queue", headers=_auth_headers("wrong")).status_code == 401
        assert client.get("/api/queue", headers=_auth_headers(token)).status_code == 200

        # Non-loopback Host header rejected (DNS rebinding guard)
        evil = client.get("/api/health", headers={"Host": "evil.example.com"})
        assert evil.status_code == 400

        # Static index served with strict CSP and nosniff
        idx = client.get("/")
        assert idx.status_code == 200
        assert idx.headers["x-content-type-options"] == "nosniff"
        assert "script-src 'self'" in idx.headers["content-security-policy"]


def test_workbench_role_policy_blocks_ssrf_cli_and_secret_ref(tmp_path):
    token = "test-local-token-policy"
    app = create_app(db_path=tmp_path / "wb.sqlite3", exports_dir=tmp_path / "exp", auth_token=token)
    with TestClient(app, base_url="http://127.0.0.1:8788") as client:
        bad_payloads = [
            {"role_id": "b", "runner": "local_cli", "model": "x"},
            {"role_id": "b", "runner": "openai_compatible", "model": "x", "secret_ref": "sec_12345678"},
            {"role_id": "b", "runner": "openai_compatible", "model": "x", "api_key_env": "AWS_SECRET_ACCESS_KEY"},
            {"role_id": "b", "runner": "openai_compatible", "model": "x", "base_url": "http://169.254.169.254/latest"},
            {"role_id": "b", "runner": "openai_compatible", "model": "x", "base_url": "http://api.openai.com/v1"},
            {"role_id": "b", "runner": "openai_compatible", "model": "x", "base_url": "https://user:pass@api.openai.com/v1"},
        ]
        for bad_builder in bad_payloads:
            resp = client.post(
                "/api/missions",
                headers=_auth_headers(token),
                json={
                    "title": "Blocked",
                    "goal": "Test role policy",
                    "builder_config": bad_builder,
                },
            )
            assert resp.status_code == 400, f"Expected 400 for {bad_builder}, got {resp.status_code}"


def test_workbench_end_to_end_conflict_attachment_sandbox_and_reconcile(tmp_path):
    token = "test-local-token-e2e"

    class TimeoutOncePack(GeneralPack):
        pack_id = "timeout_once"

        def __init__(self) -> None:
            self.committed: dict[str, str] = {}
            self.failed_once = False

        def publish(self, *, exports_root, publish_target, mission, task, artifact, decision, tbc_receipt):
            del exports_root, mission, task, artifact, tbc_receipt
            key = decision["id"]
            self.committed[key] = f"{publish_target}#{key}"
            if not self.failed_once:
                self.failed_once = True
                raise TimeoutError("lost network receipt")
            return PublishResult(location=self.committed[key])

        def check_publish_receipt(self, *, publish_key, exports_root, publish_target, mission, task, artifact):
            del exports_root, publish_target, mission, task, artifact
            if publish_key in self.committed:
                return PublishResult(location=self.committed[publish_key])
            return None

    pack = TimeoutOncePack()
    app = create_app(
        db_path=tmp_path / "wb.sqlite3",
        exports_dir=tmp_path / "exp",
        packs=[pack],
        auth_token=token,
    )
    with TestClient(app, base_url="http://127.0.0.1:8788") as client:
        headers = _auth_headers(token)
        created = client.post(
            "/api/missions",
            headers=headers,
            json={"title": "WB Flow", "goal": "Verify end-to-end Workbench flow", "pack_id": "timeout_once"},
        )
        assert created.status_code == 200
        tid = created.json()["task"]["id"]

        # Test explicit expected_latest_artifact_id: null on DRAFT task succeeds, non-null fails 409
        bad_amend = client.post(
            f"/api/tasks/{tid}/acceptance",
            headers=headers,
            json={"actor": "Owner", "amendment": "v1", "expected_latest_artifact_id": "art_wrong"},
        )
        assert bad_amend.status_code == 409
        ok_amend = client.post(
            f"/api/tasks/{tid}/acceptance",
            headers=headers,
            json={"actor": "Owner", "amendment": "Require explicit rollback", "expected_latest_artifact_id": None},
        )
        assert ok_amend.status_code == 200
        assert ok_amend.json()["task"]["acceptance_version"] == 1

        # Run task via kernel until pause
        detail = asyncio.run(app.state.kernel.run_until_pause(tid, timeout=10.0))
        assert detail["task"]["status"] == "AWAITING_ACCEPTANCE"
        art_id = detail["task"]["latest_artifact_id"]
        art_sha = detail["approval_summary"]["target_artifact_sha256"]

        # Attachment preview requires auth and sets nosniff + CSP sandbox
        png_meta = app.state.kernel.put_attachment_bytes(TINY_PNG, filename="proof.png")
        assert client.get(f"/api/attachments/{png_meta['ref']}").status_code == 401
        att_resp = client.get(f"/api/attachments/{png_meta['ref']}", headers=headers)
        assert att_resp.status_code == 200
        assert att_resp.headers["x-content-type-options"] == "nosniff"
        assert att_resp.headers["content-security-policy"] == "sandbox"

        # Missing expected_acceptance_version after amendment -> 409 Conflict
        conflict = client.post(
            f"/api/tasks/{tid}/decisions",
            headers=headers,
            json={
                "decision_type": "ACCEPT_AND_PUBLISH",
                "actor": "Owner",
                "target_artifact_id": art_id,
                "target_artifact_sha256": art_sha,
            },
        )
        assert conflict.status_code == 409

        # Valid decision hits TimeoutOncePack -> 502 with UNCERTAIN intent
        uncertain = client.post(
            f"/api/tasks/{tid}/decisions",
            headers=headers,
            json={
                "decision_type": "ACCEPT_AND_PUBLISH",
                "actor": "Owner",
                "target_artifact_id": art_id,
                "target_artifact_sha256": art_sha,
                "expected_acceptance_version": 1,
            },
        )
        assert uncertain.status_code == 502

        # Reconcile endpoint confirms receipt without replaying publish
        rec = client.post(
            f"/api/tasks/{tid}/publish/reconcile",
            headers=headers,
            json={"actor": "Release Auditor", "note": "Confirmed in host"},
        )
        assert rec.status_code == 200
        assert rec.json()["confirmed"] is True
        assert rec.json()["detail"]["task"]["status"] == "PUBLISHED"

        chain = client.get("/api/audit/chain", headers=headers)
        assert chain.status_code == 200
        assert chain.json()["valid"] is True


def test_carbon_audit_phase3_regressions(tmp_path):
    """Regression suite covering Phase 3 independent audit blockers, majors, and token lifecycle."""
    token_file = tmp_path / "wb.token"
    app = create_app(
        db_path=tmp_path / "wb_reg.sqlite3",
        exports_dir=tmp_path / "exp",
        token_file=token_file,
    )
    with TestClient(app, base_url="http://127.0.0.1:8788") as client:
        # Auto-generated private token file exists during lifespan
        assert token_file.is_file()
        token = token_file.read_text(encoding="utf-8").strip()
        headers = _auth_headers(token)

        # OpenAPI/Swagger endpoints are disabled
        assert client.get("/docs").status_code == 404
        assert client.get("/openapi.json").status_code == 404

        # Non-ASCII token (via query param or direct check) cleanly returns 401/False (never 500 TypeError)
        assert app.state.security.token_matches("caf\u00e9") is False
        non_ascii = client.get("/api/events?token=caf%C3%A9")
        assert non_ascii.status_code == 401

        # Extended SSRF & role-policy edge cases blocked (400)
        edge_builders = [
            {"role_id": "b", "runner": "mock", "model": "m", "extra": {"injected": True}},
            {"role_id": "b", "runner": "openai_compatible", "model": "m", "base_url": "https://@api.openai.com/v1"},
            {"role_id": "b", "runner": "openai_compatible", "model": "m", "base_url": "http://127.0.0.1:9200/idx?x="},
            {"role_id": "b", "runner": "openai_compatible", "model": "m", "base_url": "https://api.openai.com:bad/v1"},
            {"role_id": "b", "runner": "openai_compatible", "model": "m", "base_url": "http://127.0.0.1:8080/v1", "api_key_env": "OPENAI_API_KEY"},
        ]
        for bad_builder in edge_builders:
            resp = client.post(
                "/api/missions",
                headers=headers,
                json={"title": "Edge", "goal": "Guard test", "builder_config": bad_builder},
            )
            assert resp.status_code == 400, f"Expected 400 for {bad_builder}, got {resp.status_code}"

        # Async endpoints support auto_start=True and HTTP REJECT_REWORK without event-loop failure
        created = client.post(
            "/api/missions",
            headers=headers,
            json={"title": "Async Flow", "goal": "Verify async rework", "auto_start": True},
        )
        assert created.status_code == 200
        tid = created.json()["task"]["id"]
        # Poll briefly until auto-started mock loop reaches AWAITING_ACCEPTANCE
        detail = None
        for _ in range(40):
            detail = client.get(f"/api/tasks/{tid}", headers=headers).json()
            if detail["task"]["status"] == "AWAITING_ACCEPTANCE":
                break
        assert detail is not None and detail["task"]["status"] == "AWAITING_ACCEPTANCE"

        rework = client.post(
            f"/api/tasks/{tid}/decisions",
            headers=headers,
            json={
                "decision_type": "REJECT_REWORK",
                "actor": "Reviewer",
                "feedback": "Please refine rollback section",
                "rework_reason": "defect",
                "target_artifact_id": detail["task"]["latest_artifact_id"],
                "target_artifact_sha256": detail["approval_summary"]["target_artifact_sha256"],
                "expected_status": "AWAITING_ACCEPTANCE",
            },
        )
        assert rework.status_code == 200
        after_rework = None
        for _ in range(40):
            after_rework = client.get(f"/api/tasks/{tid}", headers=headers).json()
            if after_rework["task"]["status"] == "AWAITING_ACCEPTANCE" and after_rework["task"]["current_round"] >= 3:
                break
        assert after_rework is not None and after_rework["task"]["status"] == "AWAITING_ACCEPTANCE"

    # Auto-generated token file is removed cleanly on shutdown
    assert not token_file.exists()


def test_workbench_allows_ipv6_loopback_host(tmp_path):
    app = create_app(
        db_path=tmp_path / "ipv6.sqlite3",
        exports_dir=tmp_path / "exp",
        auth_token="ipv6-test-token",
    )
    with TestClient(app, base_url="http://[::1]:8787") as client:
        assert client.get("/api/health").status_code == 200
        assert client.get("/api/packs", headers={"Authorization": "Bearer ipv6-test-token"}).status_code == 200

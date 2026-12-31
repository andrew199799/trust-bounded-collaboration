"""End-to-end and security tests for the Midnight Showrunner 2027 showcase."""
from __future__ import annotations

import asyncio
import json
from pathlib import Path
import sys

from fastapi.testclient import TestClient
import pytest

from tbc_kernel import DecisionConflictError, MissionCreate, TBCKernel

SHOWRUNNER_DIR = Path(__file__).resolve().parents[1] / "examples" / "midnight_showrunner"
if str(SHOWRUNNER_DIR) not in sys.path:
    sys.path.insert(0, str(SHOWRUNNER_DIR))

from app import build_showrunner_app  # noqa: E402
from showrunner_pack import (  # noqa: E402
    SAMPLE_VORTEX_PLUGIN_JS,
    SYNTHETIC_RADAR_PNG,
    FireworksShowPack,
    parse_freeform_show_order,
    static_scan_plugin_code,
)


def test_dsl_validation_and_static_plugin_scanner():
    pack = FireworksShowPack()

    # Valid freeform text + shapes show passes
    valid_show = parse_freeform_show_order("先3 2 1倒计时，再来金色「2027 新年快乐」+ 粉色爱心 + 流星雨")
    res = pack.validate(json.dumps(valid_show))
    assert res.valid is True, res.errors

    # Particle bomb (> 4000) fails closed
    bomb = dict(valid_show)
    bomb["cues"] = [{"time": 0.1, "x": 0.5, "y": 0.3, "shape": "ring", "particles": 1000} for _ in range(5)]
    assert pack.validate(json.dumps(bomb)).valid is False

    # Valid sandbox plugin passes static scan
    assert static_scan_plugin_code(SAMPLE_VORTEX_PLUGIN_JS) == []

    # Malicious plugin payloads are caught statically
    for bad in (
        "function createEffect(api){ fetch('https://evil.example'); return {step(){}}; }",
        "function createEffect(api){ window.parent.postMessage('x','*'); return {step(){}}; }",
        "function createEffect(api){ localStorage.getItem('x'); return {step(){}}; }",
        "function createEffect(api){ while(true){} return {step(){}}; }",
        "function createEffect(api){ eval('1+1'); return {step(){}}; }",
        "function createEffect(api){ const c = ({}).constructor; return {step(){}}; }",
    ):
        assert static_scan_plugin_code(bad), f"Expected static scanner to block: {bad}"


def test_showrunner_crosswind_injection_radar_and_midnight_recovery(tmp_path):
    async def _scenario():
        pack = FireworksShowPack(initial_budget=2500, simulate_midnight_timeout_once=True)
        with TBCKernel(db_path=tmp_path / "show.sqlite3", exports_dir=tmp_path / "exp", packs=[pack]) as k:
            # Act 2: Crosswind amendment + prompt-injection catch + wind radar supersession
            c2 = k.create_mission(
                MissionCreate(
                    title="Act 2 Crosswind",
                    goal="高空牡丹 + 金色「2027」",
                    pack_id=pack.pack_id,
                    max_rounds=4,
                    publish_target="launchpad://skyline-2027/act2",
                )
            )
            tid2 = c2["task"]["id"]
            d1 = await k.run_until_pause(tid2, timeout=10.0)
            assert d1["task"]["status"] == "AWAITING_ACCEPTANCE"
            a1 = d1["artifacts"][-1]

            k.reject_for_rework(
                tid2,
                actor="Show Director",
                feedback="High wind! Switch to low-altitude drones.",
                acceptance_amendment="Require drone_light_only; ban high pyrotechnics.",
                rework_reason="requirement_change",
                target_artifact_id=a1["id"],
                target_artifact_sha256=a1["sha256"],
                expected_acceptance_version=0,
            )
            d3 = await k.orchestrator.wait_task(tid2, timeout=10.0)
            assert d3["task"]["status"] == "AWAITING_ACCEPTANCE"
            assert d3["reviews"][1]["verdict"] == "REQUEST_CHANGES"
            assert d3["reviews"][2]["verdict"] == "APPROVE"
            a3 = d3["artifacts"][-1]

            radar = k.put_attachment_bytes(SYNTHETIC_RADAR_PNG, filename="wind_radar.png", role="meaning_bearing")
            a4 = k.attach_artifact_media(a3["id"], radar, actor="Weather Desk")
            assert a4["id"] != a3["id"]
            with pytest.raises(DecisionConflictError, match="superseded"):
                k.accept_and_publish(
                    tid2,
                    actor="Stale Tab",
                    note="Trying old revision",
                    override=True,
                    target_artifact_id=a3["id"],
                    target_artifact_sha256=a3["sha256"],
                    expected_acceptance_version=1,
                )

            # Act 4: Midnight timeout -> UNCERTAIN -> reconcile with zero double-fire
            c4 = k.create_mission(
                MissionCreate(
                    title="Act 4 Midnight 2027",
                    goal="3 2 1 倒计时 + 「2027 新年快乐」",
                    pack_id=pack.pack_id,
                    max_rounds=2,
                    publish_target="launchpad://skyline-2027/midnight-2027",
                )
            )
            tid4 = c4["task"]["id"]
            d4 = await k.run_until_pause(tid4, timeout=10.0)
            art4 = d4["artifacts"][-1]
            with pytest.raises(TimeoutError):
                k.accept_and_publish(
                    tid4,
                    actor="Show Director",
                    target_artifact_id=art4["id"],
                    target_artifact_sha256=art4["sha256"],
                    expected_acceptance_version=0,
                )
            assert k.get_task(tid4)["task"]["status"] == "NEEDS_HUMAN"
            assert pack.launch_calls == 1
            budget_after_first = pack.remaining_budget

            rec = k.reconcile_publish_receipt(tid4, actor="Release Auditor", note="Confirmed midnight launch")
            assert rec["confirmed"] is True
            assert rec["detail"]["task"]["status"] == "PUBLISHED"
            assert pack.launch_calls == 1
            assert pack.remaining_budget == budget_after_first
            assert k.verify_decision_chain()["valid"] is True

    asyncio.run(_scenario())


def test_showrunner_web_server_and_cloudflare_static_hygiene(tmp_path):
    token = "showrunner-test-token"
    app = build_showrunner_app(
        db_path=tmp_path / "sr.sqlite3",
        exports_dir=tmp_path / "exp",
        auth_token=token,
    )
    with TestClient(app, base_url="http://127.0.0.1:8790") as client:
        # Showrunner API requires Bearer auth
        assert client.get("/api/showrunner/state").status_code == 401
        state_resp = client.get("/api/showrunner/state", headers={"Authorization": f"Bearer {token}"})
        assert state_resp.status_code == 200
        assert state_resp.json()["remaining_budget"] == 2500

        # /play cleanly redirects to /game/ so relative static asset URLs resolve accurately
        play_resp = client.get("/play", follow_redirects=False)
        assert play_resp.status_code in (302, 307)
        assert play_resp.headers["location"] == "/game/"

        # Static game page serves with SHA-256 pinned bootstrap CSP + worker/child/frame directives
        game_resp = client.get("/game/")
        assert game_resp.status_code == 200
        csp = game_resp.headers["content-security-policy"]
        assert "script-src 'self' 'sha256-" in csp
        assert "'unsafe-inline'" not in csp
        assert "worker-src blob: data:" in csp
        assert "child-src blob: data:" in csp
        assert "frame-src blob:" in csp

    # Ephemeral temp directory cleanup on default build_showrunner_app() shutdown
    ephemeral_app = build_showrunner_app(auth_token="ephemeral-tok")
    ephemeral_dir = ephemeral_app.state.ephemeral_dir
    assert ephemeral_dir is not None and ephemeral_dir.is_dir()
    with TestClient(ephemeral_app, base_url="http://127.0.0.1:8790"):
        pass
    assert not ephemeral_dir.exists()

    # Verify Cloudflare Pages _headers, actual SHA-256 of SANDBOX_BOOTSTRAP_SCRIPT, and zero innerHTML sinks
    import base64
    import hashlib
    import re

    web_dir = SHOWRUNNER_DIR / "web"
    headers_text = (web_dir / "_headers").read_text(encoding="utf-8")
    sandbox_js = (web_dir / "sandbox_runner.js").read_text(encoding="utf-8")
    from app import SANDBOX_BOOTSTRAP_SHA256
    assert SANDBOX_BOOTSTRAP_SHA256.startswith("sha256-")
    assert f"'{SANDBOX_BOOTSTRAP_SHA256}'" in headers_text
    assert f'"{SANDBOX_BOOTSTRAP_SHA256}"' in sandbox_js

    # Recompute the actual SHA-256 digest of SANDBOX_BOOTSTRAP_SCRIPT directly from sandbox_runner.js
    m = re.search(r"export const SANDBOX_BOOTSTRAP_SCRIPT = `([\s\S]*?)`;", sandbox_js)
    assert m is not None, "Could not locate SANDBOX_BOOTSTRAP_SCRIPT template literal"
    # Unescape the single JS template literal escape (`\\n` -> `\n`) used inside buildWorkerSource
    raw_bootstrap = m.group(1).replace("\\\\n", "\\n")
    computed_b64 = base64.b64encode(hashlib.sha256(raw_bootstrap.encode("utf-8")).digest()).decode("ascii")
    assert SANDBOX_BOOTSTRAP_SHA256 == f"sha256-{computed_b64}", (
        f"SANDBOX_BOOTSTRAP_SHA256 mismatch: expected sha256-{computed_b64}, got {SANDBOX_BOOTSTRAP_SHA256}"
    )

    assert "X-Content-Type-Options: nosniff" in headers_text
    assert "X-Frame-Options: DENY" in headers_text
    assert "worker-src blob: data:" in headers_text
    assert "child-src blob: data:" in headers_text
    assert "'unsafe-inline'" not in headers_text
    index_html = (web_dir / "index.html").read_text(encoding="utf-8")
    for required_id in (
        "viewport-fit=cover",
        'property="og:image"',
        'id="tbcBrandWrap"',
        'id="tbcLiveDemoBtn"',
        'id="tbcTheaterCard"',
        'id="tbcRelay"',
        'id="receiptSealBtn"',
        'id="cardOpenBtn"',
        'id="cardModal"',
        'id="cardShortenBtn"',
        'id="cardPosterBtn"',
        'id="posterModal"',
        'id="cardEnvelope"',
        'id="cardBanner"',
        'id="cardMsgInput"',
        "corner-primary",
        "corner-secondary",
        "https://github.com/andrew199799/trust-bounded-collaboration",
    ):
        assert required_id in index_html, f"Missing self-speaking TBC element in index.html: {required_id}"
    for js_file in web_dir.glob("*.js"):
        src = js_file.read_text(encoding="utf-8")
        assert ".innerHTML" not in src, f"Unsafe innerHTML found in {js_file.name}"

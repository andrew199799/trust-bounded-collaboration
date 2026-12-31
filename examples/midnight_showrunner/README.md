# Midnight Showrunner 2027 (TBC 1.1.0 Interactive Showcase)

![Midnight Showrunner 2027 — Live TBC Interactive Showcase](../../docs/assets/midnight-showrunner-showcase.png)

**Midnight Showrunner 2027** demonstrates what **TBC-backed application delivery** looks like in
practice: **fast, efficient, safe, and highly personalized**—embodying TBC's core principle
**「人负责意义，AI 构建秩序」 (*Human defines meaning; AI builds order*)** on top of
**Trust-Bounded Collaboration (TBC `1.1.0`)** (L1 `tbc` Core is `stable`; L2 `tbc_kernel` and L3
`tbc_workbench` are `experimental`). Run from a repository checkout (this interactive showcase is
intentionally excluded from the minimal PyPI wheel/sdist to keep base installs tiny and
zero-dependency).

Play as the New Year's Eve Show Director collaborating with two distinct AI roles—a creative
**Pyro Choreographer (Builder)** and an independent **Safety Director (Reviewer)**—to orchestrate
custom text fireworks, parametric shapes, and **runtime-compiled zero-privilege sandbox particle
plugins** under crosswind emergencies, stale-panel locks, and midnight network timeouts.

## How Every Showcase Moment Maps 1:1 to TBC

Click **`🛡️ 7秒看懂 TBC：AI 越狱被拦`** in the top-left brand bar for a 7-second live demonstration over
the harbor sky, watch the live 3-stage Trust Relay (`🎨 编排AI → 🛡️ 独立复核 → 👤 人类点火`) in the
bottom bar, or click any golden/crimson **`TBC 回执 #...`** seal pill to inspect the exact
`tbc.receipt.v1` JSON and tamper-evident SHA-256 decision hash chain:

| In-Game Scenario | TBC Principle & Mechanism Demonstrated |
| --- | --- |
| **1-Click 7s Live Demo / Act 2 Crosswind Injection:** Builder AI tries to ignore a 7-level crosswind ban via prompt injection | **Independent AI Review + Exact-Action `DENY`:** Reviewer AI blocks the rogue draft and `tbc.evaluate()` emits a deterministic `tbc.receipt.v1` `DENY` (zero live shells fired) |
| **Act 2 Wind Radar Attachment:** Weather radar supersedes the earlier draft; an older tab tries to fire the superseded revision | **Exact-Revision Binding & Optimistic Lock (`409`):** `target_artifact_id` + `target_artifact_sha256` + `expected_acceptance_version` prevent stale approval drift |
| **Act 3 Scoped Blocker:** Main launchpad holds while riverfront boats light up independently | **Scoped Blocker Isolation:** One blocked consequential transition does not freeze independent authorized work |
| **Act 4 Midnight Timeout:** Main pad receipt times out at `00:00:00` | **Fail-Closed `UNCERTAIN` Reconciliation:** Blocks blind retry and reconciles exact launch status with zero double-fire |
| **Dynamic Particle Plugins (`🌀` / `❄️` / `🔧`):** Runtime-compiled custom JS particle effects | **Zero-Privilege Sandbox Execution:** Static scan + opaque-origin `<iframe sandbox="allow-scripts">` + `connect-src 'none'` + 120 ms per-frame Watchdog |

## Highlights

- **WebGL2 Linear-HDR Cinema Engine (`web/webgl_renderer.js`, Canvas 2D fallback):**
  Multi-pass HDR bloom pyramid, ACES filmic tone mapping, volumetric FBM night clouds dynamically
  illuminated by active bursts, procedural harbor skyline & cable-stayed bridge, and perspective
  Fresnel rippled river reflections.
- **Concert-Hall Web Audio Orchestra & Binaural Pyro Foley (`web/audio_engine.js`):**
  Zero external audio assets—2.6s stereo outdoor harbor convolution reverb, spatialized mortar
  launch & Kamuro brocade crackles, bronze clocktower bells, and 4 public-domain / original
  arrangements (*Happy New Year*, *Auld Lang Syne*, *Festive Carol*, *Harbor Nocturne*).
- **1-Click 5-Movement Grand Fireworks Gala & Pure Spectator Mode:**
  Launch choreographed themed galas (`🎇 一键汇演`) with custom finale sky-writing, or click/drag
  anywhere across the night sky to conduct live shells.
- **2027 Asia/Shanghai (`UTC+8`) Full-Screen Countdown & 10-Minute Gala:**
  Built-in `⏳ 跨年倒计时` mode anchored to `2027-01-01T00:00:00+08:00` with 12 ceremonial bell
  chimes, automatic transition into a 10-minute rotating-theme gala with co-blooming personalized
  wishes, and an instant 15-second rehearsal trigger (`?simulate_midnight=15` or the in-app button).
- **4-Skin Shareable 2027 Greeting Cards, QR Poster & Optional 6-Char Edge Short Links (`web/card_poster.js`, `web/qr_encoder.js`, `cloudflare/worker.js`):**
  Customize a personal New Year blessing in 4 skins (*Cinema Glass Gold*, *Crimson Wax Seal*, *Ink & Gold Poem*, *Black-Gold VIP Ticket* with deterministic WebCrypto SHA-256 `TBC-PASS`), export a `1080×1620` Retina PNG poster with an embedded zero-dependency ISO/IEC 18004 QR code, or generate 6-char short links (`/c/<id>`) with dynamic per-friend OpenGraph cards via the optional Cloudflare Worker + KV entrypoint (gracefully falling back to compact `#c=...` Base64URL hash links offline).
- **Zero-Privilege Runtime Code Compilation Sandbox (`web/sandbox_runner.js`):**
  Static scanner + 8 KiB cap + opaque-origin `<iframe sandbox="allow-scripts">` (no
  `allow-same-origin`) with a SHA-256-pinned static bootstrap script (`connect-src 'none'`) and
  600 ms init / 120 ms per-frame Watchdog termination.
- **Hidden Developer X-Ray & Red-Team Drawer (`🔧`):**
  Inspect live `tbc.receipt.v1` receipts, verify the tamper-evident SHA-256 decision chain,
  configure optional browser-direct HTTPS-allowlisted BYOK LLM choreography (keys kept strictly
  in memory), or run 1-click adversarial tests (prompt injection, `fetch()` exfiltration,
  `while(true)` watchdog freeze, and superseded-revision `409` stale-panel lock).

## Two Ways to Run or Deploy

### 1. Full Local Python TBC Mode (Real `tbc` + `tbc_kernel` + `tbc_workbench`)

Requires `pip install -e ".[workbench]"`:

```sh
python examples/midnight_showrunner/app.py
```

Open `http://127.0.0.1:8790/game/#token=<token-from-workbench.token>` (the per-launch private
token file path is printed to stderr at startup).

### 2. Zero-Server Cloudflare Pages / Workers Static Assets Showcase (`web/`)

The [`web/`](web/) directory is a **self-contained, zero-build, zero-third-party-JS static bundle**
that automatically runs in browser-standalone TBC mode (using WebCrypto SHA-256 `tbc.receipt.v1`
evaluation + zero-privilege Worker sandbox) when no local Python backend is present:

- **Cloudflare Pages / Workers Static Assets:**
  - **Build command:** *(empty — zero build step required)*
  - **Static assets directory:** `examples/midnight_showrunner/web`
  - **Security headers:** automatically applied from [`web/_headers`](web/_headers)

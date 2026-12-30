# Midnight Showrunner 2027 (TBC 1.1.0 Interactive Showcase)

**Midnight Showrunner 2027** is a New Year's Eve waterfront fireworks & drone light show game
built on top of **Trust-Bounded Collaboration (TBC `1.1.0`)** (L1 `tbc` Core is `stable`; L2
`tbc_kernel` and L3 `tbc_workbench` are `experimental`). Run from a repository checkout (this
interactive showcase is intentionally excluded from the minimal PyPI wheel/sdist to keep base
installs tiny and zero-dependency).

Play as the New Year's Eve Show Director collaborating with two distinct AI roles—a creative
**Pyro Choreographer (Builder)** and an independent **Safety Director (Reviewer)**—to orchestrate
custom text fireworks, parametric shapes, and **runtime-compiled zero-privilege sandbox particle
plugins** under crosswind emergencies, stale-panel locks, and midnight network timeouts.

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

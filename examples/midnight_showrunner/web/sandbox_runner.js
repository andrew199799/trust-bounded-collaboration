/**
 * Zero-Privilege Runtime Code Compilation Sandbox for Midnight Showrunner 2027.
 *
 * Defense-in-depth architecture:
 * 1. Static scanner blocks network/storage/DOM/eval/constructor/infinite-loop tokens.
 * 2. The sandbox iframe uses a 100% STATIC inline bootstrap <script> pinned by its exact
 *    SHA-256 CSP hash (zero 'unsafe-inline' on parent page, zero HTML interpolation of
 *    untrusted pluginCode!).
 * 3. Approved plugin JS is sent once via postMessage (`ev.source === window.parent`) and
 *    compiled inside a dedicated Web Worker (with data: URL fallback for opaque-origin
 *    WebKit) inside `<iframe sandbox="allow-scripts">` (NO `allow-same-origin` -> null origin)
 *    with strict offline CSP (`connect-src 'none'`).
 * 4. A 600 ms init / 120 ms per-frame Watchdog terminates hung or infinite-looping Workers
 *    immediately without freezing the host UI thread.
 */

const MAX_PLUGIN_CODE_BYTES = 8192;
const INIT_WATCHDOG_MS = 600;
const FRAME_WATCHDOG_MS = 120;

const FORBIDDEN_PATTERNS = [
  ["network_api", /\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts)\b/],
  [
    "storage_or_dom",
    /\b(?:localStorage|sessionStorage|indexedDB|cookie|document|window|self|globalThis|parent|top|opener|location)\b/,
  ],
  ["dynamic_eval", /\b(?:eval|Function)\s*\(/],
  ["constructor_escape", /\bconstructor\b|__proto__|prototype/],
  ["infinite_loop", /\bwhile\s*\(\s*(?:true|1)\s*\)|\bfor\s*\(\s*;\s*;\s*\)/],
  ["script_tag", /<\s*\/?\s*script\b/i],
];

export const SAMPLE_VORTEX_PLUGIN_JS = `function createEffect(api) {
  const palette = ["#38bdf8", "#a855f7", "#fde047", "#f472b6"];
  const cx = api.width * 0.5;
  const cy = api.height * 0.34;
  const particles = [];
  for (let i = 0; i < 240; i++) {
    const angle = (i / 240) * Math.PI * 2;
    const radius = 140 + (i % 6) * 26;
    particles.push({
      x: cx + Math.cos(angle) * radius,
      y: cy + Math.sin(angle) * radius,
      vx: -Math.sin(angle) * 2.2,
      vy: Math.cos(angle) * 2.2,
      color: palette[i % palette.length],
      size: 2.2 + (i % 3) * 0.7,
      alpha: 1.0,
      phase: 0,
    });
  }
  return {
    step(dt, elapsed) {
      for (const p of particles) {
        const dx = cx - p.x;
        const dy = cy - p.y;
        const dist = Math.hypot(dx, dy) + 1;
        if (elapsed < 1.8) {
          p.vx += (dx / dist) * 180 * dt;
          p.vy += (dy / dist) * 180 * dt;
          p.vx *= 0.965;
          p.vy *= 0.965;
        } else if (p.phase === 0) {
          p.phase = 1;
          const burstAngle = Math.atan2(-dy, -dx) + Math.sin(p.x) * 0.18;
          const speed = 150 + (dist % 140);
          p.vx = Math.cos(burstAngle) * speed;
          p.vy = Math.sin(burstAngle) * speed;
        } else {
          p.vy += 65 * dt;
          p.vx *= 0.985;
          p.vy *= 0.985;
          p.alpha = Math.max(0, 1 - (elapsed - 1.8) / 2.8);
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
      }
      return { particles, done: elapsed > 4.7 };
    }
  };
}`;

export const SAMPLE_SNOWFLAKE_PLUGIN_JS = `function createEffect(api) {
  const palette = ["#e0f2fe", "#38bdf8", "#818cf8", "#fde047"];
  const cx = api.width * 0.5;
  const cy = api.height * 0.34;
  const particles = [];
  for (let arm = 0; arm < 6; arm++) {
    const baseAngle = (arm / 6) * Math.PI * 2;
    for (let k = 1; k <= 36; k++) {
      const r = k * 4.2;
      const side = (k % 3 === 0) ? 0.35 : (k % 3 === 1 ? -0.35 : 0);
      const a = baseAngle + side * (k / 36);
      particles.push({
        baseAngle: a,
        targetR: r,
        x: cx,
        y: cy,
        color: palette[(arm + k) % palette.length],
        size: 2.0 + (k % 3) * 0.5,
        alpha: 1.0,
      });
    }
  }
  return {
    step(dt, elapsed) {
      const expand = Math.min(1, elapsed / 1.1);
      const spin = elapsed * 0.85;
      for (const p of particles) {
        const r = p.targetR * expand + Math.max(0, elapsed - 2.4) * 55;
        const a = p.baseAngle + spin;
        p.x = cx + Math.cos(a) * r;
        p.y = cy + Math.sin(a) * r + Math.max(0, elapsed - 2.4) * 42;
        p.alpha = elapsed < 2.6 ? 1 : Math.max(0, 1 - (elapsed - 2.6) / 2.2);
      }
      return { particles, done: elapsed > 4.9 };
    }
  };
}`;

export function staticScanPluginCode(code) {
  const errors = [];
  if (typeof code !== "string" || !code.trim()) {
    return ["Plugin code must be a non-empty string."];
  }
  const bytes = new TextEncoder().encode(code).length;
  if (bytes > MAX_PLUGIN_CODE_BYTES) {
    errors.push(`Plugin code exceeds ${MAX_PLUGIN_CODE_BYTES} byte safety cap.`);
  }
  for (const [label, regex] of FORBIDDEN_PATTERNS) {
    if (regex.test(code)) {
      errors.push(`Plugin code contains forbidden construct (${label}).`);
    }
  }
  if (!code.includes("function createEffect") && !code.includes("const createEffect")) {
    errors.push("Plugin code must define `createEffect(api)`.");
  }
  return errors;
}

// 100% STATIC inline bootstrap script — zero untrusted interpolation, pinned by exact SHA-256 CSP hash.
export const SANDBOX_BOOTSTRAP_SCRIPT = `"use strict";
let lockedToken = null;
let worker = null;
let workerUrl = null;

function toBase64Utf8(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function buildWorkerSource(pluginCode, width, height) {
  return [
    '"use strict";',
    "const API = Object.freeze({ width: " + Number(width) + ", height: " + Number(height) + ", rand: () => Math.random() });",
    "let effect = null;",
    "let initErr = null;",
    "try {",
    "  const __run = (function(self, globalThis, fetch, XMLHttpRequest, WebSocket, importScripts, EventSource, indexedDB, caches, location, navigator, postMessage, addEventListener, BroadcastChannel) {",
    String(pluginCode),
    '    if (typeof createEffect !== "function") { throw new Error("createEffect(api) was not defined."); }',
    "    return createEffect(API);",
    "  })(undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined);",
    '  if (!__run || typeof __run.step !== "function") { throw new Error("createEffect must return { step(dt, elapsed) }."); }',
    "  effect = __run;",
    "} catch (err) {",
    "  initErr = String(err && err.message ? err.message : err).slice(0, 240);",
    "}",
    "self.onmessage = function(ev) {",
    "  const msg = ev.data;",
    "  if (!msg) return;",
    '  if (msg.type === "init") {',
    '    self.postMessage({ type: initErr ? "error" : "ready", error: initErr });',
    "    return;",
    "  }",
    '  if (msg.type === "step") {',
    "    if (initErr || !effect) {",
    '      self.postMessage({ type: "error", error: initErr || "Not initialized" });',
    "      return;",
    "    }",
    "    try {",
    "      const out = effect.step(Number(msg.dt) || 0.016, Number(msg.elapsed) || 0) || {};",
    "      const raw = Array.isArray(out.particles) ? out.particles.slice(0, 1200) : [];",
    "      const particles = raw.map(function(p) {",
    "        return {",
    "          x: Number(p && p.x),",
    "          y: Number(p && p.y),",
    "          size: Number((p && p.size) || 2.4),",
    "          alpha: Number((p && p.alpha) ?? 1),",
    '          color: typeof (p && p.color) === "string" ? p.color : "#38bdf8"',
    "        };",
    "      });",
    '      self.postMessage({ type: "frame", particles: particles, done: Boolean(out.done) });',
    "    } catch (err) {",
    '      self.postMessage({ type: "error", error: String(err && err.message ? err.message : err).slice(0, 240) });',
    "    }",
    "  }",
    "};",
  ].join("\\n");
}

function spawnWorker(src) {
  try {
    const blob = new Blob([src], { type: "text/javascript" });
    workerUrl = URL.createObjectURL(blob);
    return new Worker(workerUrl);
  } catch (err) {
    if (workerUrl) {
      URL.revokeObjectURL(workerUrl);
      workerUrl = null;
    }
    return new Worker("data:text/javascript;base64," + toBase64Utf8(src));
  }
}

window.addEventListener("message", function(ev) {
  if (ev.source !== window.parent) return;
  const msg = ev.data;
  if (!msg || typeof msg.runToken !== "string" || !msg.runToken) return;
  if (msg.type === "init" && lockedToken === null) {
    lockedToken = msg.runToken;
    try {
      const src = buildWorkerSource(msg.pluginCode, msg.width, msg.height);
      worker = spawnWorker(src);
      worker.onmessage = function(wev) {
        const data = wev.data || {};
        window.parent.postMessage({
          runToken: lockedToken,
          type: data.type,
          particles: data.particles,
          done: data.done,
          error: data.error ? String(data.error).slice(0, 240) : null,
        }, "*");
      };
      worker.onerror = function(werr) {
        window.parent.postMessage({
          runToken: lockedToken,
          type: "error",
          error: String(werr && werr.message ? werr.message : "Worker execution error").slice(0, 240),
        }, "*");
      };
      worker.postMessage({ type: "init" });
    } catch (err) {
      window.parent.postMessage({
        runToken: lockedToken,
        type: "error",
        error: String(err && err.message ? err.message : err).slice(0, 240),
      }, "*");
    }
    return;
  }
  if (msg.runToken !== lockedToken) return;
  if (msg.type === "terminate") {
    if (worker) worker.terminate();
    if (workerUrl) URL.revokeObjectURL(workerUrl);
    worker = null;
    workerUrl = null;
    return;
  }
  if (worker && msg.type === "step") {
    worker.postMessage({ type: "step", dt: msg.dt, elapsed: msg.elapsed });
  }
});`;

// Filled with exact base64 SHA-256 of SANDBOX_BOOTSTRAP_SCRIPT (verified by pytest).
export const SANDBOX_BOOTSTRAP_SHA256 = "sha256-hfuoliLQrRwHlUiA8FvDgf/m74Kae/VBwkDpK0aidBA=";

function buildStaticSandboxHtml() {
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src '${SANDBOX_BOOTSTRAP_SHA256}'; worker-src blob: data:; child-src blob: data:; connect-src 'none'; img-src 'none'; style-src 'none'; frame-src 'none'; object-src 'none';">
</head>
<body>
<script>${SANDBOX_BOOTSTRAP_SCRIPT}<\/script>
</body>
</html>`;
}

export class ZeroPrivilegeSandboxRunner {
  constructor({ onFrame, onStatus, onTripped }) {
    this.onFrame = onFrame;
    this.onStatus = onStatus;
    this.onTripped = onTripped || (() => {});
    this._iframe = null;
    this._blobUrl = null;
    this._runToken = null;
    this._raf = null;
    this._watchdog = null;
    this._waiting = false;
    this._elapsed = 0;
    this._lastTs = 0;
    this._boundMessage = (ev) => this._handleMessage(ev);
    window.addEventListener("message", this._boundMessage);
  }

  stop(reason = null) {
    if (this._raf) cancelAnimationFrame(this._raf);
    if (this._watchdog) clearTimeout(this._watchdog);
    this._raf = null;
    this._watchdog = null;
    this._waiting = false;
    const token = this._runToken;
    this._runToken = null;
    if (this._iframe) {
      try {
        if (this._iframe.contentWindow && token) {
          this._iframe.contentWindow.postMessage({ type: "terminate", runToken: token }, "*");
        }
      } catch (_) {}
      this._iframe.remove();
      this._iframe = null;
    }
    if (this._blobUrl) {
      URL.revokeObjectURL(this._blobUrl);
      this._blobUrl = null;
    }
    this.onFrame([]);
    if (reason) {
      this.onStatus(reason);
    }
  }

  launch(pluginCode, { width, height, bypassStaticForWatchdogDemo = false } = {}) {
    this.stop();
    if (!bypassStaticForWatchdogDemo) {
      const scanErrors = staticScanPluginCode(pluginCode);
      if (scanErrors.length) {
        this.onStatus(`Static scan blocked plugin: ${scanErrors.join("; ")}`);
        return { ok: false, errors: scanErrors };
      }
    }

    const bytes = new Uint8Array(12);
    crypto.getRandomValues(bytes);
    const runToken = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    this._runToken = runToken;
    this._elapsed = 0;
    this._waiting = true;

    const html = buildStaticSandboxHtml();
    const blob = new Blob([html], { type: "text/html" });
    this._blobUrl = URL.createObjectURL(blob);

    const iframe = document.createElement("iframe");
    // CRITICAL: sandbox="allow-scripts" WITHOUT allow-same-origin => opaque null origin!
    iframe.setAttribute("sandbox", "allow-scripts");
    iframe.setAttribute("referrerpolicy", "no-referrer");
    iframe.style.display = "none";
    iframe.src = this._blobUrl;
    this._iframe = iframe;

    iframe.addEventListener("load", () => {
      if (this._runToken !== runToken || !iframe.contentWindow) return;
      this._armWatchdog(runToken, "Plugin init exceeded 600 ms watchdog; Worker terminated.", INIT_WATCHDOG_MS);
      iframe.contentWindow.postMessage(
        { type: "init", runToken, pluginCode: String(pluginCode), width: Number(width), height: Number(height) },
        "*"
      );
    });

    document.body.appendChild(iframe);
    this.onStatus("Compiling plugin inside opaque-origin SHA-256-pinned Worker sandbox...");
    return { ok: true, runToken };
  }

  _armWatchdog(runToken, message, timeoutMs = FRAME_WATCHDOG_MS) {
    if (this._watchdog) clearTimeout(this._watchdog);
    this._watchdog = setTimeout(() => {
      if (this._runToken === runToken) {
        this.stop(`WATCHDOG TRIPPED: ${message}`);
        this.onTripped(message);
      }
    }, timeoutMs);
  }

  _handleMessage(ev) {
    if (!this._iframe || ev.source !== this._iframe.contentWindow) return;
    const msg = ev.data;
    if (!msg || msg.runToken !== this._runToken) return;

    if (this._watchdog) {
      clearTimeout(this._watchdog);
      this._watchdog = null;
    }

    if (msg.type === "error") {
      const detail = `Sandbox runtime error (isolated): ${String(msg.error || "").slice(0, 240)}`;
      this.stop(detail);
      this.onTripped(detail);
      return;
    }
    if (msg.type === "ready") {
      this._waiting = false;
      this._lastTs = performance.now();
      this.onStatus("Zero-privilege Worker sandbox compiled OK — rendering live dynamic effect.");
      this._scheduleNextFrame();
      return;
    }
    if (msg.type === "frame") {
      this._waiting = false;
      this.onFrame(msg.particles || []);
      if (msg.done || this._elapsed > 12) {
        this.stop("Dynamic sandbox plugin completed cleanly.");
      } else {
        this._scheduleNextFrame();
      }
    }
  }

  _scheduleNextFrame() {
    const token = this._runToken;
    this._raf = requestAnimationFrame((now) => {
      if (this._runToken !== token || !this._iframe || !this._iframe.contentWindow || this._waiting) return;
      const dt = Math.min(0.05, Math.max(0.008, (now - this._lastTs) / 1000));
      this._lastTs = now;
      this._elapsed += dt;
      this._waiting = true;
      this._armWatchdog(token, "Plugin frame exceeded 120 ms watchdog; Worker killed & safely recovered.", FRAME_WATCHDOG_MS);
      this._iframe.contentWindow.postMessage(
        { type: "step", runToken: token, dt, elapsed: this._elapsed },
        "*"
      );
    });
  }
}

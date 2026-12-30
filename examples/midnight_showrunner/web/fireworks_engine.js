/**
 * Midnight Showrunner 2027 — Photorealistic Hanabi Physics & WebGL2 HDR Engine Driver
 *
 * Drives the GPU WebGL2 HDR Cinema Renderer (`webgl_renderer.js`) with authentic pyrotechnic
 * chemistry, 3D spherical projection, color-shifting Japanese Hanabi double-shells, long-trailing
 * golden Kamuro willows with crackling micro-glitter, crisp aerial calligraphy, and an automatic
 * Spectator Pure-Show choreography engine.
 */

import { CinemaAudioEngine } from "./audio_engine.js";
import { WebGLCinemaRenderer } from "./webgl_renderer.js";

export { CinemaAudioEngine as SoundSynth };

const SAFE_COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;

// Authentic luxury Hanabi color palettes (champagne gold, sakura rose, Kyoto indigo, jade pearl, crimson)
const LUXURY_PALETTES = [
  { primary: ["#f6c453", "#fde68a", "#d97706"], shift: "#fb923c" },
  { primary: ["#ff6b9d", "#fb7185", "#fde68a"], shift: "#f6c453" },
  { primary: ["#60a5fa", "#38bdf8", "#e0f2fe"], shift: "#c084fc" },
  { primary: ["#34d399", "#2dd4bf", "#fef08a"], shift: "#60a5fa" },
  { primary: ["#c084fc", "#f472b6", "#fde68a"], shift: "#38bdf8" },
  { primary: ["#fb7185", "#f43f5e", "#f6c453"], shift: "#fde68a" },
];

export class FireworksCanvas {
  constructor(canvas, sound) {
    this.canvas = canvas;
    this.sound = sound;

    // Create lightweight transparent 2D overlay strictly for crisp floating CJK danmaku & LED banner
    this.overlayCanvas = document.createElement("canvas");
    this.overlayCanvas.className = "overlay-canvas";
    canvas.insertAdjacentElement("afterend", this.overlayCanvas);
    this.overlayCtx = this.overlayCanvas.getContext("2d");

    // Primary GPU WebGL2 HDR Cinema Renderer (with safe fallback detection)
    this.glRenderer = null;
    this.fallbackCtx = null;
    try {
      this.glRenderer = new WebGLCinemaRenderer(canvas);
    } catch (err) {
      console.warn("WebGL2 unavailable, falling back to 2D canvas:", err);
      this.fallbackCtx = canvas.getContext("2d");
    }

    this.rockets = [];
    this.particles = [];
    this.glitterSparks = [];
    this.bloomFlashes = [];
    this.muzzleFlashes = [];
    this.shootingStars = [];
    this.sandboxParticles = [];
    this.danmaku = [];
    this.scheduledTimers = [];
    this.galaTimers = [];
    this.galaActive = false;
    this.windLevel = 2;
    this.shake = 0;
    this.padStates = ["ready", "ready", "ready"];
    this.riverBannerText = "";
    this.spectatorMode = false;
    this._running = false;
    this._lastTime = 0;
    this._nextShootingStarAt = 3.2;
    this._nextAutoShellAt = 4.2;

    this._resize();
    window.addEventListener("resize", () => this._resize());
    this._startLoop();
  }

  get rendererBackend() {
    return this.glRenderer ? "webgl2-hdr" : "canvas2d-fallback";
  }

  _resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = Math.max(360, window.innerWidth);
    this.height = Math.max(360, window.innerHeight);
    this.horizon = Math.floor(this.height * 0.76);

    const pw = Math.floor(this.width * this.dpr);
    const ph = Math.floor(this.height * this.dpr);
    this.overlayCanvas.width = pw;
    this.overlayCanvas.height = ph;
    this.overlayCtx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    if (this.glRenderer) {
      this.glRenderer.resize(this.width, this.height, this.dpr, this.horizon);
    } else if (this.fallbackCtx) {
      this.canvas.width = pw;
      this.canvas.height = ph;
      this.fallbackCtx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    }
  }

  setWindLevel(level) {
    this.windLevel = Math.max(1, Math.min(9, Number(level) || 2));
  }

  setPadState(padIndex, state) {
    if (padIndex >= 0 && padIndex < 3) {
      this.padStates[padIndex] = state;
    }
  }

  setRiverfrontBanner(text) {
    this.riverBannerText = String(text || "").slice(0, 48);
  }

  setSpectatorMode(enabled) {
    this.spectatorMode = Boolean(enabled);
    if (this.spectatorMode) {
      this._nextAutoShellAt = 0;
    }
  }

  spawnDanmaku(text, color = "#fef08a") {
    if (this.spectatorMode) return;
    const safeColor = SAFE_COLOR_RE.test(color) ? color : "#fef08a";
    this.danmaku.push({
      text: String(text || "").slice(0, 32),
      x: this.width + 20,
      y: this.horizon - 32 - Math.random() * (this.height * 0.34),
      speed: 68 + Math.random() * 48,
      color: safeColor,
      alpha: 0.84,
    });
    if (this.danmaku.length > 14) this.danmaku.shift();
  }

  launchAtPixel(clientX, clientY, { shape = null, text = null, padIndex = null } = {}) {
    const xNorm = Math.max(0.08, Math.min(0.92, clientX / this.width));
    const yNorm = Math.max(0.11, Math.min(0.62, clientY / this.height));
    const shapes = ["chrysanthemum", "willow", "crossette", "ring", "palm", "heart", "spiral", "chrysanthemum"];
    const chosen = shape || shapes[Math.floor(Math.random() * shapes.length)];
    const pal = LUXURY_PALETTES[Math.floor(Math.random() * LUXURY_PALETTES.length)];
    this._launchRocket(
      {
        x: xNorm,
        y: yNorm,
        shape: chosen,
        text,
        colors: pal.primary,
        shiftColor: pal.shift,
        particles: chosen === "text" ? 560 : chosen === "willow" ? 300 : 340,
      },
      padIndex
    );
  }

  setSandboxParticles(list) {
    if (!Array.isArray(list)) {
      this.sandboxParticles = [];
      return;
    }
    const clamped = [];
    const maxCount = Math.min(list.length, 1500);
    for (let i = 0; i < maxCount; i++) {
      const p = list[i];
      if (!p || typeof p !== "object") continue;
      const x = Number(p.x);
      const y = Number(p.y);
      const size = Number(p.size ?? 2.4);
      const alpha = Number(p.alpha ?? 1);
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(size) || !Number.isFinite(alpha)) {
        continue;
      }
      const color = typeof p.color === "string" && SAFE_COLOR_RE.test(p.color) ? p.color : "#38bdf8";
      clamped.push({
        x,
        y,
        size: Math.max(1.0, Math.min(8, size)),
        alpha: Math.max(0, Math.min(1, alpha)),
        color,
      });
    }
    this.sandboxParticles = clamped;
  }

  playShowDSL(show, { isMidnight = false, padIndex = 1 } = {}) {
    if (!show || !Array.isArray(show.cues)) return;
    if (isMidnight) {
      this.sound.playMidnightBell();
      this.spawnDanmaku("🔔 2027 新年快乐！！！", "#fde047");
    }
    const droneOnly = show.delivery_mode === "drone_light_only";
    for (const cue of show.cues) {
      const delayMs = Math.max(0, Math.round((Number(cue.time) || 0) * 1000));
      const timer = setTimeout(() => {
        if (droneOnly) {
          this._spawnBurst(
            (Number(cue.x) || 0.5) * this.width,
            (Number(cue.y) || 0.34) * this.height,
            cue,
            true
          );
        } else {
          this._launchRocket(cue, padIndex);
        }
      }, delayMs);
      this.scheduledTimers.push(timer);
    }
  }

  clearScheduled() {
    for (const t of this.scheduledTimers) clearTimeout(t);
    this.scheduledTimers = [];
  }

  stopGala() {
    this.galaActive = false;
    for (const t of this.galaTimers) clearTimeout(t);
    this.galaTimers = [];
    if (this.sound?.setScoreIntensity) {
      this.sound.setScoreIntensity(0.36);
    }
  }

  startGala({
    theme = "newyear",
    greeting = "2027 新年快乐",
    intensity = "grand",
    loop = true,
    durationSec = 0, // e.g. 600 for continuous 10-minute New Year gala!
    rotateThemes = false,
    getPersonalWishes = null,
    onStage = null,
    onPlugin = null,
    onFinish = null,
  } = {}) {
    this.stopGala();
    this.galaActive = true;

    const densityScale = intensity === "carnival" ? 1.2 : intensity === "elegant" ? 0.78 : 1.0;
    const tempoScale = intensity === "carnival" ? 0.88 : intensity === "elegant" ? 1.15 : 1.0;
    const safeGreeting = String(greeting || "2027 新年快乐").trim().slice(0, 16) || "2027 新年快乐";
    const galaEndMs = durationSec > 0 ? Date.now() + durationSec * 1000 : 0;
    const themeOrder = ["newyear", "imperial", "sakura", "cyber"];
    let cycleCount = 0;

    // Hard stop timer when a fixed-duration gala (e.g. 10 minutes) finishes
    if (durationSec > 0) {
      const endTimer = setTimeout(() => {
        if (!this.galaActive) return;
        this.stopGala();
        if (onFinish) onFinish();
      }, durationSec * 1000);
      this.galaTimers.push(endTimer);
    }

    const scheduleAt = (sec, fn) => {
      const id = setTimeout(() => {
        if (!this.galaActive) return;
        fn();
      }, Math.max(0, Math.round(sec * tempoScale * 1000)));
      this.galaTimers.push(id);
    };

    const fire = (sec, cue, padIndex = null) => {
      scheduleAt(sec, () => {
        const scaled = {
          ...cue,
          particles: Math.round((cue.particles || 320) * densityScale),
        };
        this._launchRocket(scaled, padIndex);
      });
    };

    // Palettes per theme
    const themePalettes = {
      newyear: [
        { primary: ["#f6c453", "#fde68a", "#d97706"], shift: "#fb923c" },
        { primary: ["#60a5fa", "#38bdf8", "#fde68a"], shift: "#ff6b9d" },
        { primary: ["#ff6b9d", "#fb7185", "#fde68a"], shift: "#f6c453" },
        { primary: ["#34d399", "#2dd4bf", "#fef08a"], shift: "#60a5fa" },
      ],
      sakura: [
        { primary: ["#ff6b9d", "#fbcfe8", "#fde68a"], shift: "#f472b6" },
        { primary: ["#c084fc", "#f472b6", "#fff1f2"], shift: "#fde68a" },
        { primary: ["#fb7185", "#fda4af", "#fff7ed"], shift: "#c084fc" },
        { primary: ["#fde68a", "#ff6b9d", "#ffffff"], shift: "#f472b6" },
      ],
      imperial: [
        { primary: ["#f6c453", "#fde68a", "#d97706"], shift: "#f59e0b" },
        { primary: ["#fbbf24", "#fff7d6", "#b45309"], shift: "#fb923c" },
        { primary: ["#fde68a", "#f6c453", "#fb7185"], shift: "#f59e0b" },
        { primary: ["#fcd34d", "#fef3c7", "#d97706"], shift: "#fbbf24" },
      ],
      cyber: [
        { primary: ["#38bdf8", "#60a5fa", "#e0f2fe"], shift: "#c084fc" },
        { primary: ["#c084fc", "#a855f7", "#38bdf8"], shift: "#ff6b9d" },
        { primary: ["#34d399", "#22d3ee", "#e0f2fe"], shift: "#60a5fa" },
        { primary: ["#f472b6", "#38bdf8", "#fde68a"], shift: "#c084fc" },
      ],
    };

    const runCycle = () => {
      if (!this.galaActive) return;
      if (galaEndMs && Date.now() >= galaEndMs) {
        this.stopGala();
        if (onFinish) onFinish();
        return;
      }

      const activeTheme = rotateThemes
        ? themeOrder[cycleCount % themeOrder.length]
        : theme;
      const pals = themePalettes[activeTheme] || themePalettes.newyear;
      const p = (idx) => pals[idx % pals.length];

      // Pick a personalized user wish to bloom together with this cycle if any exist!
      const personalList = typeof getPersonalWishes === "function" ? getPersonalWishes() : [];
      const activeWish = personalList.length
        ? personalList[cycleCount % personalList.length]
        : safeGreeting;
      cycleCount += 1;

      const stage = (sec, label, scoreEnergy = 0.65) => {
        scheduleAt(sec, () => {
          if (this.sound?.setScoreTheme) {
            this.sound.setScoreTheme(activeTheme, scoreEnergy);
          }
          if (onStage) onStage(label);
        });
      };

      // Movement 1: Sweeping Waterfront Fan Wave (0s - 5s)
      stage(0.0, "第一乐章 · 序曲三台波浪齐发", 0.64);
      const fanXs = [0.16, 0.32, 0.50, 0.68, 0.84];
      fanXs.forEach((x, idx) => {
        const pal = p(idx);
        fire(
          0.1 + idx * 0.24,
          { x, y: 0.32 - Math.sin((idx / 4) * Math.PI) * 0.10, shape: "chrysanthemum", colors: pal.primary, shiftColor: pal.shift, particles: 300 },
          idx < 2 ? 0 : idx === 2 ? 1 : 2
        );
      });
      fire(1.9, { x: 0.28, y: 0.26, shape: "ring", colors: p(1).primary, shiftColor: p(1).shift, particles: 280 }, 0);
      fire(2.15, { x: 0.72, y: 0.26, shape: "ring", colors: p(2).primary, shiftColor: p(2).shift, particles: 280 }, 2);
      fire(3.2, { x: 0.50, y: 0.22, shape: "chrysanthemum", colors: p(0).primary, shiftColor: p(0).shift, particles: 420 }, 1);
      if (intensity === "carnival") {
        fire(3.4, { x: 0.22, y: 0.30, shape: "crossette", colors: p(3).primary, particles: 240 }, 0);
        fire(3.55, { x: 0.78, y: 0.30, shape: "crossette", colors: p(2).primary, particles: 240 }, 2);
      }

      // Movement 2: Cascading Golden Kamuro Willow Canopy (5.5s - 11.5s)
      stage(5.5, activeTheme === "sakura" ? "第二乐章 · 樱雪垂幕" : activeTheme === "cyber" ? "第二乐章 · 量子星环" : "第二乐章 · 鎏金锦冠垂柳", 0.74);
      const m2Shape = activeTheme === "cyber" ? "crossette" : "willow";
      fire(5.7, { x: 0.24, y: 0.27, shape: m2Shape, colors: p(0).primary, particles: 340 }, 0);
      fire(6.1, { x: 0.76, y: 0.27, shape: m2Shape, colors: p(0).primary, particles: 340 }, 2);
      fire(6.8, { x: 0.50, y: 0.22, shape: "willow", colors: p(1).primary, particles: 380 }, 1);
      fire(8.3, { x: 0.36, y: 0.28, shape: "palm", colors: p(2).primary, particles: 300 }, 0);
      fire(8.6, { x: 0.64, y: 0.28, shape: "palm", colors: p(3).primary, particles: 300 }, 2);
      fire(9.6, { x: 0.50, y: 0.25, shape: "crossette", colors: p(0).primary, particles: 340 }, 1);

      // Movement 3: Romantic Twin Emblems & Personalized Wish Bloom (12.0s - 17.5s)
      stage(12.0, activeTheme === "imperial" ? "第三乐章 · 皇冠星河" : "第三乐章 · 星河双心与流星雨", 0.78);
      const emblemL = activeTheme === "imperial" ? "crown" : activeTheme === "cyber" ? "spiral" : "heart";
      const emblemR = activeTheme === "imperial" ? "lantern" : activeTheme === "cyber" ? "ring" : "heart";
      fire(12.2, { x: 0.33, y: 0.27, shape: emblemL, colors: p(2).primary, particles: 360 }, 0);
      fire(12.6, { x: 0.67, y: 0.27, shape: emblemR, colors: p(1).primary, particles: 360 }, 2);
      fire(13.6, { x: 0.50, y: 0.19, shape: "meteor", colors: p(3).primary, particles: 260 }, 1);
      if (personalList.length) {
        fire(14.5, { x: 0.50, y: 0.26, shape: "text", text: activeWish, colors: p(0).primary, particles: 580 }, 1);
      }
      fire(15.0, { x: 0.22, y: 0.30, shape: "chrysanthemum", colors: p(0).primary, shiftColor: p(2).shift, particles: 320 }, 0);
      fire(15.3, { x: 0.78, y: 0.30, shape: "chrysanthemum", colors: p(1).primary, shiftColor: p(3).shift, particles: 320 }, 2);

      // Movement 4: Live Zero-Privilege Worker Sandbox Special Effects (17.8s - 23.0s)
      stage(17.8, activeTheme === "cyber" ? "第四乐章 · TBC 零权限沙箱双特效热编译" : "第四乐章 · TBC 零权限沙箱引力漩涡", 0.86);
      scheduleAt(18.0, () => {
        if (onPlugin) onPlugin(activeTheme === "sakura" ? "snow" : "vortex");
      });
      fire(18.6, { x: 0.20, y: 0.28, shape: "ring", colors: p(3).primary, particles: 250 }, 0);
      fire(18.9, { x: 0.80, y: 0.28, shape: "ring", colors: p(1).primary, particles: 250 }, 2);
      if (activeTheme === "cyber") {
        scheduleAt(20.6, () => {
          if (onPlugin) onPlugin("snow");
        });
      }
      fire(20.8, { x: 0.50, y: 0.24, shape: "spiral", colors: p(2).primary, particles: 340 }, 1);

      // Movement 5: Grand Greeting & Brocade Finale Barrage (23.6s - 34.0s)
      stage(23.6, `终章 · 盛世齐鸣「${safeGreeting}」`, 1.0);
      if (cycleCount === 1 && durationSec === 0) {
        scheduleAt(23.8, () => this.sound.playMidnightBell());
        fire(24.0, { x: 0.50, y: 0.25, shape: "text", text: "3", colors: ["#fde68a", "#f6c453"], particles: 360 }, 1);
        fire(25.1, { x: 0.50, y: 0.25, shape: "text", text: "2", colors: ["#fde68a", "#ff6b9d"], particles: 360 }, 1);
        fire(26.2, { x: 0.50, y: 0.25, shape: "text", text: "1", colors: ["#fde68a", "#60a5fa"], particles: 360 }, 1);
      } else {
        fire(24.2, { x: 0.28, y: 0.28, shape: "chrysanthemum", colors: p(1).primary, shiftColor: p(0).shift, particles: 340 }, 0);
        fire(24.6, { x: 0.72, y: 0.28, shape: "chrysanthemum", colors: p(2).primary, shiftColor: p(0).shift, particles: 340 }, 2);
        fire(25.6, { x: 0.50, y: 0.22, shape: "willow", colors: p(0).primary, particles: 380 }, 1);
      }
      fire(27.4, { x: 0.50, y: 0.23, shape: "text", text: safeGreeting, colors: p(0).primary, particles: 640 }, 1);

      const finaleCues = [
        [27.7, 0.20, 0.30, "willow", 0, 0],
        [27.85, 0.80, 0.30, "willow", 0, 2],
        [28.4, 0.34, 0.24, "chrysanthemum", 1, 0],
        [28.55, 0.66, 0.24, "chrysanthemum", 2, 2],
        [29.1, 0.50, 0.20, "willow", 0, 1],
        [29.5, 0.18, 0.28, "crossette", 3, 0],
        [29.65, 0.82, 0.28, "crossette", 1, 2],
        [30.2, 0.30, 0.22, "willow", 0, 0],
        [30.3, 0.50, 0.19, "chrysanthemum", 2, 1],
        [30.4, 0.70, 0.22, "willow", 0, 2],
      ];
      for (const [t, fx, fy, shape, palIdx, pad] of finaleCues) {
        const pal = p(palIdx);
        fire(t, { x: fx, y: fy, shape, colors: pal.primary, shiftColor: pal.shift, particles: 340 }, pad);
      }
      if (intensity === "carnival") {
        fire(30.9, { x: 0.24, y: 0.26, shape: "willow", colors: p(0).primary, particles: 380 }, 0);
        fire(31.0, { x: 0.50, y: 0.22, shape: "willow", colors: p(0).primary, particles: 420 }, 1);
        fire(31.1, { x: 0.76, y: 0.26, shape: "willow", colors: p(0).primary, particles: 380 }, 2);
      }

      scheduleAt(35.0, () => {
        const shouldContinue = (durationSec > 0 && Date.now() < galaEndMs) || (durationSec === 0 && loop);
        if (shouldContinue && this.galaActive) {
          runCycle();
        } else {
          this.stopGala();
          if (onFinish) onFinish();
        }
      });
    };

    runCycle();
  }

  _padOriginX(padIndex, targetX) {
    const padXs = [this.width * 0.22, this.width * 0.50, this.width * 0.78];
    if (typeof padIndex === "number" && padIndex >= 0 && padIndex < 3) {
      return padXs[padIndex];
    }
    let best = padXs[1];
    let bestDist = Infinity;
    for (const px of padXs) {
      const d = Math.abs(px - targetX);
      if (d < bestDist) {
        bestDist = d;
        best = px;
      }
    }
    return best;
  }

  _launchRocket(cue, padIndex = null) {
    if (this.rockets.length >= 24) return;
    const targetX = (Number(cue.x) || 0.5) * this.width;
    const targetY = (Number(cue.y) || 0.28) * this.height;
    const startX = this._padOriginX(padIndex, targetX) + (Math.random() - 0.5) * 20;
    const startY = this.horizon - 3;
    const rawColors = Array.isArray(cue.colors)
      ? cue.colors.filter((c) => typeof c === "string" && SAFE_COLOR_RE.test(c))
      : [];
    const rocketColor = rawColors.length ? rawColors[0] : "#f6c453";

    this.muzzleFlashes.push({
      x: startX,
      y: startY,
      color: rocketColor,
      life: 0,
      maxLife: 0.22,
      radius: 36,
    });

    this.rockets.push({
      x: startX,
      y: startY,
      startX,
      startY,
      ctrlX: (startX + targetX) * 0.5 + (Math.random() - 0.5) * 38,
      ctrlY: (startY + targetY) * 0.44,
      targetX,
      targetY,
      t: 0,
      duration: 0.56 + Math.random() * 0.22,
      color: rocketColor,
      wobblePhase: Math.random() * Math.PI * 2,
      trail: [{ x: startX, y: startY }],
      cue,
    });
    this.sound.playLaunch(startX / Math.max(1, this.width));
  }

  _sampleTextPoints(text, maxPoints) {
    const off = document.createElement("canvas");
    off.width = 640;
    off.height = 180;
    const octx = off.getContext("2d");
    const safeText = String(text || "2027").slice(0, 18);
    const fontSize = safeText.length <= 4 ? 116 : safeText.length <= 8 ? 76 : 48;
    octx.fillStyle = "#ffffff";
    octx.textAlign = "center";
    octx.textBaseline = "middle";
    octx.font = `900 ${fontSize}px system-ui, -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif`;
    octx.fillText(safeText, off.width / 2, off.height / 2);

    const img = octx.getImageData(0, 0, off.width, off.height).data;
    const pts = [];
    const step = safeText.length <= 4 ? 4 : 3;
    for (let y = 0; y < off.height; y += step) {
      for (let x = 0; x < off.width; x += step) {
        if (img[(y * off.width + x) * 4 + 3] > 128) {
          pts.push([(x - off.width / 2) / 165, (y - off.height / 2) / 165]);
        }
      }
    }
    if (pts.length > maxPoints) {
      const stride = pts.length / maxPoints;
      const sampled = [];
      for (let i = 0; i < maxPoints; i++) {
        sampled.push(pts[Math.floor(i * stride)]);
      }
      return sampled;
    }
    return pts;
  }

  _shapeVectors(shape, count, cue) {
    const vecs = [];
    const scale = Math.min(1.45, Math.max(0.88, this.width / 1020));
    if (shape === "text") {
      return this._sampleTextPoints(cue.text || "2027", count).map(([dx, dy]) => ({
        vx: dx * 290 * scale,
        vy: dy * 290 * scale,
        hold: true,
        strobe: true,
      }));
    }
    if (shape === "custom_points" && Array.isArray(cue.points) && cue.points.length) {
      return cue.points.slice(0, count).map((pt) => ({
        vx: ((Number(pt[0]) || 0.5) - 0.5) * 320 * scale,
        vy: ((Number(pt[1]) || 0.5) - 0.5) * 320 * scale,
        hold: true,
        strobe: true,
      }));
    }

    const goldenAngle = Math.PI * (3 - Math.sqrt(5));

    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      if (shape === "heart") {
        const x = 16 * Math.pow(Math.sin(a), 3);
        const y = -(13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a));
        const shellScale = (i % 6 === 0 ? 0.62 : 1.0) * 13.0 * scale;
        vecs.push({ vx: x * shellScale, vy: y * shellScale, hold: true, strobe: i % 3 === 0 });
      } else if (shape === "star") {
        const k = i % 10;
        const rBase = k % 2 === 0 ? 225 : 92;
        const a5 = (k / 10) * Math.PI * 2 - Math.PI / 2;
        const nextA5 = (((k + 1) % 10) / 10) * Math.PI * 2 - Math.PI / 2;
        const nextR = (k + 1) % 2 === 0 ? 225 : 92;
        const frac = (i / 10) % 1;
        const vx = (Math.cos(a5) * rBase * (1 - frac) + Math.cos(nextA5) * nextR * frac) * scale;
        const vy = (Math.sin(a5) * rBase * (1 - frac) + Math.sin(nextA5) * nextR * frac) * scale;
        vecs.push({ vx, vy, hold: true, strobe: true });
      } else if (shape === "ring") {
        // Refined Tilted 3D Saturn Ring with crisp negative space + jewel core
        if (i < count * 0.62) {
          const theta = (i / (count * 0.62)) * Math.PI * 2;
          const r = (225 + (Math.random() - 0.5) * 14) * scale;
          const tilt = 0.36;
          const rot = -0.26;
          const rx = Math.cos(theta) * r;
          const ry = Math.sin(theta) * r * tilt;
          vecs.push({
            vx: rx * Math.cos(rot) - ry * Math.sin(rot),
            vy: rx * Math.sin(rot) + ry * Math.cos(rot),
            strobe: i % 3 === 0,
          });
        } else {
          const y3 = 1 - ((i - count * 0.62) / (count * 0.38)) * 2;
          const rad = Math.sqrt(Math.max(0, 1 - y3 * y3));
          const th = goldenAngle * i;
          const sp = 102 * scale;
          vecs.push({ vx: Math.cos(th) * rad * sp, vy: y3 * sp, pistil: true });
        }
      } else if (shape === "spiral") {
        const arm = i % 2;
        const frac = i / count;
        const r = (24 + frac * 240) * scale;
        const theta = frac * Math.PI * 9 + arm * Math.PI;
        vecs.push({ vx: Math.cos(theta) * r, vy: Math.sin(theta) * r, strobe: i % 4 === 0 });
      } else if (shape === "lantern") {
        const layer = (i % 10) / 10;
        const x = Math.cos(a) * (125 * Math.sin(layer * Math.PI) + 22) * scale;
        const y = (layer - 0.5) * 215 * scale;
        vecs.push({ vx: x, vy: y, hold: true, glitter: i % 6 === 0 });
      } else if (shape === "crown") {
        const t = i / count;
        let x, y;
        if (t < 0.28) {
          x = (t / 0.28 - 0.5) * 250 * scale;
          y = 66 * scale;
        } else {
          const p = (t - 0.28) / 0.72;
          x = (p - 0.5) * 250 * scale;
          y = (66 - Math.abs(Math.sin(p * Math.PI * 3)) * 150) * scale;
        }
        vecs.push({ vx: x, vy: y, hold: true, strobe: true });
      } else if (shape === "smiley") {
        if (i < count * 0.62) {
          vecs.push({ vx: Math.cos(a) * 160 * scale, vy: Math.sin(a) * 160 * scale, hold: true });
        } else if (i < count * 0.74) {
          vecs.push({ vx: (-54 + (Math.random() - 0.5) * 12) * scale, vy: (-44 + (Math.random() - 0.5) * 12) * scale, hold: true });
        } else if (i < count * 0.86) {
          vecs.push({ vx: (54 + (Math.random() - 0.5) * 12) * scale, vy: (-44 + (Math.random() - 0.5) * 12) * scale, hold: true });
        } else {
          const sa = 0.22 * Math.PI + Math.random() * 0.56 * Math.PI;
          vecs.push({ vx: Math.cos(sa) * 94 * scale, vy: Math.sin(sa) * 94 * scale, hold: true });
        }
      } else if (shape === "meteor") {
        vecs.push({
          vx: (-155 - Math.random() * 205) * scale,
          vy: (65 + Math.random() * 145) * scale,
          meteor: true,
          glitter: true,
        });
      } else if (shape === "willow") {
        // Authentic Japanese Kamuro Brocade Crown Willow — expansive, long drooping gold filigree!
        const y3 = 1 - (i / Math.max(1, count - 1)) * 2;
        const rad = Math.sqrt(Math.max(0, 1 - y3 * y3));
        const th = goldenAngle * i + (Math.random() - 0.5) * 0.16;
        const sp = (140 + Math.random() * 135) * scale;
        vecs.push({
          vx: Math.cos(th) * rad * sp,
          vy: y3 * sp * 0.90,
          willow: true,
          glitter: true,
        });
      } else if (shape === "crossette") {
        const y3 = 1 - (i / Math.max(1, count - 1)) * 2;
        const rad = Math.sqrt(Math.max(0, 1 - y3 * y3));
        const th = goldenAngle * i;
        const sp = (150 + Math.random() * 105) * scale;
        vecs.push({
          vx: Math.cos(th) * rad * sp,
          vy: y3 * sp,
          split: i % 8 === 0,
          strobe: true,
        });
      } else if (shape === "palm") {
        const branches = 7;
        const branch = (i % branches) * ((Math.PI * 2) / branches) + (Math.random() - 0.5) * 0.10;
        const sp = (55 + (i / count) * 235) * scale;
        vecs.push({ vx: Math.cos(branch) * sp, vy: Math.sin(branch) * sp - 34 * scale, willow: true, glitter: true });
      } else {
        // Authentic Double-Shell Japanese Chrysanthemum (Shin-iri Kiku) with crisp contrasting inner pistil!
        const isPistil = i < count * 0.24;
        const subN = isPistil ? count * 0.24 : count * 0.76;
        const idx = isPistil ? i : i - count * 0.24;
        const y3 = 1 - (idx / Math.max(1, subN - 1)) * 2;
        const rad = Math.sqrt(Math.max(0, 1 - y3 * y3));
        const th = goldenAngle * idx + (Math.random() - 0.5) * 0.12;
        const sp = isPistil
          ? (95 + Math.random() * 24) * scale
          : (215 + Math.random() * 48) * scale;
        vecs.push({
          vx: Math.cos(th) * rad * sp,
          vy: y3 * sp,
          pistil: isPistil,
          strobe: !isPistil && i % 5 === 0,
          glitter: !isPistil && i % 7 === 0,
        });
      }
    }
    return vecs;
  }

  _spawnBurst(cx, cy, cue, droneOnly = false) {
    const colors = Array.isArray(cue.colors) && cue.colors.length
      ? cue.colors.filter((c) => typeof c === "string" && SAFE_COLOR_RE.test(c))
      : ["#f6c453", "#60a5fa", "#ff6b9d"];
    const palette = colors.length ? colors : ["#f6c453", "#60a5fa"];
    const shiftColor = typeof cue.shiftColor === "string" && SAFE_COLOR_RE.test(cue.shiftColor)
      ? cue.shiftColor
      : palette[palette.length - 1];
    const count = Math.max(70, Math.min(820, Number(cue.particles) || 320));
    if (this.particles.length + count > 6500) {
      this.particles.splice(0, Math.max(0, this.particles.length + count - 6500));
    }
    const vecs = this._shapeVectors(cue.shape || "chrysanthemum", count, cue);

    if (!droneOnly) {
      this.sound.playBurst(Math.min(1.5, count / 220), {
        xNorm: cx / Math.max(1, this.width),
        shape: cue.shape || "chrysanthemum",
      });
      this.shake = Math.min(6, this.shake + 2.2);

      // Dynamic explosion point-light drives real-time GPU volumetric cloud & skyline rim lighting!
      this.bloomFlashes.push({
        x: cx,
        y: cy,
        color: palette[0],
        radius: Math.min(this.width, this.height) * 0.44,
        intensity: Math.min(1.35, 0.78 + count / 500),
        life: 0,
        maxLife: 0.95,
      });
      if (this.bloomFlashes.length > 16) this.bloomFlashes.shift();
    }

    for (let i = 0; i < vecs.length; i++) {
      const v = vecs[i];
      const color = v.pistil
        ? palette[(palette.length - 1) % palette.length]
        : palette[i % Math.max(1, palette.length - (palette.length > 2 ? 1 : 0))];
      const sx = v.meteor ? cx + (Math.random() - 0.5) * this.width * 0.72 : cx;
      const sy = v.meteor ? cy + (Math.random() - 0.5) * 90 : cy;
      this.particles.push({
        x: sx,
        y: sy,
        trail: [{ x: sx, y: sy }],
        maxTrail: droneOnly ? 2 : (v.willow ? 22 : v.hold ? 2 : 16),
        vx: v.vx,
        vy: v.vy,
        color,
        shiftColor: (!v.hold && !v.pistil && !v.willow) ? shiftColor : null,
        size: droneOnly ? 2.1 : (v.hold ? 1.85 : v.willow ? 1.75 : v.pistil ? 1.85 : 1.75 + Math.random() * 0.7),
        life: 0,
        maxLife: droneOnly
          ? 3.6
          : (v.hold ? 2.9 : v.willow ? 3.8 : v.pistil ? 1.75 : 2.25 + Math.random() * 0.75),
        drag: droneOnly ? 0.905 : (v.hold ? 0.912 : v.willow ? 0.968 : 0.958),
        gravity: droneOnly ? 3.5 : (v.hold ? 11 : v.willow ? 96 : 54),
        isGlyph: Boolean(v.hold) || droneOnly,
        strobe: droneOnly || Boolean(v.strobe) || Boolean(v.hold),
        strobeOffset: Math.random() * 40,
        glitter: !droneOnly && Boolean(v.glitter),
        split: Boolean(v.split) && !droneOnly,
        hasSplit: false,
      });
    }
  }

  _startLoop() {
    if (this._running) return;
    this._running = true;
    this._lastTime = performance.now();
    const tick = (now) => {
      if (!this._running) return;
      const dt = Math.min(0.05, Math.max(0.004, (now - this._lastTime) / 1000));
      this._lastTime = now;
      const timeSec = now / 1000;
      this._update(dt, timeSec);
      this._draw(timeSec);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  _update(dt, timeSec) {
    this.shake = Math.max(0, this.shake - dt * 18);
    const windPush = this.windLevel >= 6 ? 48 : 3.5;

    // Choreographed ambient symphony in Spectator Pure-Show Mode (or gentle periodic harbor salutes!)
    if (this.spectatorMode && timeSec >= this._nextAutoShellAt) {
      this._nextAutoShellAt = timeSec + 0.85 + Math.random() * 1.15;
      const pad = Math.floor(Math.random() * 3);
      const shapes = ["chrysanthemum", "willow", "crossette", "ring", "palm", "chrysanthemum", "willow"];
      const chosen = shapes[Math.floor(Math.random() * shapes.length)];
      const pal = LUXURY_PALETTES[Math.floor(Math.random() * LUXURY_PALETTES.length)];
      this._launchRocket(
        {
          x: 0.16 + Math.random() * 0.68,
          y: 0.16 + Math.random() * 0.28,
          shape: chosen,
          colors: pal.primary,
          shiftColor: pal.shift,
          particles: chosen === "willow" ? 320 : 360,
        },
        pad
      );
    }

    // Ambient shooting stars
    if (timeSec > this._nextShootingStarAt) {
      this._nextShootingStarAt = timeSec + 4.5 + Math.random() * 6.5;
      this.shootingStars.push({
        x: this.width * (0.18 + Math.random() * 0.68),
        y: this.horizon * (0.06 + Math.random() * 0.24),
        vx: -290 - Math.random() * 180,
        vy: 90 + Math.random() * 85,
        life: 0,
        maxLife: 0.62 + Math.random() * 0.35,
      });
    }
    for (let i = this.shootingStars.length - 1; i >= 0; i--) {
      const st = this.shootingStars[i];
      st.life += dt;
      st.x += st.vx * dt;
      st.y += st.vy * dt;
      if (st.life >= st.maxLife) this.shootingStars.splice(i, 1);
    }

    // Dynamic explosion lights & muzzle flashes
    for (let i = this.bloomFlashes.length - 1; i >= 0; i--) {
      this.bloomFlashes[i].life += dt;
      if (this.bloomFlashes[i].life >= this.bloomFlashes[i].maxLife) {
        this.bloomFlashes.splice(i, 1);
      }
    }
    for (let i = this.muzzleFlashes.length - 1; i >= 0; i--) {
      this.muzzleFlashes[i].life += dt;
      if (this.muzzleFlashes[i].life >= this.muzzleFlashes[i].maxLife) {
        this.muzzleFlashes.splice(i, 1);
      }
    }

    // Rockets
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i];
      r.t += dt / r.duration;
      if (r.t >= 1) {
        this._spawnBurst(r.targetX, r.targetY, r.cue, false);
        this.rockets.splice(i, 1);
      } else {
        const u = 1 - Math.pow(1 - r.t, 2.25);
        const inv = 1 - u;
        const wobble = Math.sin(r.t * 22 + r.wobblePhase) * 3.0 * (1 - r.t);
        const nx = inv * inv * r.startX + 2 * inv * u * r.ctrlX + u * u * r.targetX + wobble;
        const ny = inv * inv * r.startY + 2 * inv * u * r.ctrlY + u * u * r.targetY;
        r.x = nx;
        r.y = ny;
        r.trail.push({ x: nx, y: ny });
        if (r.trail.length > 12) r.trail.shift();

        if (Math.random() < 0.72) {
          this.glitterSparks.push({
            x: nx + (Math.random() - 0.5) * 2.5,
            y: ny + (Math.random() - 0.5) * 2.5,
            vx: (Math.random() - 0.5) * 28 + windPush * 0.22,
            vy: 32 + Math.random() * 44,
            color: Math.random() > 0.3 ? "#fde68a" : r.color,
            size: 1.0 + Math.random() * 0.75,
            life: 0,
            maxLife: 0.34 + Math.random() * 0.24,
          });
        }
      }
    }

    // Firework stars + secondary crossette splits + delicate Kamuro glitter dust
    const newSplits = [];
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.particles.splice(i, 1);
        continue;
      }
      if (p.split && !p.hasSplit && p.life > p.maxLife * 0.42) {
        p.hasSplit = true;
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2 + Math.random() * 0.22;
          const sp = 75 + Math.random() * 45;
          newSplits.push({
            x: p.x,
            y: p.y,
            trail: [{ x: p.x, y: p.y }],
            maxTrail: 8,
            vx: Math.cos(a) * sp,
            vy: Math.sin(a) * sp,
            color: k % 2 === 0 ? "#fde68a" : p.color,
            shiftColor: null,
            size: 1.5,
            life: 0,
            maxLife: 0.95,
            drag: 0.942,
            gravity: 54,
            isGlyph: false,
            strobe: true,
            strobeOffset: k * 5,
            glitter: false,
            split: false,
            hasSplit: true,
          });
        }
      }

      const dragPow = Math.pow(p.drag, dt * 60);
      p.vx = p.vx * dragPow + windPush * dt;
      p.vy = p.vy * dragPow + p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.trail.push({ x: p.x, y: p.y });
      if (p.trail.length > p.maxTrail) p.trail.shift();

      if (p.glitter && p.life > 0.25 && p.life < p.maxLife * 0.88 && Math.random() < 0.24) {
        this.glitterSparks.push({
          x: p.x,
          y: p.y,
          vx: p.vx * 0.12 + (Math.random() - 0.5) * 22,
          vy: p.vy * 0.12 + 16 + Math.random() * 22,
          color: Math.random() > 0.35 ? "#fde68a" : p.color,
          size: 0.85 + Math.random() * 0.75,
          life: 0,
          maxLife: 0.40 + Math.random() * 0.38,
        });
      }
    }
    if (newSplits.length) this.particles.push(...newSplits);
    if (this.particles.length > 6500) this.particles.splice(0, this.particles.length - 6500);

    for (let i = this.glitterSparks.length - 1; i >= 0; i--) {
      const g = this.glitterSparks[i];
      g.life += dt;
      if (g.life >= g.maxLife) {
        this.glitterSparks.splice(i, 1);
        continue;
      }
      g.vx *= 0.96;
      g.vy += 38 * dt;
      g.x += g.vx * dt;
      g.y += g.vy * dt;
    }
    if (this.glitterSparks.length > 2600) {
      this.glitterSparks.splice(0, this.glitterSparks.length - 2600);
    }

    for (let i = this.danmaku.length - 1; i >= 0; i--) {
      const d = this.danmaku[i];
      d.x -= d.speed * dt;
      if (d.x < -360) this.danmaku.splice(i, 1);
    }
  }

  _draw(timeSec) {
    if (this.glRenderer) {
      this.glRenderer.renderFrame({
        timeSec,
        windLevel: this.windLevel,
        rockets: this.rockets,
        particles: this.particles,
        glitterSparks: this.glitterSparks,
        sandboxParticles: this.sandboxParticles,
        shootingStars: this.shootingStars,
        muzzleFlashes: this.muzzleFlashes,
        bloomFlashes: this.bloomFlashes,
        padStates: this.padStates,
      });
    } else if (this.fallbackCtx) {
      this._drawFallback2D();
    }

    // Lightweight transparent 2D overlay for floating crowd danmaku & Act 3 riverfront LED banner
    const octx = this.overlayCtx;
    octx.clearRect(0, 0, this.width, this.height);

    if (this.riverBannerText) {
      octx.save();
      octx.font = '700 14px system-ui, -apple-system, "Segoe UI", "PingFang SC", sans-serif';
      octx.textAlign = "center";
      octx.shadowColor = "rgba(56, 189, 248, 0.85)";
      octx.shadowBlur = 10;
      octx.fillStyle = "#bae6fd";
      octx.fillText(this.riverBannerText, this.width / 2, this.horizon + 24);
      octx.restore();
    }

    if (!this.spectatorMode && this.danmaku.length) {
      octx.save();
      octx.font = '500 13px system-ui, -apple-system, "Segoe UI", "PingFang SC", sans-serif';
      for (const d of this.danmaku) {
        octx.globalAlpha = d.alpha * 0.86;
        octx.shadowColor = "rgba(2, 6, 23, 0.85)";
        octx.shadowBlur = 6;
        octx.fillStyle = d.color;
        octx.fillText(d.text, d.x, d.y);
      }
      octx.restore();
    }
  }

  _drawFallback2D() {
    const ctx = this.fallbackCtx;
    ctx.fillStyle = "#040816";
    ctx.fillRect(0, 0, this.width, this.height);
    for (const p of this.particles) {
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x, p.y, p.size, p.size);
    }
  }
}

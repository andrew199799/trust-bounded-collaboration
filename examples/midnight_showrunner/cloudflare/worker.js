/**
 * Midnight Showrunner 2027 — Cloudflare Edge Worker for 6-char Greeting Card Short Links
 * & Dynamic Per-Friend OpenGraph Cards (/c/<id>).
 *
 * Security & Anti-DoS Guardrails:
 * - Same-origin enforcement on POST /api/card (blocks third-party cross-site spam).
 * - Hard 512-byte raw request body cap + allowlisted enums + control/bidi Unicode stripping.
 * - Per-client hashed-IP rate limit (max 20 creations / 10 minutes) via Cloudflare Edge Cache API.
 * - Content-addressed deterministic short ID (deduplicates repeated saves of identical cards).
 * - 30-day automatic KV TTL (expirationTtl: 2592000) to prevent unbounded KV growth.
 * - HTMLRewriter dynamic OG rewriting + <meta name="tbc-card"> injection (ZERO inline scripts,
 *   preserving strict SHA-256 CSP in _headers).
 */

const VALID_STYLES = new Set(["a", "b", "c", "d"]);
const VALID_THEMES = new Set(["newyear", "sakura", "imperial", "cyber"]);
const VALID_SONGS = new Set(["happy_new_year", "auld_lang_syne", "new_year_carol", "harbor_nocturne"]);
const SHORT_ID_RE = /^[a-z0-9]{6,10}$/;
const CARD_TTL_SEC = 30 * 24 * 3600; // 30 days
const RATE_LIMIT_WINDOW_SEC = 600; // 10 minutes
const RATE_LIMIT_MAX_CREATES = 20;
const BASE36_CHARS = "0123456789abcdefghijklmnopqrstuvwxyz";

function sanitizeText(raw, maxLen) {
  return String(raw || "")
    .replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

function normalizeCard(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return null;
  }
  const style = VALID_STYLES.has(String(input.style || "a").toLowerCase())
    ? String(input.style || "a").toLowerCase()
    : "a";
  const theme = VALID_THEMES.has(String(input.theme || "newyear").toLowerCase())
    ? String(input.theme || "newyear").toLowerCase()
    : "newyear";
  const song = VALID_SONGS.has(String(input.song || "happy_new_year").toLowerCase())
    ? String(input.song || "happy_new_year").toLowerCase()
    : "happy_new_year";
  const to = sanitizeText(input.to, 16);
  const from = sanitizeText(input.from, 16);
  const msg = sanitizeText(input.msg, 60) || "2027 岁岁常欢愉，万事皆胜意！";
  const sky = sanitizeText(input.sky, 12);
  return { style, to, from, msg, sky, theme, song };
}

function encodeCardCompactB64Url(card) {
  const arr = [
    card.style,
    card.to,
    card.from,
    card.msg,
    card.sky,
    card.theme === "newyear" ? "" : card.theme,
    card.song === "happy_new_year" ? "" : card.song,
  ];
  const bytes = new TextEncoder().encode(JSON.stringify(arr));
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function sha256Bytes(text) {
  const buf = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", buf);
  return new Uint8Array(digest);
}

async function deriveShortId(card, salt = "") {
  const payload = JSON.stringify(card) + (salt ? `|${salt}` : "");
  const bytes = await sha256Bytes(`tbc.shortcard.v1\n${payload}`);
  let id = "";
  for (let i = 0; i < 6; i++) {
    id += BASE36_CHARS[bytes[i] % BASE36_CHARS.length];
  }
  return id;
}

async function checkCreateRateLimit(request) {
  const ip = request.headers.get("cf-connecting-ip") || "unknown";
  const bucket = Math.floor(Date.now() / 1000 / RATE_LIMIT_WINDOW_SEC);
  const hashBytes = await sha256Bytes(`rl|${ip}|${bucket}`);
  const keyHex = Array.from(hashBytes.slice(0, 8))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  const cacheUrl = new URL(`https://rate-limit.internal/card-create/${keyHex}`);
  const cache = caches.default;
  const hit = await cache.match(cacheUrl);
  const count = hit ? Number(await hit.text()) || 0 : 0;
  if (count >= RATE_LIMIT_MAX_CREATES) {
    return false;
  }
  const resp = new Response(String(count + 1), {
    headers: { "Cache-Control": `public, max-age=${RATE_LIMIT_WINDOW_SEC}` },
  });
  await cache.put(cacheUrl, resp);
  return true;
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

async function handleCreateShortCard(request, env, url) {
  if (!env.CARDS_KV) {
    return jsonResponse({ error: "short_link_storage_unavailable" }, 503);
  }
  // Same-origin guard blocks third-party cross-origin spam
  const origin = request.headers.get("origin");
  if (origin && origin !== url.origin) {
    return jsonResponse({ error: "cross_origin_forbidden" }, 403);
  }
  const allowed = await checkCreateRateLimit(request);
  if (!allowed) {
    return jsonResponse({ error: "rate_limited", retry_after_sec: RATE_LIMIT_WINDOW_SEC }, 429);
  }

  const rawText = await request.text();
  if (rawText.length === 0 || rawText.length > 512) {
    return jsonResponse({ error: "payload_size_invalid" }, 400);
  }
  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return jsonResponse({ error: "invalid_json" }, 400);
  }

  const card = normalizeCard(parsed);
  if (!card) {
    return jsonResponse({ error: "invalid_card_fields" }, 400);
  }

  const serialized = JSON.stringify(card);
  let id = await deriveShortId(card);
  const existing = await env.CARDS_KV.get(`c:${id}`);
  if (existing && existing !== serialized) {
    // Rare 6-char hash collision with different payload -> salt once
    id = await deriveShortId(card, String(Date.now()));
  }
  if (existing !== serialized) {
    await env.CARDS_KV.put(`c:${id}`, serialized, { expirationTtl: CARD_TTL_SEC });
  }

  return jsonResponse({
    id,
    shortUrl: `${url.origin}/c/${id}`,
    ttlDays: 30,
  }, 201);
}

async function handleRenderShortCard(request, env, url, cardId) {
  if (!SHORT_ID_RE.test(cardId) || !env.CARDS_KV) {
    return Response.redirect(`${url.origin}/`, 302);
  }

  // Edge cache short-card lookups for 1 hour so viral traffic never hammers KV
  const cache = caches.default;
  const cacheKey = new Request(`${url.origin}/c/${cardId}`, { method: "GET" });
  const cachedResp = await cache.match(cacheKey);
  if (cachedResp) {
    return cachedResp;
  }

  const raw = await env.CARDS_KV.get(`c:${cardId}`);
  if (!raw) {
    return Response.redirect(`${url.origin}/`, 302);
  }

  let card;
  try {
    card = normalizeCard(JSON.parse(raw));
  } catch {
    return Response.redirect(`${url.origin}/`, 302);
  }
  if (!card) {
    return Response.redirect(`${url.origin}/`, 302);
  }

  const baseReq = new Request(`${url.origin}/index.html`, { method: "GET" });
  const assetResp = await env.ASSETS.fetch(baseReq);
  if (!assetResp.ok) {
    return Response.redirect(`${url.origin}/#c=${encodeCardCompactB64Url(card)}`, 302);
  }

  const toDisplay = card.to || "挚友";
  const fromDisplay = card.from || "你的朋友";
  const ogTitle = `💌 致 ${toDisplay} · 2027 跨年专属焰火贺卡`;
  const ogDesc = `${card.msg}（来自 ${fromDisplay} · 点击点亮 2027 专属焰火与交响乐）`;
  const ogImage = `${url.origin}/og-card.png`;
  const compactPayload = encodeCardCompactB64Url(card);

  let injectedBase = false;
  const rewritten = new HTMLRewriter()
    .on("head", {
      element(el) {
        if (!injectedBase) {
          injectedBase = true;
          el.prepend('<base href="/" />', { html: true });
          el.append(`<meta name="tbc-card" content="${compactPayload}" />`, { html: true });
        }
      },
    })
    .on("title", {
      element(el) {
        el.setInnerContent(ogTitle);
      },
    })
    .on('meta[property="og:title"]', {
      element(el) {
        el.setAttribute("content", ogTitle);
      },
    })
    .on('meta[property="og:description"]', {
      element(el) {
        el.setAttribute("content", ogDesc);
      },
    })
    .on('meta[property="og:image"]', {
      element(el) {
        el.setAttribute("content", ogImage);
      },
    })
    .on('meta[property="og:url"]', {
      element(el) {
        el.setAttribute("content", `${url.origin}/c/${cardId}`);
      },
    })
    .on('meta[name="twitter:title"]', {
      element(el) {
        el.setAttribute("content", ogTitle);
      },
    })
    .on('meta[name="twitter:description"]', {
      element(el) {
        el.setAttribute("content", ogDesc);
      },
    })
    .on('meta[name="twitter:image"]', {
      element(el) {
        el.setAttribute("content", ogImage);
      },
    })
    .transform(assetResp);

  const outHeaders = new Headers(rewritten.headers);
  outHeaders.set("Cache-Control", "public, max-age=3600");
  outHeaders.set("Content-Type", "text/html; charset=utf-8");
  const finalResp = new Response(rewritten.body, {
    status: 200,
    headers: outHeaders,
  });

  await cache.put(cacheKey, finalResp.clone());
  return finalResp;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/card" && request.method === "POST") {
      return handleCreateShortCard(request, env, url);
    }

    if (url.pathname.startsWith("/c/") && (request.method === "GET" || request.method === "HEAD")) {
      const cardId = url.pathname.slice(3).replace(/\/+$/, "");
      return handleRenderShortCard(request, env, url, cardId);
    }

    // All normal static assets (/, /app.js, /styles.css, /og-card.png, etc.)
    return env.ASSETS.fetch(request);
  },
};

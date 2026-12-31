// High-resolution 1080x1620 PNG Greeting Card Poster Renderer with embedded scannable QR code.
// Zero third-party libraries; renders all 4 skins (a/b/c/d) cleanly offline in browser Canvas 2D.

import { encodeQrMatrix } from "./qr_encoder.js";

function roundRectPath(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function wrapTextLines(ctx, text, maxWidth, maxLines = 4) {
  const chars = Array.from(String(text || ""));
  const lines = [];
  let current = "";
  for (const ch of chars) {
    const test = current + ch;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = ch;
      if (lines.length >= maxLines) break;
    } else {
      current = test;
    }
  }
  if (current && lines.length < maxLines) lines.push(current);
  return lines;
}

function drawFireworkBurst(ctx, cx, cy, radius, primaryColor, secondaryColor, rays = 34) {
  const glow = ctx.createRadialGradient(cx, cy, 4, cx, cy, radius * 1.15);
  glow.addColorStop(0, "rgba(255, 251, 235, 0.55)");
  glow.addColorStop(0.28, primaryColor);
  glow.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.save();
  ctx.globalAlpha = 0.42;
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 1.15, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.lineCap = "round";
  for (let i = 0; i < rays; i++) {
    const angle = (i / rays) * Math.PI * 2 + (i % 3) * 0.04;
    const len = radius * (i % 2 === 0 ? 1.0 : 0.72);
    const x1 = cx + Math.cos(angle) * (radius * 0.16);
    const y1 = cy + Math.sin(angle) * (radius * 0.16);
    const x2 = cx + Math.cos(angle) * len;
    const y2 = cy + Math.sin(angle) * len + len * 0.12;
    const g = ctx.createLinearGradient(x1, y1, x2, y2);
    g.addColorStop(0, "rgba(255,255,255,0.12)");
    g.addColorStop(0.7, i % 3 === 0 ? secondaryColor : primaryColor);
    g.addColorStop(1, "#fffbeb");
    ctx.strokeStyle = g;
    ctx.lineWidth = i % 2 === 0 ? 3.2 : 2.0;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.quadraticCurveTo((x1 + x2) / 2, (y1 + y2) / 2 - 12, x2, y2);
    ctx.stroke();

    ctx.fillStyle = "#fffbeb";
    ctx.beginPath();
    ctx.arc(x2, y2, i % 2 === 0 ? 2.6 : 1.8, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawNightBackdrop(ctx, w, h, theme) {
  const skyGrad = ctx.createLinearGradient(0, 0, 0, h);
  if (theme === "sakura") {
    skyGrad.addColorStop(0, "#090518");
    skyGrad.addColorStop(0.5, "#190f32");
    skyGrad.addColorStop(0.78, "#100c24");
    skyGrad.addColorStop(1, "#040610");
  } else if (theme === "imperial") {
    skyGrad.addColorStop(0, "#0b0612");
    skyGrad.addColorStop(0.5, "#1f1224");
    skyGrad.addColorStop(0.78, "#120c1c");
    skyGrad.addColorStop(1, "#04050c");
  } else if (theme === "cyber") {
    skyGrad.addColorStop(0, "#030716");
    skyGrad.addColorStop(0.5, "#0a1c3b");
    skyGrad.addColorStop(0.78, "#08122b");
    skyGrad.addColorStop(1, "#02050d");
  } else {
    skyGrad.addColorStop(0, "#030716");
    skyGrad.addColorStop(0.52, "#0b1738");
    skyGrad.addColorStop(0.78, "#071024");
    skyGrad.addColorStop(1, "#02050f");
  }
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, w, h);

  // Crisp stars (deterministic pseudo-random positions)
  ctx.fillStyle = "#fef9c3";
  for (let i = 0; i < 110; i++) {
    const sx = ((i * 197 + 43) % 1060) + 10;
    const sy = ((i * 313 + 71) % 1120) + 20;
    const sr = (i % 5 === 0 ? 2.3 : i % 3 === 0 ? 1.5 : 1.0);
    ctx.globalAlpha = 0.28 + (i % 7) * 0.09;
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Crescent moon
  ctx.save();
  ctx.fillStyle = "#fef3c7";
  ctx.shadowColor = "rgba(253, 230, 138, 0.5)";
  ctx.shadowBlur = 24;
  ctx.beginPath();
  ctx.arc(915, 165, 36, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = "#060e26";
  ctx.beginPath();
  ctx.arc(931, 157, 33, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Signature firework blooms behind the card
  const palettes = {
    newyear: [["#f6c453", "#fde68a"], ["#ff6b9d", "#60a5fa"], ["#38bdf8", "#fde68a"]],
    sakura: [["#ff6b9d", "#fbcfe8"], ["#c084fc", "#fde68a"], ["#fda4af", "#fff1f2"]],
    imperial: [["#f6c453", "#fde68a"], ["#fbbf24", "#fb7185"], ["#fde68a", "#f59e0b"]],
    cyber: [["#38bdf8", "#c084fc"], ["#34d399", "#60a5fa"], ["#f472b6", "#38bdf8"]],
  };
  const pal = palettes[theme] || palettes.newyear;
  drawFireworkBurst(ctx, 215, 235, 175, pal[0][0], pal[0][1], 36);
  drawFireworkBurst(ctx, 845, 290, 155, pal[1][0], pal[1][1], 32);
  drawFireworkBurst(ctx, 540, 155, 118, pal[2][0], pal[2][1], 28);

  // Waterfront skyline silhouette & river glow at the bottom
  const horizonY = h - 355;
  ctx.fillStyle = "#070f23";
  const towers = [
    [60, 115, 58], [135, 165, 68], [220, 130, 56], [300, 195, 74],
    [395, 150, 62], [478, 255, 42], [538, 175, 76], [635, 215, 64],
    [720, 145, 70], [810, 180, 60], [890, 135, 74], [975, 155, 64],
  ];
  for (const [tx, th, tw] of towers) {
    ctx.fillRect(tx, horizonY - th, tw, th);
    // Warm lit windows
    ctx.fillStyle = "rgba(253, 230, 138, 0.24)";
    for (let wy = horizonY - th + 16; wy < horizonY - 12; wy += 18) {
      for (let wx = tx + 10; wx < tx + tw - 10; wx += 14) {
        if (((wx + wy) % 3) !== 0) ctx.fillRect(wx, wy, 5, 7);
      }
    }
    ctx.fillStyle = "#070f23";
  }
  // Slender needle spire
  ctx.strokeStyle = "#fde68a";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(499, horizonY - 255);
  ctx.lineTo(499, horizonY - 315);
  ctx.stroke();

  // Dark river + reflections
  const riverGrad = ctx.createLinearGradient(0, horizonY, 0, h);
  riverGrad.addColorStop(0, "#050b1d");
  riverGrad.addColorStop(1, "#02040c");
  ctx.fillStyle = riverGrad;
  ctx.fillRect(0, horizonY, w, h - horizonY);
  for (let i = 0; i < 42; i++) {
    const rx = ((i * 173 + 30) % 940) + 40;
    const ry = horizonY + 14 + (i * 8);
    const rw = 48 + (i % 5) * 28;
    ctx.fillStyle = i % 3 === 0 ? "rgba(253, 230, 138, 0.18)" : i % 2 === 0 ? "rgba(125, 211, 252, 0.14)" : "rgba(244, 114, 182, 0.14)";
    ctx.fillRect(rx, ry, rw, 3);
  }
}

function drawQrCode(ctx, text, x, y, boxSize) {
  const { size, modules } = encodeQrMatrix(text);
  const quiet = 3;
  const total = size + quiet * 2;
  const cell = boxSize / total;

  // Crisp white rounded card frame
  ctx.save();
  roundRectPath(ctx, x, y, boxSize, boxSize, 20);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.fillStyle = "#070b18";
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (modules[r][c]) {
        const px = Math.floor(x + (c + quiet) * cell);
        const py = Math.floor(y + (r + quiet) * cell);
        const pw = Math.ceil(cell + 0.35);
        ctx.fillRect(px, py, pw, pw);
      }
    }
  }
  ctx.restore();
}

export async function renderGreetingCardPosterDataUrl(card, shareUrl, passCode = "2027") {
  const W = 1080;
  const H = 1620;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");

  drawNightBackdrop(ctx, W, H, card.theme || "newyear");

  const toDisplay = card.to || "挚友";
  const fromDisplay = card.from || "你的朋友";
  const msg = card.msg || "2027 岁岁常欢愉，万事皆胜意！";
  const style = card.style || "a";

  // Main Card Geometry
  const cx = 92;
  const cy = 260;
  const cw = W - cx * 2; // 896px
  const ch = 870;

  ctx.save();
  roundRectPath(ctx, cx, cy, cw, ch, 46);
  if (style === "b") {
    const g = ctx.createLinearGradient(cx, cy, cx + cw, cy + ch);
    g.addColorStop(0, "#741227");
    g.addColorStop(0.55, "#4d0919");
    g.addColorStop(1, "#2f0510");
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = "rgba(253, 224, 71, 0.72)";
    ctx.stroke();

    // V-shaped envelope flap
    ctx.save();
    ctx.clip();
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + cw, cy);
    ctx.lineTo(W / 2, cy + 178);
    ctx.closePath();
    const fg = ctx.createLinearGradient(0, cy, 0, cy + 178);
    fg.addColorStop(0, "rgba(136, 19, 55, 0.96)");
    fg.addColorStop(1, "rgba(88, 10, 32, 0.88)");
    ctx.fillStyle = fg;
    ctx.fill();
    ctx.strokeStyle = "rgba(253, 230, 138, 0.45)";
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.restore();

    // Golden Wax Seal
    ctx.save();
    const sg = ctx.createRadialGradient(W / 2 - 18, cy + 150, 8, W / 2, cy + 168, 74);
    sg.addColorStop(0, "#fef08a");
    sg.addColorStop(0.48, "#eab308");
    sg.addColorStop(1, "#b45309");
    ctx.shadowColor = "rgba(245, 158, 11, 0.65)";
    ctx.shadowBlur = 32;
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.arc(W / 2, cy + 168, 74, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = "rgba(255, 251, 235, 0.78)";
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#450a0a";
    ctx.textAlign = "center";
    ctx.font = '800 26px system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText("2027", W / 2, cy + 156);
    ctx.font = '900 36px system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText("启封", W / 2, cy + 200);
    ctx.restore();
  } else if (style === "c") {
    ctx.fillStyle = "rgba(11, 17, 32, 0.90)";
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = "rgba(226, 200, 145, 0.6)";
    ctx.stroke();
    // Double inner oriental border
    roundRectPath(ctx, cx + 26, cy + 26, cw - 52, ch - 52, 28);
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = "rgba(226, 200, 145, 0.32)";
    ctx.stroke();
  } else if (style === "d") {
    const g = ctx.createLinearGradient(cx, cy, cx + cw, cy + ch);
    g.addColorStop(0, "rgba(15, 22, 42, 0.94)");
    g.addColorStop(1, "rgba(6, 9, 20, 0.98)");
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = "rgba(250, 204, 21, 0.72)";
    ctx.stroke();
  } else {
    // Skin A: Cinema Glass Gold
    const g = ctx.createLinearGradient(cx, cy, cx + cw, cy + ch);
    g.addColorStop(0, "rgba(12, 22, 48, 0.76)");
    g.addColorStop(1, "rgba(6, 10, 24, 0.88)");
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = "rgba(253, 230, 138, 0.6)";
    ctx.stroke();
  }
  ctx.restore();

  // Render Card Typography per Skin
  const fontSans = 'system-ui, -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
  const fontMono = 'ui-monospace, SFMono-Regular, Consolas, monospace';

  if (style === "a") {
    ctx.textAlign = "center";
    // Pill badge
    roundRectPath(ctx, W / 2 - 260, cy + 72, 520, 54, 27);
    ctx.fillStyle = "rgba(245, 158, 11, 0.18)";
    ctx.fill();
    ctx.strokeStyle = "rgba(253, 230, 138, 0.45)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = "#fde68a";
    ctx.font = `600 26px ${fontSans}`;
    ctx.fillText(`✨ 来自 ${fromDisplay} 的 2027 焰火贺卡`, W / 2, cy + 109);

    // Monumental 2027 gold gradient
    const yg = ctx.createLinearGradient(0, cy + 165, 0, cy + 315);
    yg.addColorStop(0, "#fffbeb");
    yg.addColorStop(0.55, "#fde68a");
    yg.addColorStop(1, "#f59e0b");
    ctx.fillStyle = yg;
    ctx.font = `900 144px ${fontSans}`;
    ctx.fillText("2027", W / 2, cy + 296);

    ctx.fillStyle = "#fef3c7";
    ctx.font = `700 46px ${fontSans}`;
    ctx.fillText(`致 ${toDisplay}`, W / 2, cy + 392);

    ctx.fillStyle = "#f8fafc";
    ctx.font = `500 40px ${fontSans}`;
    const lines = wrapTextLines(ctx, `“${msg}”`, cw - 130, 4);
    lines.forEach((ln, idx) => ctx.fillText(ln, W / 2, cy + 492 + idx * 66));

    ctx.fillStyle = "rgba(203, 213, 225, 0.72)";
    ctx.font = `500 24px ${fontSans}`;
    ctx.fillText("TBC · 人负责意义，AI 构建秩序", W / 2, cy + ch - 56);
  } else if (style === "b") {
    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(254, 240, 138, 0.88)";
    ctx.font = `600 28px ${fontSans}`;
    ctx.fillText("二 〇 二 七 · 新 春 焰 火 函", W / 2, cy + 305);

    ctx.fillStyle = "#fef3c7";
    ctx.font = `800 50px ${fontSans}`;
    ctx.fillText(`敬启：${toDisplay}`, W / 2, cy + 388);

    roundRectPath(ctx, cx + 68, cy + 432, cw - 136, 250, 26);
    ctx.fillStyle = "rgba(0, 0, 0, 0.25)";
    ctx.fill();
    ctx.strokeStyle = "rgba(253, 230, 138, 0.28)";
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.fillStyle = "#fff1f2";
    ctx.font = `500 38px ${fontSans}`;
    const lines = wrapTextLines(ctx, msg, cw - 200, 3);
    const startY = cy + 545 - ((lines.length - 1) * 30);
    lines.forEach((ln, idx) => ctx.fillText(ln, W / 2, startY + idx * 62));

    ctx.textAlign = "right";
    ctx.fillStyle = "#fde68a";
    ctx.font = `600 30px ${fontSans}`;
    ctx.fillText(`—— ${fromDisplay} 敬贺`, cx + cw - 76, cy + 748);

    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(254, 205, 211, 0.65)";
    ctx.font = `500 22px ${fontSans}`;
    ctx.fillText("TBC · 人负责意义，AI 构建秩序", W / 2, cy + ch - 46);
  } else if (style === "c") {
    ctx.textAlign = "left";
    ctx.fillStyle = "rgba(253, 230, 138, 0.85)";
    ctx.font = `600 30px ${fontSans}`;
    ctx.fillText("岁 启 · 2 0 2 7", cx + 76, cy + 120);

    // Crimson square seal stamp
    roundRectPath(ctx, cx + cw - 150, cy + 76, 74, 74, 12);
    ctx.fillStyle = "#9f1239";
    ctx.fill();
    ctx.strokeStyle = "rgba(254, 205, 211, 0.55)";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.textAlign = "center";
    ctx.fillStyle = "#fff1f2";
    ctx.font = `800 30px ${fontSans}`;
    ctx.fillText("新岁", cx + cw - 113, cy + 124);

    // Divider line top
    ctx.strokeStyle = "rgba(226, 200, 145, 0.25)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx + 76, cy + 188);
    ctx.lineTo(cx + cw - 76, cy + 188);
    ctx.stroke();

    ctx.textAlign = "left";
    ctx.fillStyle = "#fde68a";
    ctx.font = `600 38px ${fontSans}`;
    ctx.fillText(`致 ${toDisplay} 见字如晤：`, cx + 76, cy + 266);

    ctx.fillStyle = "#f8fafc";
    ctx.font = `500 44px ${fontSans}`;
    const lines = wrapTextLines(ctx, msg, cw - 152, 4);
    lines.forEach((ln, idx) => ctx.fillText(ln, cx + 76, cy + 362 + idx * 78));

    ctx.textAlign = "right";
    ctx.fillStyle = "#94a3b8";
    ctx.font = `500 30px ${fontSans}`;
    ctx.fillText(`${fromDisplay} · 寄于江畔星夜`, cx + cw - 76, cy + 716);

    ctx.beginPath();
    ctx.moveTo(cx + 76, cy + 754);
    ctx.lineTo(cx + cw - 76, cy + 754);
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(226, 200, 145, 0.72)";
    ctx.font = `500 24px ${fontSans}`;
    ctx.fillText("TBC · 人负责意义，AI 构建秩序", W / 2, cy + 812);
  } else {
    // Skin D: Black-Gold VIP Gala Ticket
    ctx.textAlign = "left";
    roundRectPath(ctx, cx + 64, cy + 68, 260, 52, 26);
    const bg = ctx.createLinearGradient(cx + 64, 0, cx + 324, 0);
    bg.addColorStop(0, "#fde68a");
    bg.addColorStop(1, "#f59e0b");
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.fillStyle = "#050816";
    ctx.font = `900 24px ${fontSans}`;
    ctx.textAlign = "center";
    ctx.fillText("VIP PASS · 2027", cx + 194, cy + 103);

    ctx.textAlign = "right";
    ctx.fillStyle = "#7dd3fc";
    ctx.font = `700 26px ${fontMono}`;
    ctx.fillText(`TBC-PASS #${passCode}`, cx + cw - 64, cy + 103);

    ctx.textAlign = "left";
    ctx.fillStyle = "#94a3b8";
    ctx.font = `600 26px ${fontSans}`;
    ctx.fillText("2027 跨年江畔焰火盛典 · 专属纯享席位", cx + 64, cy + 186);

    ctx.fillStyle = "#fef3c7";
    ctx.font = `800 54px ${fontSans}`;
    ctx.fillText(`贵宾：${toDisplay}`, cx + 64, cy + 264);

    roundRectPath(ctx, cx + 64, cy + 308, cw - 128, 236, 24);
    ctx.fillStyle = "rgba(15, 23, 42, 0.78)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.12)";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = "#f8fafc";
    ctx.font = `500 38px ${fontSans}`;
    const lines = wrapTextLines(ctx, `“${msg}”`, cw - 196, 3);
    lines.forEach((ln, idx) => ctx.fillText(ln, cx + 98, cy + 390 + idx * 62));

    // Ticket dashed tear divider + side notches
    const divY = cy + 610;
    ctx.save();
    ctx.setLineDash([14, 12]);
    ctx.strokeStyle = "rgba(253, 230, 138, 0.45)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx + 28, divY);
    ctx.lineTo(cx + cw - 28, divY);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = "#060e24";
    ctx.beginPath();
    ctx.arc(cx, divY, 26, 0, Math.PI * 2);
    ctx.arc(cx + cw, divY, 26, 0, Math.PI * 2);
    ctx.fill();

    ctx.textAlign = "left";
    ctx.fillStyle = "#94a3b8";
    ctx.font = `500 24px ${fontSans}`;
    ctx.fillText("赠票人", cx + 68, cy + 682);
    ctx.fillText("观演模式", W / 2 + 24, cy + 682);

    ctx.fillStyle = "#fde68a";
    ctx.font = `700 34px ${fontSans}`;
    ctx.fillText(fromDisplay, cx + 68, cy + 732);
    ctx.fillStyle = "#4ade80";
    ctx.fillText("纯享五乐章大秀", W / 2 + 24, cy + 732);

    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(148, 163, 184, 0.78)";
    ctx.font = `500 22px ${fontSans}`;
    ctx.fillText("TBC · 人负责意义，AI 构建秩序", W / 2, cy + ch - 46);
  }

  // Bottom Scannable QR Strip (Glassy floating card over the waterfront reflections)
  const qx = 92;
  const qy = 1178;
  const qw = W - qx * 2;
  const qh = 342;
  roundRectPath(ctx, qx, qy, qw, qh, 34);
  ctx.fillStyle = "rgba(6, 12, 28, 0.84)";
  ctx.fill();
  ctx.strokeStyle = "rgba(253, 230, 138, 0.36)";
  ctx.lineWidth = 2;
  ctx.stroke();

  // Render crisp QR code on the right
  const qrSize = 266;
  drawQrCode(ctx, shareUrl, qx + qw - qrSize - 38, qy + (qh - qrSize) / 2, qrSize);

  // Left call-to-action instructions
  ctx.textAlign = "left";
  ctx.fillStyle = "#fde68a";
  ctx.font = `800 38px ${fontSans}`;
  ctx.fillText("长按识别二维码", qx + 48, qy + 112);

  ctx.fillStyle = "#f8fafc";
  ctx.font = `600 30px ${fontSans}`;
  ctx.fillText("点亮你的 2027 专属焰火", qx + 48, qy + 166);

  ctx.fillStyle = "rgba(203, 213, 225, 0.82)";
  ctx.font = `500 23px ${fontSans}`;
  ctx.fillText("打开直入纯享夜空 · 含《新年好》交响配乐", qx + 48, qy + 224);

  const displayShort = shareUrl.length <= 42 ? shareUrl : `${shareUrl.slice(0, 39)}…`;
  ctx.fillStyle = "#7dd3fc";
  ctx.font = `500 21px ${fontMono}`;
  ctx.fillText(displayShort, qx + 48, qy + 278);

  return canvas.toDataURL("image/png");
}

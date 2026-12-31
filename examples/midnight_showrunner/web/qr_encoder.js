// Zero-dependency QR Code Model 2 Byte-Mode Encoder (Versions 1..10, ECC Level M).
// Produces an exact N x N boolean module matrix compliant with ISO/IEC 18004.

// Standard ECC Level M parameters per version (1..10):
// [totalCodewords, ecCodewordsPerBlock, group1Blocks, group1DataCW, group2Blocks, group2DataCW]
const VERSION_EC_M = [
  null,
  [26, 10, 1, 16, 0, 0],     // v1 (21x21, max 14 bytes)
  [44, 16, 1, 28, 0, 0],     // v2 (25x25, max 26 bytes)
  [70, 26, 1, 44, 0, 0],     // v3 (29x29, max 42 bytes)
  [100, 18, 2, 32, 0, 0],    // v4 (33x33, max 62 bytes)
  [134, 24, 2, 43, 0, 0],    // v5 (37x37, max 84 bytes)
  [172, 16, 4, 27, 0, 0],    // v6 (41x41, max 106 bytes)
  [196, 18, 4, 31, 0, 0],    // v7 (45x45, max 122 bytes)
  [242, 22, 2, 38, 2, 39],   // v8 (49x49, max 152 bytes)
  [292, 22, 3, 36, 2, 37],   // v9 (53x53, max 180 bytes)
  [346, 26, 4, 43, 1, 44],   // v10 (57x57, max 213 bytes)
];

// Alignment pattern center coordinates per version (1..10)
const ALIGN_POS = [
  null,
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50],
];

// Version information bitstrings for versions 7..10 (18 bits, Golay(18,6))
const VERSION_BITS = {
  7: 0x07c94,
  8: 0x085bc,
  9: 0x09a99,
  10: 0x0a4d3,
};

// Precomputed format information bits for ECC Level M (00) + Masks 0..7 (masked with 0x5412)
const FORMAT_BITS_M = [
  0x5412, 0x5125, 0x5e7c, 0x5b4b,
  0x45f9, 0x40ce, 0x4f97, 0x4aa0,
];

// GF(256) with primitive polynomial 0x11d
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsRemainder(data, ecCount) {
  const gen = rsGeneratorPoly(ecCount);
  const rem = new Uint8Array(ecCount);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ rem[0];
    for (let j = 0; j < ecCount - 1; j++) {
      rem[j] = rem[j + 1] ^ gfMul(gen[j + 1], factor);
    }
    rem[ecCount - 1] = gfMul(gen[ecCount], factor);
  }
  return rem;
}

function chooseVersion(byteLen) {
  for (let v = 1; v < VERSION_EC_M.length; v++) {
    const [, , g1b, g1d, g2b, g2d] = VERSION_EC_M[v];
    const totalDataBytes = g1b * g1d + g2b * g2d;
    const countBits = v <= 9 ? 8 : 16;
    const headerBits = 4 + countBits;
    const capacity = Math.floor((totalDataBytes * 8 - headerBits) / 8);
    if (byteLen <= capacity) return v;
  }
  return -1;
}

function buildCodewords(bytes, version) {
  const [, ecPerBlock, g1b, g1d, g2b, g2d] = VERSION_EC_M[version];
  const totalDataBytes = g1b * g1d + g2b * g2d;
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
  };

  // Mode indicator 0100 (Byte mode) + character count
  pushBits(0b0100, 4);
  pushBits(bytes.length, version <= 9 ? 8 : 16);
  for (let i = 0; i < bytes.length; i++) pushBits(bytes[i], 8);

  // Terminator (up to 4 zero bits) + byte align
  const maxBits = totalDataBytes * 8;
  const term = Math.min(4, maxBits - bits.length);
  for (let i = 0; i < term; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const data = new Uint8Array(totalDataBytes);
  let byteIdx = 0;
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
    data[byteIdx++] = b;
  }
  const padBytes = [0xec, 0x11];
  let padToggle = 0;
  while (byteIdx < totalDataBytes) {
    data[byteIdx++] = padBytes[padToggle];
    padToggle ^= 1;
  }

  // Split into RS blocks & compute EC codewords
  const dataBlocks = [];
  const ecBlocks = [];
  let offset = 0;
  for (let i = 0; i < g1b; i++) {
    const blk = data.subarray(offset, offset + g1d);
    dataBlocks.push(blk);
    ecBlocks.push(rsRemainder(blk, ecPerBlock));
    offset += g1d;
  }
  for (let i = 0; i < g2b; i++) {
    const blk = data.subarray(offset, offset + g2d);
    dataBlocks.push(blk);
    ecBlocks.push(rsRemainder(blk, ecPerBlock));
    offset += g2d;
  }

  // Interleave data codewords, then EC codewords
  const out = [];
  const maxDataLen = Math.max(g1d, g2d);
  for (let i = 0; i < maxDataLen; i++) {
    for (const blk of dataBlocks) {
      if (i < blk.length) out.push(blk[i]);
    }
  }
  for (let i = 0; i < ecPerBlock; i++) {
    for (const blk of ecBlocks) out.push(blk[i]);
  }
  return out;
}

function makeEmptyMatrix(size) {
  return Array.from({ length: size }, () => new Uint8Array(size));
}

function setFunctionModule(mat, isFunc, r, c, val) {
  mat[r][c] = val ? 1 : 0;
  isFunc[r][c] = 1;
}

function drawFinder(mat, isFunc, top, left) {
  const size = mat.length;
  for (let dr = -1; dr <= 7; dr++) {
    for (let dc = -1; dc <= 7; dc++) {
      const r = top + dr;
      const c = left + dc;
      if (r < 0 || r >= size || c < 0 || c >= size) continue;
      const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
      const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
      const inCore = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
      setFunctionModule(mat, isFunc, r, c, inOuter && (onBorder || inCore));
    }
  }
}

function drawAlignment(mat, isFunc, cr, cc) {
  for (let dr = -2; dr <= 2; dr++) {
    for (let dc = -2; dc <= 2; dc++) {
      const dist = Math.max(Math.abs(dr), Math.abs(dc));
      setFunctionModule(mat, isFunc, cr + dr, cc + dc, dist !== 1);
    }
  }
}

function drawFormatBits(mat, isFunc, maskId) {
  const size = mat.length;
  const bits = FORMAT_BITS_M[maskId];
  // Top-left around finder
  for (let i = 0; i <= 5; i++) setFunctionModule(mat, isFunc, 8, i, (bits >>> (14 - i)) & 1);
  setFunctionModule(mat, isFunc, 8, 7, (bits >>> 8) & 1);
  setFunctionModule(mat, isFunc, 8, 8, (bits >>> 7) & 1);
  setFunctionModule(mat, isFunc, 7, 8, (bits >>> 6) & 1);
  for (let i = 9; i < 15; i++) setFunctionModule(mat, isFunc, 14 - i, 8, (bits >>> (14 - i)) & 1);

  // Bottom-left & top-right split
  for (let i = 0; i < 7; i++) setFunctionModule(mat, isFunc, size - 1 - i, 8, (bits >>> (14 - i)) & 1);
  for (let i = 7; i < 15; i++) setFunctionModule(mat, isFunc, 8, size - 15 + i, (bits >>> (14 - i)) & 1);
  // Dark module
  setFunctionModule(mat, isFunc, size - 8, 8, 1);
}

function drawVersionBits(mat, isFunc, version) {
  const bits = VERSION_BITS[version];
  if (!bits) return;
  const size = mat.length;
  for (let i = 0; i < 18; i++) {
    const bit = (bits >>> i) & 1;
    const a = size - 11 + (i % 3);
    const b = Math.floor(i / 3);
    setFunctionModule(mat, isFunc, a, b, bit);
    setFunctionModule(mat, isFunc, b, a, bit);
  }
}

function maskCondition(maskId, r, c) {
  switch (maskId) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2 + (r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
  }
}

function penaltyScore(mat) {
  const size = mat.length;
  let score = 0;
  // Rule 1: runs of 5+ identical modules in rows & cols
  for (let r = 0; r < size; r++) {
    let runColor = mat[r][0], runLen = 1;
    for (let c = 1; c < size; c++) {
      if (mat[r][c] === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) score += 3 + (runLen - 5);
        runColor = mat[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) score += 3 + (runLen - 5);
  }
  for (let c = 0; c < size; c++) {
    let runColor = mat[0][c], runLen = 1;
    for (let r = 1; r < size; r++) {
      if (mat[r][c] === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) score += 3 + (runLen - 5);
        runColor = mat[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) score += 3 + (runLen - 5);
  }
  // Rule 2: 2x2 blocks
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const v = mat[r][c];
      if (v === mat[r][c + 1] && v === mat[r + 1][c] && v === mat[r + 1][c + 1]) score += 3;
    }
  }
  // Rule 4: dark/light balance
  let dark = 0;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) dark += mat[r][c];
  }
  const pct = (dark * 100) / (size * size);
  score += Math.floor(Math.abs(pct - 50) / 5) * 10;
  return score;
}

export function encodeQrMatrix(text) {
  const bytes = new TextEncoder().encode(String(text || ""));
  const version = chooseVersion(bytes.length);
  if (version < 0) {
    throw new Error(`QR payload too long (${bytes.length} bytes, max 213).`);
  }
  const size = version * 4 + 17;
  const baseMat = makeEmptyMatrix(size);
  const isFunc = makeEmptyMatrix(size);

  // Timing patterns
  for (let i = 0; i < size; i++) {
    setFunctionModule(baseMat, isFunc, 6, i, i % 2 === 0);
    setFunctionModule(baseMat, isFunc, i, 6, i % 2 === 0);
  }
  // Finders
  drawFinder(baseMat, isFunc, 0, 0);
  drawFinder(baseMat, isFunc, 0, size - 7);
  drawFinder(baseMat, isFunc, size - 7, 0);

  // Alignment patterns
  const centers = ALIGN_POS[version];
  for (let i = 0; i < centers.length; i++) {
    for (let j = 0; j < centers.length; j++) {
      const isCorner =
        (i === 0 && j === 0) ||
        (i === 0 && j === centers.length - 1) ||
        (i === centers.length - 1 && j === 0);
      if (!isCorner) drawAlignment(baseMat, isFunc, centers[i], centers[j]);
    }
  }

  // Reserve format & version areas before placing data
  drawFormatBits(baseMat, isFunc, 0);
  drawVersionBits(baseMat, isFunc, version);

  // Place data bits in standard 2-column upward/downward zigzag
  const codewords = buildCodewords(bytes, version);
  let bitIdx = 0;
  const totalBits = codewords.length * 8;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const c = right - j;
        const upward = ((right + 1) & 2) === 0;
        const r = upward ? size - 1 - vert : vert;
        if (!isFunc[r][c]) {
          let bit = 0;
          if (bitIdx < totalBits) {
            bit = (codewords[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1;
            bitIdx++;
          }
          baseMat[r][c] = bit;
        }
      }
    }
  }

  // Evaluate all 8 masks and select lowest penalty
  let bestMat = null;
  let bestScore = Infinity;
  for (let m = 0; m < 8; m++) {
    const candidate = baseMat.map((row) => new Uint8Array(row));
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (!isFunc[r][c] && maskCondition(m, r, c)) {
          candidate[r][c] ^= 1;
        }
      }
    }
    drawFormatBits(candidate, isFunc, m);
    const sc = penaltyScore(candidate);
    if (sc < bestScore) {
      bestScore = sc;
      bestMat = candidate;
    }
  }

  return { size, version, modules: bestMat };
}

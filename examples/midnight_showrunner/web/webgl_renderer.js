/**
 * Midnight Showrunner 2027 — WebGL2 HDR Photorealistic Hanabi & Waterfront Cinema Engine
 *
 * Tuned for Leica long-exposure night photography aesthetics:
 * - Razor-fine filigree golden/jewel silk firework ribbons (never blown-out white blobs!)
 * - Pinpoint incandescent stars with crisp dark negative space between strands
 * - Multi-scale controlled HDR Bloom + ACES Filmic Tone Mapping
 * - Procedural volumetric FBM night clouds dynamically lit from underneath by live bursts
 * - Miniature-scale photorealistic harbor skyline (delicate cable-stayed bridge, slender needle
 *   observation tower, high-density 1px-1.5px skyscraper windows, subtle pinpoint promenade lights)
 * - Perspective-foreshortened animated Fresnel rippled river reflections
 */

const QUAD_VERT = `#version 300 es
precision highp float;
const vec2 POS[4] = vec2[4](
  vec2(-1.0, -1.0),
  vec2( 1.0, -1.0),
  vec2(-1.0,  1.0),
  vec2( 1.0,  1.0)
);
out vec2 vUv;
void main() {
  vec2 p = POS[gl_VertexID];
  vUv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}
`;

// Pass 1: Deep Astronomical Night Sky + Volumetric FBM Clouds Lit by Live Explosions
const SKY_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform vec2 uRes;
uniform float uTime;
uniform float uHorizonUv;
uniform float uWind;
uniform vec4 uLightPos[16]; // xy = uv, z = radius, w = intensity
uniform vec4 uLightCol[16]; // rgb = color

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash12(i);
  float b = hash12(i + vec2(1.0, 0.0));
  float c = hash12(i + vec2(0.0, 1.0));
  float d = hash12(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.52;
  mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
  for (int i = 0; i < 5; i++) {
    v += a * noise(p);
    p = rot * p * 2.03 + vec2(11.3, 6.7);
    a *= 0.5;
  }
  return v;
}

vec3 renderStars(vec2 uv, float aspect, float t) {
  vec3 col = vec3(0.0);
  for (int layer = 0; layer < 2; layer++) {
    float scale = layer == 0 ? 125.0 : 240.0;
    vec2 p = vec2(uv.x * aspect, uv.y) * scale;
    vec2 id = floor(p);
    vec2 f = fract(p) - 0.5;
    vec2 rnd = hash22(id + float(layer) * 73.1);
    if (rnd.x > (layer == 0 ? 0.968 : 0.948)) {
      vec2 offset = (rnd - 0.5) * 0.64;
      vec2 d = f - offset;
      float dist = length(d);
      float tw = 0.62 + 0.38 * sin(t * (1.4 + rnd.y * 3.2) + rnd.x * 62.8);
      float core = exp(-dist * dist * (layer == 0 ? 360.0 : 520.0));
      float glow = exp(-dist * (layer == 0 ? 22.0 : 34.0)) * 0.25;
      float spike = 0.0;
      if (layer == 0 && rnd.x > 0.992) {
        spike = (exp(-abs(d.x) * 52.0) * exp(-abs(d.y) * 11.0) +
                 exp(-abs(d.y) * 52.0) * exp(-abs(d.x) * 11.0)) * 0.45;
      }
      vec3 tint = mix(vec3(0.76, 0.89, 1.0), vec3(1.0, 0.93, 0.76), fract(rnd.y * 7.13));
      col += tint * (core + glow + spike) * tw * (layer == 0 ? 0.95 : 0.52);
    }
  }
  return col;
}

void main() {
  vec2 uv = vUv;
  float aspect = uRes.x / max(1.0, uRes.y);
  float skyH = clamp((uv.y - uHorizonUv) / max(0.001, 1.0 - uHorizonUv), 0.0, 1.0);

  // 1. Deep Velvet Leica-Contrast Astronomical Night Sky + Subtle Warm Metropolitan Horizon Mist (Linear Light!)
  vec3 zenith = vec3(0.0012, 0.0026, 0.0095);
  vec3 midSky = vec3(0.0038, 0.0095, 0.030);
  vec3 lowSky = vec3(0.013, 0.025, 0.062);
  vec3 urbanHaze = vec3(0.065, 0.042, 0.058);

  vec3 sky = mix(lowSky, midSky, smoothstep(0.0, 0.42, skyH));
  sky = mix(sky, zenith, smoothstep(0.28, 0.95, skyH));

  float centerProx = exp(-pow((uv.x - 0.5) * 1.85, 2.0));
  sky += urbanHaze * exp(-skyH * 5.4) * (0.36 + 0.64 * centerProx);
  sky += vec3(0.018, 0.032, 0.072) * exp(-skyH * 2.8) * 0.32;

  // 2. Subtle Diagonal Milky Way Starlight Dust Band
  vec2 mwP = vec2((uv.x - 0.46) * aspect, skyH - 0.58);
  float ca = cos(0.45), sa = sin(0.45);
  vec2 mwRot = vec2(mwP.x * ca - mwP.y * sa, mwP.x * sa + mwP.y * ca);
  float bandMask = exp(-mwRot.y * mwRot.y * 16.0) * smoothstep(0.16, 0.60, skyH);
  float mwNoise = fbm(mwRot * 5.2 + vec2(3.1, 1.7));
  float mwRift = smoothstep(0.38, 0.74, fbm(mwRot * 7.8 + vec2(9.4, 2.2)));
  vec3 mwCol = mix(vec3(0.022, 0.038, 0.115), vec3(0.062, 0.030, 0.105), mwRift);
  sky += mwCol * bandMask * mwNoise * 0.52;

  // 3. Multi-Spectral Pinpoint Starfield
  sky += renderStars(uv, aspect, uTime) * smoothstep(0.05, 0.40, skyH);

  // 4. Refined Crescent Moon with Subtle Photographic Mie Corona
  vec2 moonPos = vec2(0.84, uHorizonUv + (1.0 - uHorizonUv) * 0.81);
  vec2 mDelta = (uv - moonPos) * vec2(aspect, 1.0);
  float mDist = length(mDelta);
  float moonR = 0.020;
  sky += vec3(0.65, 0.58, 0.42) * exp(-mDist * 13.0) * 0.15;
  sky += vec3(0.16, 0.28, 0.58) * exp(-mDist * 4.5) * 0.06;
  if (mDist < moonR * 1.12) {
    float disc = smoothstep(moonR, moonR - 0.0018, mDist);
    vec2 cutDelta = mDelta - vec2(moonR * 0.42, moonR * 0.22);
    float shadowCut = smoothstep(moonR * 0.90, moonR * 0.95, length(cutDelta));
    float mare = 0.88 + 0.12 * fbm(mDelta * 110.0 + vec2(2.4, 5.1));
    vec3 darkMoon = vec3(0.008, 0.013, 0.032) * mare;
    vec3 litMoon = vec3(1.15, 1.06, 0.85) * mare;
    sky = mix(sky, mix(darkMoon, litMoon, shadowCut), disc);
  }

  // 5. Delicate Distant Celebratory Searchlights
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    float bx = 0.24 + fi * 0.26;
    float sway = sin(uTime * (0.26 + fi * 0.05) + fi * 2.1) * 0.22 + (fi - 1.0) * 0.16;
    vec2 rel = vec2((uv.x - bx) * aspect, max(0.0, uv.y - uHorizonUv));
    float beamX = rel.x - rel.y * sway;
    float width = 0.008 + rel.y * 0.075;
    float beam = exp(-(beamX * beamX) / (width * width)) * exp(-rel.y * 2.2) * step(uHorizonUv, uv.y);
    vec3 bCol = (i == 1) ? vec3(0.85, 0.65, 0.30) : vec3(0.22, 0.55, 0.95);
    sky += bCol * beam * 0.022;
  }

  // 6. Volumetric Multi-Octave FBM Night Clouds Illuminated by Firework Explosions!
  vec2 cloudUv = vec2(uv.x * aspect * 2.3, skyH * 3.1);
  float windDrift = uTime * (0.012 + max(0.0, uWind - 2.0) * 0.009);
  float c1 = fbm(cloudUv + vec2(windDrift, 0.0));
  float c2 = fbm(cloudUv * 2.25 + vec2(windDrift * 1.65 + 4.2, 1.9));
  float cloudRaw = smoothstep(0.45, 0.84, c1 * 0.66 + c2 * 0.38);
  float cloudMask = cloudRaw * smoothstep(0.03, 0.26, skyH) * smoothstep(1.0, 0.45, skyH);

  vec3 cloudBase = vec3(0.004, 0.008, 0.020);
  cloudBase += vec3(0.065, 0.045, 0.060) * exp(-skyH * 4.2) * (0.45 + 0.55 * centerProx);
  cloudBase += vec3(0.22, 0.28, 0.44) * exp(-mDist * 5.2) * 0.26;

  vec3 burstCloudLight = vec3(0.0);
  vec3 burstAirGlow = vec3(0.0);
  for (int i = 0; i < 16; i++) {
    float intensity = uLightPos[i].w;
    if (intensity <= 0.001) continue;
    vec2 lp = uLightPos[i].xy;
    float rad = max(0.06, uLightPos[i].z);
    vec2 diff = (uv - lp) * vec2(aspect, 1.0);
    float d = length(diff);
    float atten = exp(-d * d / (rad * rad * 0.42));
    float wideAtten = exp(-d / (rad * 0.90));
    vec3 lcol = uLightCol[i].rgb * intensity;
    float underLit = 0.65 + 0.55 * clamp(diff.y / rad + 0.25, 0.0, 1.0);
    burstCloudLight += lcol * wideAtten * underLit * 0.55;
    burstAirGlow += lcol * atten * 0.095;
  }

  vec3 finalCloud = cloudBase + burstCloudLight * (0.50 + 0.75 * c2);
  sky = mix(sky, finalCloud, cloudMask * 0.74);
  sky += burstAirGlow * (1.0 - cloudMask * 0.2);

  // Gale atmospheric wind streaks during Act 2 crosswind alert
  if (uWind >= 6.0 && uv.y > uHorizonUv) {
    vec2 wUv = vec2(uv.x * 5.5 - uTime * 2.4, uv.y * 36.0 + uv.x * 1.1);
    float streak = smoothstep(0.92, 0.99, noise(wUv)) * smoothstep(0.05, 0.2, skyH);
    sky += vec3(1.0, 0.78, 0.32) * streak * 0.18;
  }

  fragColor = vec4(sky, 1.0);
}
`;

// Pass 2A: Needle-Fine Anti-Aliased Filigree HDR Firework Silk Ribbons
const RIBBON_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aPos;
layout(location = 1) in vec2 aUv;    // x = along tail (0=tail, 1=head), y = across (-1..1)
layout(location = 2) in vec4 aColor; // rgb = HDR color, a = alpha

uniform vec2 uRes;
out vec2 vUv;
out vec4 vColor;

void main() {
  vec2 ndc = vec2((aPos.x / uRes.x) * 2.0 - 1.0, 1.0 - (aPos.y / uRes.y) * 2.0);
  gl_Position = vec4(ndc, 0.0, 1.0);
  vUv = aUv;
  vColor = aColor;
}
`;

const RIBBON_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
in vec4 vColor;
out vec4 fragColor;

void main() {
  float across = abs(vUv.y);
  // Crisp Gaussian silk cross-section
  float profile = exp(-across * across * 6.5);
  float along = pow(clamp(vUv.x, 0.0, 1.0), 1.65);
  float hotCore = exp(-across * across * 24.0) * smoothstep(0.65, 1.0, vUv.x);
  vec3 col = mix(vColor.rgb, vec3(1.55, 1.48, 1.32), hotCore * 0.45);
  float alpha = profile * along * vColor.a;
  if (alpha < 0.004) discard;
  fragColor = vec4(col * alpha, alpha);
}
`;

// Pass 2B: Pinpoint Jewel Sparks with Subtle Optical 4-Point Diffraction Glint
const SPARK_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aPos;
layout(location = 1) in float aSize;
layout(location = 2) in float aGlint;
layout(location = 3) in vec4 aColor;

uniform vec2 uRes;
uniform float uDpr;
out vec4 vColor;
out float vGlint;

void main() {
  vec2 ndc = vec2((aPos.x / uRes.x) * 2.0 - 1.0, 1.0 - (aPos.y / uRes.y) * 2.0);
  gl_Position = vec4(ndc, 0.0, 1.0);
  gl_PointSize = clamp(aSize * uDpr, 1.5, 48.0);
  vColor = aColor;
  vGlint = aGlint;
}
`;

const SPARK_FRAG = `#version 300 es
precision highp float;
in vec4 vColor;
in float vGlint;
out vec4 fragColor;

void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(p, p);
  if (r2 > 1.0) discard;

  // Razor-sharp incandescent pinpoint + velvety jewel fringe (NO muddy solid white discs!)
  float core = exp(-r2 * 30.0);
  float inner = exp(-r2 * 8.5);
  float halo = pow(max(0.0, 1.0 - r2), 3.2) * 0.22;

  float star = 0.0;
  if (vGlint > 0.01) {
    float sx = exp(-abs(p.y) * 22.0) * exp(-abs(p.x) * 3.8);
    float sy = exp(-abs(p.x) * 22.0) * exp(-abs(p.y) * 3.8);
    star = (sx + sy) * vGlint * 0.42;
  }

  vec3 hotTip = vec3(1.65, 1.58, 1.42);
  vec3 col = vColor.rgb * (inner * 0.95 + halo + star) + hotTip * core * 0.82;
  float a = vColor.a;
  fragColor = vec4(col * a, a);
}
`;

// Pass 3: Separable 9-Tap HDR Gaussian Blur
const BLUR_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uTex;
uniform vec2 uDir;

void main() {
  vec3 sum = texture(uTex, vUv).rgb * 0.227027;
  sum += (texture(uTex, vUv + uDir * 1.384615).rgb + texture(uTex, vUv - uDir * 1.384615).rgb) * 0.316216;
  sum += (texture(uTex, vUv + uDir * 3.230769).rgb + texture(uTex, vUv - uDir * 3.230769).rgb) * 0.070270;
  fragColor = vec4(sum, 1.0);
}
`;

// Pass 4: Final Composite — Dynamic Rim-Lit Skyline + Physically-Based Fresnel Water + ACES Filmic
const COMPOSITE_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uSkyTex;
uniform sampler2D uFireTex;
uniform sampler2D uBloom1Tex;
uniform sampler2D uBloom2Tex;
uniform sampler2D uStreakTex;
uniform sampler2D uCityTex;

uniform vec2 uRes;
uniform float uTime;
uniform float uHorizonUv;
uniform vec4 uLightPos[16];
uniform vec4 uLightCol[16];

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x),
    mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float waterWave(vec2 p, float t) {
  float w = 0.0;
  w += noise(p * vec2(1.1, 2.8) + vec2(t * 0.55, -t * 0.30)) * 0.50;
  w += noise(p * vec2(2.6, 6.2) + vec2(-t * 0.75, t * 0.42)) * 0.30;
  w += noise(p * vec2(5.8, 13.5) + vec2(t * 1.05, -t * 0.55)) * 0.20;
  return w;
}

// Controlled photographic bloom: keeps every individual silk strand razor-sharp!
vec3 sampleFireworkHDR(vec2 uv) {
  vec3 fire = texture(uFireTex, uv).rgb;
  vec3 b1 = texture(uBloom1Tex, uv).rgb;
  vec3 b2 = texture(uBloom2Tex, uv).rgb;
  vec3 st = texture(uStreakTex, uv).rgb;
  return fire + b1 * 0.36 + b2 * 0.24 + st * 0.11;
}

vec3 acesToneMap(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

void main() {
  vec2 uv = vUv;
  float aspect = uRes.x / max(1.0, uRes.y);
  vec3 hdr = vec3(0.0);

  if (uv.y >= uHorizonUv) {
    vec3 sky = texture(uSkyTex, uv).rgb;
    vec3 fire = sampleFireworkHDR(uv);
    vec4 city = texture(uCityTex, uv);
    city.rgb = pow(max(city.rgb, vec3(0.0)), vec3(2.2)); // Decode sRGB skyline to true linear light!

    // Dynamic firework rim-light & glass reflection glaze on skyscrapers
    if (city.a > 0.05) {
      vec3 bounce = vec3(0.0);
      for (int i = 0; i < 16; i++) {
        float inten = uLightPos[i].w;
        if (inten <= 0.001) continue;
        vec2 diff = (uv - uLightPos[i].xy) * vec2(aspect, 1.0);
        float d = length(diff);
        bounce += uLightCol[i].rgb * inten * exp(-d * 3.4) * 0.16;
      }
      float alphaAbove = texture(uCityTex, uv + vec2(0.0, 2.2 / uRes.y)).a;
      float roofEdge = clamp(city.a - alphaAbove, 0.0, 1.0);
      city.rgb += bounce * (0.28 + roofEdge * 2.4);
    }

    vec3 baseSkyFire = sky + fire;
    hdr = mix(baseSkyFire, city.rgb + texture(uBloom2Tex, uv).rgb * 0.14, city.a);
  } else {
    // Perspective-foreshortened Fresnel Rippled Harbor Water!
    float depth = clamp((uHorizonUv - uv.y) / max(0.001, uHorizonUv), 0.0, 1.0);
    float perspZ = 1.0 / (depth + 0.075);
    vec2 waterP = vec2((uv.x - 0.5) * aspect * perspZ * 1.15, perspZ * 1.55);

    float h0 = waterWave(waterP, uTime);
    float hx = waterWave(waterP + vec2(0.14, 0.0), uTime);
    float hy = waterWave(waterP + vec2(0.0, 0.14), uTime);
    vec2 grad = vec2(hx - h0, hy - h0);

    float mirrorY = uHorizonUv + (uHorizonUv - uv.y) * 1.15;
    vec2 reflUv = vec2(
      clamp(uv.x + grad.x * (0.038 + depth * 0.105), 0.002, 0.998),
      clamp(mirrorY + grad.y * (0.028 + depth * 0.068), uHorizonUv + 0.002, 0.998)
    );

    vec3 reflSky = texture(uSkyTex, reflUv).rgb;
    vec4 reflCity = texture(uCityTex, reflUv);
    reflCity.rgb = pow(max(reflCity.rgb, vec3(0.0)), vec3(2.2));
    vec3 reflFire = sampleFireworkHDR(reflUv);

    vec3 reflScene = mix(reflSky + reflFire * 0.95, reflCity.rgb * 0.92 + reflFire * 0.25, reflCity.a * 0.90);
    reflScene += texture(uBloom1Tex, reflUv).rgb * 0.36 + texture(uBloom2Tex, reflUv).rgb * 0.32;

    float fresnel = mix(0.86, 0.34, pow(depth, 0.58));
    vec3 deepWater = mix(vec3(0.003, 0.008, 0.024), vec3(0.001, 0.003, 0.010), depth);
    hdr = mix(deepWater, reflScene, fresnel);

    // Sparkling specular glints dancing on wave crests under moon & fireworks
    float glintSharp = pow(max(0.0, 1.0 - abs(grad.y) * 7.2), 5.5) * smoothstep(0.56, 0.82, h0);
    float moonCol = exp(-pow((uv.x - 0.84) * aspect * 8.5, 2.0)) * (1.0 - depth * 0.65);
    hdr += vec3(0.95, 0.88, 0.65) * moonCol * glintSharp * 0.42;

    for (int i = 0; i < 16; i++) {
      float inten = uLightPos[i].w;
      if (inten <= 0.001) continue;
      float colMask = exp(-pow((uv.x - uLightPos[i].x) * aspect * 4.8, 2.0));
      hdr += uLightCol[i].rgb * inten * colMask * glintSharp * (1.0 - depth * 0.45) * 0.92;
    }

    vec4 edgeCity = texture(uCityTex, uv);
    edgeCity.rgb = pow(max(edgeCity.rgb, vec3(0.0)), vec3(2.2));
    hdr = mix(hdr, edgeCity.rgb, edgeCity.a);
  }

  float seamMist = exp(-abs(uv.y - uHorizonUv) * 110.0);
  hdr += vec3(0.012, 0.022, 0.048) * seamMist * 0.25;

  vec3 mapped = acesToneMap(hdr * 1.15);
  mapped = pow(mapped, vec3(1.0 / 2.2));

  vec2 vigUv = uv * 2.0 - 1.0;
  float vig = 1.0 - dot(vigUv * vec2(0.52, 0.42), vigUv * vec2(0.52, 0.42)) * 0.20;
  mapped *= clamp(vig, 0.76, 1.0);

  float dither = (hash12(gl_FragCoord.xy + fract(uTime) * 100.0) - 0.5) / 255.0;
  fragColor = vec4(clamp(mapped + dither, 0.0, 1.0), 1.0);
}
`;

// Convert sRGB hex color to physically accurate linear light for hyper-vivid ACES HDR saturation!
function hexToRgbNorm(hex) {
  let clean = (hex || "#f6c453").replace("#", "");
  if (clean.length === 3) {
    clean = clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2];
  }
  const num = parseInt(clean.slice(0, 6), 16);
  if (Number.isNaN(num)) return [0.91, 0.56, 0.09];
  const r = ((num >> 16) & 255) / 255;
  const g = ((num >> 8) & 255) / 255;
  const b = (num & 255) / 255;
  return [Math.pow(r, 2.2), Math.pow(g, 2.2), Math.pow(b, 2.2)];
}

export class WebGLCinemaRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext("webgl2", {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: "high-performance",
      preserveDrawingBuffer: false,
    });
    if (!gl) {
      throw new Error("WebGL2 not available");
    }
    this.gl = gl;
    this.hasFloatFbo = Boolean(gl.getExtension("EXT_color_buffer_float"));
    gl.getExtension("OES_texture_float_linear");

    this.width = 1;
    this.height = 1;
    this.dpr = 1;
    this.horizon = 1;

    this.cityCanvas = document.createElement("canvas");
    this.cityCtx = this.cityCanvas.getContext("2d");
    this.cityTex = gl.createTexture();
    this.beacons = [];
    this.padStates = ["ready", "ready", "ready"];

    this.quadVao = gl.createVertexArray();
    this.skyProg = this._createProgram(QUAD_VERT, SKY_FRAG);
    this.ribbonProg = this._createProgram(RIBBON_VERT, RIBBON_FRAG);
    this.sparkProg = this._createProgram(SPARK_VERT, SPARK_FRAG);
    this.blurProg = this._createProgram(QUAD_VERT, BLUR_FRAG);
    this.compProg = this._createProgram(QUAD_VERT, COMPOSITE_FRAG);

    this.maxRibbonVerts = 120000;
    this.ribbonData = new Float32Array(this.maxRibbonVerts * 8);
    this.ribbonVao = gl.createVertexArray();
    this.ribbonVbo = gl.createBuffer();
    gl.bindVertexArray(this.ribbonVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.ribbonVbo);
    gl.bufferData(gl.ARRAY_BUFFER, this.ribbonData.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 32, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 32, 8);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 32, 16);

    this.maxSparks = 20000;
    this.sparkData = new Float32Array(this.maxSparks * 8);
    this.sparkVao = gl.createVertexArray();
    this.sparkVbo = gl.createBuffer();
    gl.bindVertexArray(this.sparkVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.sparkVbo);
    gl.bufferData(gl.ARRAY_BUFFER, this.sparkData.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 32, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 32, 8);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 32, 12);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 4, gl.FLOAT, false, 32, 16);
    gl.bindVertexArray(null);

    this.lightPosArr = new Float32Array(16 * 4);
    this.lightColArr = new Float32Array(16 * 4);
    this.fbos = {};
    this._cacheUniforms();
  }

  _compileShader(type, src) {
    const gl = this.gl;
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(sh);
      gl.deleteShader(sh);
      throw new Error(`Shader compile error: ${log}`);
    }
    return sh;
  }

  _createProgram(vsSrc, fsSrc) {
    const gl = this.gl;
    const vs = this._compileShader(gl.VERTEX_SHADER, vsSrc);
    const fs = this._compileShader(gl.FRAGMENT_SHADER, fsSrc);
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(prog);
      gl.deleteProgram(prog);
      throw new Error(`Program link error: ${log}`);
    }
    return prog;
  }

  _cacheUniforms() {
    const gl = this.gl;
    const loc = (p, names) => {
      const map = {};
      for (const n of names) map[n] = gl.getUniformLocation(p, n);
      return map;
    };
    this.uSky = loc(this.skyProg, ["uRes", "uTime", "uHorizonUv", "uWind", "uLightPos", "uLightCol"]);
    this.uRibbon = loc(this.ribbonProg, ["uRes"]);
    this.uSpark = loc(this.sparkProg, ["uRes", "uDpr"]);
    this.uBlur = loc(this.blurProg, ["uTex", "uDir"]);
    this.uComp = loc(this.compProg, [
      "uSkyTex", "uFireTex", "uBloom1Tex", "uBloom2Tex", "uStreakTex", "uCityTex",
      "uRes", "uTime", "uHorizonUv", "uLightPos", "uLightCol",
    ]);
  }

  _createFbo(w, h) {
    const gl = this.gl;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    const internalFmt = this.hasFloatFbo ? gl.RGBA16F : gl.RGBA8;
    const type = this.hasFloatFbo ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFmt, w, h, 0, gl.RGBA, type, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { fbo, tex, w, h };
  }

  _destroyFbos() {
    const gl = this.gl;
    for (const key of Object.keys(this.fbos)) {
      const f = this.fbos[key];
      if (!f) continue;
      gl.deleteFramebuffer(f.fbo);
      gl.deleteTexture(f.tex);
    }
    this.fbos = {};
  }

  resize(width, height, dpr, horizon) {
    this.width = width;
    this.height = height;
    this.dpr = dpr;
    this.horizon = horizon;

    const pw = Math.max(2, Math.floor(width * dpr));
    const ph = Math.max(2, Math.floor(height * dpr));
    this.canvas.width = pw;
    this.canvas.height = ph;

    this._destroyFbos();
    const w2 = Math.max(2, pw >> 1);
    const h2 = Math.max(2, ph >> 1);
    const w4 = Math.max(2, pw >> 2);
    const h4 = Math.max(2, ph >> 2);

    this.fbos.sky = this._createFbo(pw, ph);
    this.fbos.fire = this._createFbo(pw, ph);
    this.fbos.b1a = this._createFbo(w2, h2);
    this.fbos.b1b = this._createFbo(w2, h2);
    this.fbos.b2a = this._createFbo(w4, h4);
    this.fbos.b2b = this._createFbo(w4, h4);
    this.fbos.streakA = this._createFbo(w4, h4);
    this.fbos.streakB = this._createFbo(w4, h4);

    this.cityCanvas.width = pw;
    this.cityCanvas.height = ph;
    this.cityCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this._buildPhotorealHarborCityscape();
  }

  setPadStates(states) {
    this.padStates = states;
  }

  _buildPhotorealHarborCityscape() {
    const ctx = this.cityCtx;
    const w = this.width;
    const h = this.height;
    const horizon = this.horizon;
    ctx.clearRect(0, 0, w, h);
    this.beacons = [];

    let seed = 20270517;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    // 1. Distant misty coastal mountain range (Victoria Harbour / Tokyo Bay depth)
    const mtGrad = ctx.createLinearGradient(0, horizon - 72, 0, horizon);
    mtGrad.addColorStop(0, "rgba(14, 24, 52, 0.55)");
    mtGrad.addColorStop(1, "rgba(6, 12, 28, 0.92)");
    ctx.fillStyle = mtGrad;
    ctx.beginPath();
    ctx.moveTo(0, horizon);
    for (let x = 0; x <= w; x += 20) {
      const yOff =
        Math.sin(x * 0.0036 + 0.6) * 24 +
        Math.sin(x * 0.009 + 2.3) * 13 +
        Math.cos(x * 0.022) * 4 +
        34;
      ctx.lineTo(x, horizon - Math.max(8, yOff));
    }
    ctx.lineTo(w, horizon);
    ctx.closePath();
    ctx.fill();

    // 2. Far Misty Metropolitan Skyline Layer (tiny fine distant lights -> massive scale!)
    let fx = -6;
    while (fx < w + 20) {
      const bw = 12 + Math.floor(rnd() * 24);
      const distC = Math.abs(fx - w * 0.5);
      // Leave scenic harbor opening on left bay (0.04..0.28) so the suspension bridge shines!
      const inBridgeBay = fx > w * 0.03 && fx < w * 0.29;
      const cProx = 1 - Math.min(1, distC / (w * 0.52));
      const bh = inBridgeBay
        ? Math.floor(h * (0.02 + rnd() * 0.028))
        : Math.floor(h * (0.035 + cProx * 0.115 + rnd() * 0.065));
      const fy = horizon - bh;
      const g = ctx.createLinearGradient(0, fy, 0, horizon);
      g.addColorStop(0, "rgba(16, 28, 58, 0.85)");
      g.addColorStop(1, "rgba(7, 13, 28, 0.96)");
      ctx.fillStyle = g;
      ctx.fillRect(fx, fy, bw, bh);
      // Ultra-fine distant illuminated glass strips
      for (let wy = fy + 4; wy < horizon - 5; wy += 4) {
        if (rnd() > 0.52) {
          ctx.fillStyle = rnd() > 0.5 ? "rgba(147, 197, 253, 0.18)" : "rgba(253, 230, 138, 0.20)";
          ctx.fillRect(fx + 2, wy, bw - 4, 1);
        }
      }
      fx += bw + 2;
    }

    // 3. Delicate Photorealistic Cable-Stayed Harbour Bridge (clearly silhouetted over left bay!)
    const brStart = 0;
    const brEnd = w * 0.34;
    const deckY = horizon - 16;
    const p1x = w * 0.095;
    const p2x = w * 0.245;
    const pTopY = horizon - Math.min(138, h * 0.15);

    for (const px of [p1x, p2x]) {
      // Hair-fine harp stay cables
      for (let k = -9; k <= 9; k++) {
        if (k === 0) continue;
        ctx.strokeStyle = "rgba(226, 232, 240, 0.22)";
        ctx.lineWidth = 0.6;
        ctx.beginPath();
        ctx.moveTo(px, pTopY + 10 + Math.abs(k) * 4.4);
        ctx.lineTo(px + k * 9.5, deckY);
        ctx.stroke();
      }
      // Slender A-frame pylons
      ctx.strokeStyle = "#18294d";
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(px - 7, horizon);
      ctx.lineTo(px - 1.5, pTopY);
      ctx.lineTo(px + 1.5, pTopY);
      ctx.lineTo(px + 7, horizon);
      ctx.stroke();
      // Subtle warm tower crossbars
      ctx.strokeStyle = "rgba(253, 224, 71, 0.42)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(px - 4.5, pTopY + 34);
      ctx.lineTo(px + 4.5, pTopY + 34);
      ctx.stroke();
      this.beacons.push({ x: px, y: pTopY - 2, color: "#fb7185", phase: px * 0.03 });
    }
    // Delicate warm amber highway deck ribbon
    ctx.strokeStyle = "rgba(254, 240, 138, 0.55)";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(brStart, deckY);
    ctx.lineTo(brEnd, deckY);
    ctx.stroke();
    for (let lx = 6; lx < brEnd; lx += 9) {
      ctx.fillStyle = "rgba(255, 247, 214, 0.78)";
      ctx.fillRect(lx, deckY - 1.8, 1.2, 1.2);
    }

    // 4. Foreground Realistic Waterfront Skyscrapers (Right & Center-Right + Far-Left Financial District)
    let x = -4;
    while (x < w + 20) {
      // Keep left bay open around the suspension bridge so bridge silhouette reads cleanly!
      if (x > w * 0.05 && x < w * 0.28) {
        x = Math.floor(w * 0.285);
        continue;
      }
      const bw = 16 + Math.floor(rnd() * 34);
      const distCenter = Math.abs(x + bw / 2 - w * 0.5);
      if (distCenter < 42) {
        x += 24;
        continue;
      }
      const profile = 1 - Math.min(1, distCenter / (w * 0.58));
      const bh = Math.floor(h * (0.045 + profile * 0.125 + rnd() * 0.085));
      const topY = horizon - bh;
      const archType = Math.floor(rnd() * 6);

      const bGrad = ctx.createLinearGradient(x, topY, x + bw, horizon);
      bGrad.addColorStop(0, "#101d3b");
      bGrad.addColorStop(0.5, "#070f24");
      bGrad.addColorStop(1, "#030610");
      ctx.fillStyle = bGrad;

      if (archType === 0) {
        // Diamond-braced financial supertall (Bank of China silhouette)
        ctx.fillRect(x, topY, bw, bh);
        ctx.strokeStyle = "rgba(186, 230, 253, 0.30)";
        ctx.lineWidth = 0.8;
        ctx.strokeRect(x + 0.5, topY + 0.5, bw - 1, bh);
        const seg = Math.max(18, bw * 0.95);
        for (let sy = topY; sy < horizon - seg * 0.5; sy += seg) {
          ctx.beginPath();
          ctx.moveTo(x + 1, sy);
          ctx.lineTo(x + bw - 1, sy + seg);
          ctx.moveTo(x + bw - 1, sy);
          ctx.lineTo(x + 1, sy + seg);
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.moveTo(x + bw * 0.35, topY);
        ctx.lineTo(x + bw * 0.35, topY - 22);
        ctx.moveTo(x + bw * 0.65, topY);
        ctx.lineTo(x + bw * 0.65, topY - 22);
        ctx.stroke();
        this.beacons.push({ x: x + bw * 0.35, y: topY - 22, color: "#fb7185", phase: rnd() * 6 });
      } else if (archType === 1) {
        // Tapered curving glass supertall (Shanghai Tower silhouette)
        ctx.beginPath();
        ctx.moveTo(x, horizon);
        ctx.quadraticCurveTo(x + bw * 0.10, topY + bh * 0.38, x + bw * 0.24, topY);
        ctx.lineTo(x + bw * 0.76, topY + 8);
        ctx.quadraticCurveTo(x + bw * 0.88, topY + bh * 0.42, x + bw, horizon);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = "rgba(147, 197, 253, 0.35)";
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        ctx.moveTo(x + bw * 0.26, topY + 5);
        ctx.quadraticCurveTo(x + bw * 0.62, topY + bh * 0.45, x + bw * 0.82, horizon - 4);
        ctx.stroke();
      } else if (archType === 2) {
        // Slanted modernist crown skyscraper
        ctx.beginPath();
        ctx.moveTo(x, horizon);
        ctx.lineTo(x, topY + 18);
        ctx.lineTo(x + bw, topY);
        ctx.lineTo(x + bw, horizon);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = "rgba(253, 230, 138, 0.42)";
        ctx.lineWidth = 1.0;
        ctx.beginPath();
        ctx.moveTo(x + 0.5, topY + 18);
        ctx.lineTo(x + bw - 0.5, topY);
        ctx.stroke();
      } else if (archType === 3) {
        // Stepped landmark spire
        ctx.fillRect(x, topY + 20, bw, bh - 20);
        ctx.fillRect(x + bw * 0.15, topY + 8, bw * 0.70, 14);
        ctx.fillRect(x + bw * 0.30, topY, bw * 0.40, 10);
        ctx.strokeStyle = "rgba(226, 232, 240, 0.38)";
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.moveTo(x + bw * 0.5, topY);
        ctx.lineTo(x + bw * 0.5, topY - 24);
        ctx.stroke();
        if (bh > h * 0.11) {
          this.beacons.push({ x: x + bw * 0.5, y: topY - 24, color: "#fb7185", phase: rnd() * 6 });
        }
      } else {
        ctx.fillRect(x, topY, bw, bh);
        if (rnd() > 0.48) {
          ctx.fillStyle = rnd() > 0.5 ? "rgba(186, 230, 253, 0.36)" : "rgba(253, 230, 138, 0.36)";
          ctx.fillRect(x + 1, topY + 1, bw - 2, 1.4);
        }
      }

      // Miniature-scale crisp 1.4px architectural windows (makes the city feel truly colossal!)
      const winTop = topY + (archType === 2 ? 22 : archType === 3 ? 23 : 8);
      const insetX = archType === 1 ? bw * 0.24 : 3;
      for (let wy = winTop; wy < horizon - 5; wy += 4.2) {
        if (rnd() < 0.28) continue;
        const isCool = rnd() > 0.64;
        const alpha = 0.22 + rnd() * 0.52;
        for (let wx = x + insetX; wx < x + bw - insetX - 1.5; wx += 3.4) {
          if (rnd() > 0.44) {
            ctx.fillStyle = isCool
              ? `rgba(165, 216, 255, ${(alpha * 0.62).toFixed(2)})`
              : `rgba(255, 234, 168, ${(alpha * 0.78).toFixed(2)})`;
            ctx.fillRect(wx, wy, 1.5, 1.8);
          }
        }
      }
      x += bw + 2;
    }

    // 5. Centerpiece Slender Architectural Supertall Needle Tower (Refined, Realistic — NO cartoon neon rings!)
    const cx = w * 0.5;
    const towerH = Math.min(230, h * 0.27);
    const spireTop = horizon - towerH;

    // Tapered sleek dark steel-glass silhouette
    const tGrad = ctx.createLinearGradient(cx - 18, spireTop, cx + 18, horizon);
    tGrad.addColorStop(0, "#192d57");
    tGrad.addColorStop(0.55, "#0c1836");
    tGrad.addColorStop(1, "#040814");
    ctx.fillStyle = tGrad;
    ctx.beginPath();
    ctx.moveTo(cx - 20, horizon);
    ctx.quadraticCurveTo(cx - 8, horizon - towerH * 0.45, cx - 5, horizon - towerH * 0.74);
    ctx.lineTo(cx + 5, horizon - towerH * 0.74);
    ctx.quadraticCurveTo(cx + 8, horizon - towerH * 0.45, cx + 20, horizon);
    ctx.closePath();
    ctx.fill();

    // Subtle vertical illuminated glass elevator core & structural edge highlight
    ctx.strokeStyle = "rgba(186, 230, 253, 0.36)";
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(cx - 9, horizon);
    ctx.quadraticCurveTo(cx - 4, horizon - towerH * 0.45, cx - 2.5, horizon - towerH * 0.74);
    ctx.moveTo(cx + 9, horizon);
    ctx.quadraticCurveTo(cx + 4, horizon - towerH * 0.45, cx + 2.5, horizon - towerH * 0.74);
    ctx.stroke();

    // Refined glass Sky-Deck observation gallery (subtle illuminated warm-white glass band)
    const deck1Y = horizon - towerH * 0.62;
    ctx.fillStyle = "#0b1630";
    ctx.fillRect(cx - 13, deck1Y - 6, 26, 12);
    ctx.fillStyle = "rgba(255, 244, 210, 0.72)";
    for (let dx = -10; dx <= 10; dx += 3.2) {
      ctx.fillRect(cx + dx, deck1Y - 2, 1.8, 4);
    }
    ctx.strokeStyle = "rgba(186, 230, 253, 0.42)";
    ctx.lineWidth = 0.9;
    ctx.strokeRect(cx - 13, deck1Y - 6, 26, 12);

    // Upper Sky-Lounge tier
    const deck2Y = horizon - towerH * 0.74;
    ctx.fillStyle = "#0b1630";
    ctx.fillRect(cx - 8, deck2Y - 4, 16, 8);
    ctx.fillStyle = "rgba(186, 230, 253, 0.65)";
    ctx.fillRect(cx - 6, deck2Y - 1, 12, 2);

    // Slender architectural antenna spire
    ctx.strokeStyle = "rgba(226, 232, 240, 0.65)";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(cx, deck2Y - 4);
    ctx.lineTo(cx, spireTop);
    ctx.stroke();
    this.beacons.push({ x: cx, y: spireTop, color: "#fb7185", phase: 0 });

    // 6. Refined Waterfront Seawall & Pinpoint Distant Harbor Lamps (NO giant yellow circles!)
    ctx.fillStyle = "#030712";
    ctx.fillRect(0, horizon - 3, w, 5);
    ctx.fillStyle = "rgba(253, 224, 71, 0.22)";
    ctx.fillRect(0, horizon - 1, w, 1);
    for (let sx = 12; sx < w; sx += 24) {
      const lg = ctx.createRadialGradient(sx, horizon - 2, 0.2, sx, horizon - 2, 4.2);
      lg.addColorStop(0, "rgba(255, 245, 204, 0.85)");
      lg.addColorStop(0.5, "rgba(253, 224, 71, 0.22)");
      lg.addColorStop(1, "rgba(253, 224, 71, 0)");
      ctx.fillStyle = lg;
      ctx.beginPath();
      ctx.arc(sx, horizon - 2, 4.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // 7. 3 Realistic Low-Profile Harbor Fireworks Barges on the River
    const padXs = [w * 0.22, w * 0.50, w * 0.78];
    for (let i = 0; i < 3; i++) {
      const px = padXs[i];
      const py = horizon + 2;
      ctx.fillStyle = "#060c1d";
      ctx.beginPath();
      ctx.moveTo(px - 34, py - 2.5);
      ctx.lineTo(px + 34, py - 2.5);
      ctx.lineTo(px + 28, py + 4);
      ctx.lineTo(px - 28, py + 4);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = "rgba(148, 163, 184, 0.22)";
      ctx.lineWidth = 0.8;
      ctx.stroke();
      // Subtle mortar tube silhouettes
      ctx.fillStyle = "#162038";
      for (let m = -3; m <= 3; m++) {
        ctx.fillRect(px + m * 7 - 0.9, py - 6, 1.8, 3.5);
      }
    }

    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.cityTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.cityCanvas);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  _runBlur(srcTex, dstFbo, dirX, dirY) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, dstFbo.fbo);
    gl.viewport(0, 0, dstFbo.w, dstFbo.h);
    gl.useProgram(this.blurProg);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, srcTex);
    gl.uniform1i(this.uBlur.uTex, 0);
    gl.uniform2f(this.uBlur.uDir, dirX / dstFbo.w, dirY / dstFbo.h);
    gl.bindVertexArray(this.quadVao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  renderFrame({
    timeSec,
    windLevel,
    rockets,
    particles,
    glitterSparks,
    sandboxParticles,
    shootingStars,
    muzzleFlashes,
    bloomFlashes,
    padStates,
  }) {
    const gl = this.gl;
    const w = this.width;
    const h = this.height;
    const horizonUv = 1.0 - this.horizon / h;

    // 1. Pack up to 16 active explosion point lights for Volumetric Clouds & City Rim Lighting
    this.lightPosArr.fill(0);
    this.lightColArr.fill(0);
    let lightIdx = 0;
    for (let i = 0; i < bloomFlashes.length && lightIdx < 16; i++) {
      const bf = bloomFlashes[i];
      const ratio = Math.pow(Math.max(0, 1 - bf.life / bf.maxLife), 1.5);
      const [r, g, b] = hexToRgbNorm(bf.color);
      this.lightPosArr[lightIdx * 4 + 0] = bf.x / w;
      this.lightPosArr[lightIdx * 4 + 1] = 1.0 - bf.y / h;
      this.lightPosArr[lightIdx * 4 + 2] = Math.max(0.18, bf.radius / Math.min(w, h));
      this.lightPosArr[lightIdx * 4 + 3] = ratio * (bf.intensity || 1.05);
      this.lightColArr[lightIdx * 4 + 0] = r;
      this.lightColArr[lightIdx * 4 + 1] = g;
      this.lightColArr[lightIdx * 4 + 2] = b;
      this.lightColArr[lightIdx * 4 + 3] = 1.0;
      lightIdx++;
    }
    for (let i = 0; i < rockets.length && lightIdx < 16; i++) {
      const rk = rockets[i];
      const [r, g, b] = hexToRgbNorm(rk.color);
      this.lightPosArr[lightIdx * 4 + 0] = rk.x / w;
      this.lightPosArr[lightIdx * 4 + 1] = 1.0 - rk.y / h;
      this.lightPosArr[lightIdx * 4 + 2] = 0.12;
      this.lightPosArr[lightIdx * 4 + 3] = 0.35;
      this.lightColArr[lightIdx * 4 + 0] = r;
      this.lightColArr[lightIdx * 4 + 1] = g;
      this.lightColArr[lightIdx * 4 + 2] = b;
      this.lightColArr[lightIdx * 4 + 3] = 1.0;
      lightIdx++;
    }

    // 2. PASS 1: Volumetric Night Sky & Illuminated FBM Clouds
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbos.sky.fbo);
    gl.viewport(0, 0, this.fbos.sky.w, this.fbos.sky.h);
    gl.useProgram(this.skyProg);
    gl.uniform2f(this.uSky.uRes, w, h);
    gl.uniform1f(this.uSky.uTime, timeSec);
    gl.uniform1f(this.uSky.uHorizonUv, horizonUv);
    gl.uniform1f(this.uSky.uWind, windLevel);
    gl.uniform4fv(this.uSky.uLightPos, this.lightPosArr);
    gl.uniform4fv(this.uSky.uLightCol, this.lightColArr);
    gl.bindVertexArray(this.quadVao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // 3. PASS 2: Razor-Fine Filigree HDR Ribbons & Pinpoint Sparks
    let rVerts = 0;
    const rBuf = this.ribbonData;
    const pushRibbon = (pts, baseWidth, r, g, b, alpha, hdrBoost) => {
      const n = pts.length;
      if (n < 2) return;
      for (let k = 1; k < n; k++) {
        if (rVerts + 6 > this.maxRibbonVerts) return;
        const p0 = pts[k - 1];
        const p1 = pts[k];
        const dx = p1.x - p0.x;
        const dy = p1.y - p0.y;
        const len = Math.hypot(dx, dy);
        if (len < 0.05) continue;
        const nx = -dy / len;
        const ny = dx / len;
        const u0 = (k - 1) / (n - 1);
        const u1 = k / (n - 1);
        const w0 = baseWidth * (0.18 + 0.82 * u0);
        const w1 = baseWidth * (0.18 + 0.82 * u1);
        const cr = r * hdrBoost;
        const cg = g * hdrBoost;
        const cb = b * hdrBoost;

        const x0a = p0.x + nx * w0, y0a = p0.y + ny * w0;
        const x0b = p0.x - nx * w0, y0b = p0.y - ny * w0;
        const x1a = p1.x + nx * w1, y1a = p1.y + ny * w1;
        const x1b = p1.x - nx * w1, y1b = p1.y - ny * w1;

        let o = rVerts * 8;
        rBuf[o++] = x0a; rBuf[o++] = y0a; rBuf[o++] = u0; rBuf[o++] = 1;  rBuf[o++] = cr; rBuf[o++] = cg; rBuf[o++] = cb; rBuf[o++] = alpha;
        rBuf[o++] = x0b; rBuf[o++] = y0b; rBuf[o++] = u0; rBuf[o++] = -1; rBuf[o++] = cr; rBuf[o++] = cg; rBuf[o++] = cb; rBuf[o++] = alpha;
        rBuf[o++] = x1a; rBuf[o++] = y1a; rBuf[o++] = u1; rBuf[o++] = 1;  rBuf[o++] = cr; rBuf[o++] = cg; rBuf[o++] = cb; rBuf[o++] = alpha;
        rBuf[o++] = x1a; rBuf[o++] = y1a; rBuf[o++] = u1; rBuf[o++] = 1;  rBuf[o++] = cr; rBuf[o++] = cg; rBuf[o++] = cb; rBuf[o++] = alpha;
        rBuf[o++] = x0b; rBuf[o++] = y0b; rBuf[o++] = u0; rBuf[o++] = -1; rBuf[o++] = cr; rBuf[o++] = cg; rBuf[o++] = cb; rBuf[o++] = alpha;
        rBuf[o++] = x1b; rBuf[o++] = y1b; rBuf[o++] = u1; rBuf[o++] = -1; rBuf[o++] = cr; rBuf[o++] = cg; rBuf[o++] = cb; rBuf[o++] = alpha;
        rVerts += 6;
      }
    };

    let sCount = 0;
    const sBuf = this.sparkData;
    const pushSpark = (x, y, size, glint, r, g, b, alpha) => {
      if (sCount >= this.maxSparks) return;
      const o = sCount * 8;
      sBuf[o + 0] = x;
      sBuf[o + 1] = y;
      sBuf[o + 2] = size;
      sBuf[o + 3] = glint;
      sBuf[o + 4] = r;
      sBuf[o + 5] = g;
      sBuf[o + 6] = b;
      sBuf[o + 7] = alpha;
      sCount++;
    };

    // Ambient shooting stars
    for (const st of shootingStars) {
      const fade = Math.sin((st.life / st.maxLife) * Math.PI);
      pushRibbon(
        [{ x: st.x - st.vx * 0.16, y: st.y - st.vy * 0.16 }, { x: st.x, y: st.y }],
        1.4, 0.72, 0.90, 1.0, fade * 0.85, 1.3
      );
      pushSpark(st.x, st.y, 7, 0.55, 0.9, 0.96, 1.0, fade);
    }

    // Ascending rockets (crisp golden propellant silk trail)
    for (const rk of rockets) {
      const [r, g, b] = hexToRgbNorm(rk.color);
      pushRibbon(rk.trail, 1.8, r, g, b, 0.92, 1.35);
      pushSpark(rk.x, rk.y, 13, 0.75, r * 1.4, g * 1.4, b * 1.4, 1.0);
    }

    // Main pyrotechnic particles — RAZOR-FINE FILIGREE SILK THREADS + PINPOINT JEWEL STARS!
    for (const p of particles) {
      const lifeRatio = Math.max(0, 1 - p.life / p.maxLife);
      const easeFade = Math.pow(lifeRatio, 0.78);
      const strobe = p.strobe
        ? (0.45 + 0.55 * Math.sin(timeSec * 36 + p.strobeOffset))
        : 1.0;
      const alpha = easeFade * strobe;
      if (alpha <= 0.015) continue;

      // Support smooth real Hanabi mid-flight color shifting!
      const [r1, g1, b1] = hexToRgbNorm(p.color);
      let r = r1, g = g1, b = b1;
      if (p.shiftColor && lifeRatio < 0.55) {
        const mixT = Math.min(1, (0.55 - lifeRatio) / 0.35);
        const [r2, g2, b2] = hexToRgbNorm(p.shiftColor);
        r = r1 + (r2 - r1) * mixT;
        g = g1 + (g2 - g1) * mixT;
        b = b1 + (b2 - b1) * mixT;
      }

      // Warm ember glow in final burn tail
      const cool = lifeRatio < 0.24 ? (0.24 - lifeRatio) / 0.24 : 0;
      const cr = r + (1.0 - r) * cool * 0.42;
      const cg = g * (1.0 - cool * 0.28);
      const cb = b * (1.0 - cool * 0.58);

      // In linear light, rich HDR boost keeps colors deeply saturated jewel-tones with razor-sharp filigree!
      const hdrBoost = p.isGlyph ? 1.15 : (1.75 + easeFade * 0.85);
      if (p.trail.length > 1 && !p.isGlyph) {
        pushRibbon(
          p.trail,
          Math.max(0.75, p.size * 0.68 * (0.42 + 0.58 * easeFade)),
          cr, cg, cb,
          alpha * 0.94,
          hdrBoost * 0.95
        );
      }

      const ptSize = p.isGlyph
        ? p.size * (2.6 + easeFade * 0.9)
        : p.size * (3.3 + easeFade * 2.1);
      const glint = (p.strobe && lifeRatio > 0.25) ? 0.52 : (lifeRatio > 0.78 ? 0.35 : 0.08);
      pushSpark(p.x, p.y, ptSize, glint, cr * hdrBoost, cg * hdrBoost, cb * hdrBoost, p.isGlyph ? alpha * 0.78 : alpha);
    }

    // Fine crackling brocade & rocket tail micro-glitters
    for (const gsp of glitterSparks) {
      const ratio = Math.max(0, 1 - gsp.life / gsp.maxLife);
      const twinkle = Math.sin(timeSec * 52 + gsp.x * 0.37) > -0.1 ? 1.0 : 0.18;
      const a = ratio * twinkle * 0.88;
      if (a <= 0.02) continue;
      const [r, g, b] = hexToRgbNorm(gsp.color);
      pushSpark(gsp.x, gsp.y, gsp.size * 4.4, 0.45, r * 1.4, g * 1.35, b * 1.15, a);
    }

    // Zero-privilege Worker sandbox particles
    for (const sp of sandboxParticles) {
      if (sp.alpha <= 0.01) continue;
      const [r, g, b] = hexToRgbNorm(sp.color);
      pushSpark(sp.x, sp.y, sp.size * 4.0, 0.35, r * 1.15, g * 1.15, b * 1.15, sp.alpha * 0.85);
    }

    // Launchpad muzzle flashes
    for (const mf of muzzleFlashes) {
      const ratio = Math.max(0, 1 - mf.life / mf.maxLife);
      const [r, g, b] = hexToRgbNorm(mf.color);
      pushSpark(mf.x, mf.y, mf.radius * (0.7 + 0.5 * ratio), 0.55, r * 1.5, g * 1.5, b * 1.5, ratio * 0.75);
    }

    // Subtle realistic rooftop aviation beacons & barge status lanterns
    for (const bc of this.beacons) {
      const pulse = 0.25 + 0.75 * (0.5 + 0.5 * Math.sin(timeSec * 2.8 + bc.phase));
      const [r, g, b] = hexToRgbNorm(bc.color);
      pushSpark(bc.x, bc.y, 7.5, 0.35, r * 1.2, g * 1.2, b * 1.2, pulse);
    }
    const padXs = [w * 0.22, w * 0.50, w * 0.78];
    const padColorMap = {
      ready: "#22c55e",
      pending: "#facc15",
      locked: "#f43f5e",
      uncertain: "#f59e0b",
      firing: "#38bdf8",
    };
    for (let i = 0; i < 3; i++) {
      const col = padColorMap[padStates[i]] || "#22c55e";
      const [r, g, b] = hexToRgbNorm(col);
      const pulse = 0.5 + 0.5 * Math.sin(timeSec * 3.8 + i * 1.4);
      pushSpark(padXs[i], this.horizon - 1, 10, 0.25, r * 1.1, g * 1.1, b * 1.1, pulse);
    }

    // Execute HDR Fireworks Draw Call
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbos.fire.fbo);
    gl.viewport(0, 0, this.fbos.fire.w, this.fbos.fire.h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);

    if (rVerts > 0) {
      gl.useProgram(this.ribbonProg);
      gl.uniform2f(this.uRibbon.uRes, w, h);
      gl.bindVertexArray(this.ribbonVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.ribbonVbo);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, rBuf.subarray(0, rVerts * 8));
      gl.drawArrays(gl.TRIANGLES, 0, rVerts);
    }
    if (sCount > 0) {
      gl.useProgram(this.sparkProg);
      gl.uniform2f(this.uSpark.uRes, w, h);
      gl.uniform1f(this.uSpark.uDpr, this.dpr);
      gl.bindVertexArray(this.sparkVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.sparkVbo);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, sBuf.subarray(0, sCount * 8));
      gl.drawArrays(gl.POINTS, 0, sCount);
    }

    // 4. PASS 3: Controlled Multi-Scale HDR Bloom Pyramid
    gl.disable(gl.BLEND);
    this._runBlur(this.fbos.fire.tex, this.fbos.b1a, 1.25, 0.0);
    this._runBlur(this.fbos.b1a.tex, this.fbos.b1b, 0.0, 1.25);
    this._runBlur(this.fbos.b1b.tex, this.fbos.b2a, 2.0, 0.0);
    this._runBlur(this.fbos.b2a.tex, this.fbos.b2b, 0.0, 2.0);
    this._runBlur(this.fbos.b1b.tex, this.fbos.streakA, 4.5, 0.0);
    this._runBlur(this.fbos.streakA.tex, this.fbos.streakB, 7.5, 0.0);

    // 5. PASS 4: Final Filmic Composite
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(this.compProg);

    const bindTex = (unit, tex, uniform) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform1i(uniform, unit);
    };
    bindTex(0, this.fbos.sky.tex, this.uComp.uSkyTex);
    bindTex(1, this.fbos.fire.tex, this.uComp.uFireTex);
    bindTex(2, this.fbos.b1b.tex, this.uComp.uBloom1Tex);
    bindTex(3, this.fbos.b2b.tex, this.uComp.uBloom2Tex);
    bindTex(4, this.fbos.streakB.tex, this.uComp.uStreakTex);
    bindTex(5, this.cityTex, this.uComp.uCityTex);

    gl.uniform2f(this.uComp.uRes, w, h);
    gl.uniform1f(this.uComp.uTime, timeSec);
    gl.uniform1f(this.uComp.uHorizonUv, horizonUv);
    gl.uniform4fv(this.uComp.uLightPos, this.lightPosArr);
    gl.uniform4fv(this.uComp.uLightCol, this.lightColArr);

    gl.bindVertexArray(this.quadVao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}

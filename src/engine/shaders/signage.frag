#version 300 es
precision highp float;

in vec3 vWorldPos;
in vec3 vWorldNormal;
in vec3 vViewPos;
in vec3 vViewNormal;
in vec2 vUv;
in vec3 vColor;
in vec3 vFlags;

uniform sampler2D uSignageTex;
uniform sampler2D uWayfindingTex;
uniform sampler2D uCorpSignageTex;
uniform float uDeadSignBrightness;
uniform vec4 uIntroPowerWave;

// @include ./commonLighting.glsl

layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outNormalDepthId;
layout(location = 2) out vec4 outEmissive;

vec4 getSignageTileRect(vec2 p) {
  if (p.y < 0.125) {
    return vec4(floor(p.x / 0.25) * 0.25, 0.0, 0.25, 0.125);
  }
  if (p.y < 0.375 && p.x < 0.5) {
    return vec4(floor(p.x / 0.125) * 0.125, 0.125, 0.125, 0.25);
  }
  if (p.y < 0.25 && p.x >= 0.5) {
    return vec4(floor(p.x / 0.125) * 0.125, 0.125, 0.125, 0.125);
  }
  if (p.y < 0.375 && p.x >= 0.5) {
    return vec4(floor(p.x / 0.25) * 0.25, 0.25 + floor((p.y - 0.25) / 0.0625) * 0.0625, 0.25, 0.0625);
  }
  if (p.y >= 0.5 && p.y < 0.625 && p.x >= 0.5) {
    return vec4(0.5, 0.5, 0.5, 0.125);
  }
  if (p.y < 0.625) {
    return vec4(floor(p.x / 0.25) * 0.25, floor(p.y / 0.125) * 0.125, 0.25, 0.125);
  }
  if (p.y >= 0.875) {
    return vec4(floor(p.x / 0.5) * 0.5, 0.875, 0.5, 0.125);
  }
  if (p.y >= 0.75 && p.x >= 0.5) {
    return vec4(0.5, 0.75, 0.5, 0.125);
  }
  return vec4(floor(p.x / 0.25) * 0.25, floor(p.y / 0.125) * 0.125, 0.25, 0.125);
}

// Marquee (#97): scroll u inside its own tile, so the text never runs into the next slot.
float marqueeScrollU(float u, float tileX, float tileW, float t, float seed) {
  float padX = 0.002;
  float spanX = max(0.01, tileW - padX * 2.0);
  float innerX = clamp((u - (tileX + padX)) / spanX, 0.0, 1.0);
  return tileX + padX + fract(innerX + t * 0.16 + seed * 0.31) * spanX;
}

// Scanline wipe (#97): a bright band sweeping down the tile.
float wipeBoostAt(float y, float t, float seed) {
  float wipePos = fract(t * 0.45 + seed * 0.73);
  return exp(-pow((y - wipePos) * 8.5, 2.0)) * 0.48;
}

// Flipbook (#97): which of the 4 cells shows, at 2.5 frames a second.
float flipCellAt(float t, float seed) {
  return floor(mod(t * 2.5 + seed * 4.0, 4.0));
}

// Dead sign (#96): about 4 letters in 10 go dark, chosen by the sign's seed.
float deadLetterMask(vec2 p, float seed) {
  vec2 letterCell = vec2(floor(p.x * 18.0 + seed * 3.7), floor(p.y * 6.0));
  float letterHash = fract(sin(dot(letterCell, vec2(41.3, 97.7)) + floor(seed * 19.0) * 17.1) * 43758.5453);
  return mix(0.10, 1.0, step(0.38, letterHash));
}

void main() {
  vec2 fogMasks = sampleFogMasks(vWorldPos);
  if (fogMasks.x < 0.008) discard;

  // Mode < -0.5: Pre-bloom MRT sprites (-1.x) and hero smoke ribbons (-2.x).
  // Both write premultiplied colour; fxPass blends sprites (ONE, ONE) and smoke (ONE, ONE_MINUS_SRC_ALPHA).
  if (vFlags.x < -0.5) {
    float fogVis = fogMasks.x * mix(0.28, 1.0, fogMasks.y);
    float seed = vFlags.z;
    if (vFlags.x > -1.5) {
      // Pre-bloom emissive billboard sprite (0=flare, 1=weld, 2=beacon, 3=brazier)
      vec2 p = vUv * 2.0 - 1.0;
      float r = length(p);
      if (r > 1.0) discard;
      int subtype = int(floor((-vFlags.x - 1.0) * 10.0 + 0.5));
      float pulse = 1.0;
      if (subtype == 0) {
        // Flare stack: roaring turbulent flame core + upward sway
        float flameWave = 0.78 + 0.22 * sin(uTime * 11.5 + seed * 7.3) * cos(uTime * 7.1 - seed * 3.1);
        pulse = flameWave;
      } else if (subtype == 1) {
        // Welding arc: sharp stuttering electric bursts
        float arcTick = floor(uTime * 19.0 + seed * 13.0);
        float arcHash = fract(sin(arcTick * 78.233 + seed * 19.1) * 43758.5453);
        pulse = arcHash > 0.42 ? (0.85 + 0.55 * arcHash) : 0.14;
      } else if (subtype == 2) {
        // Obstruction beacon halo: 40 cycles/minute (0.6667 Hz); seed is the shared blink phase
        float phase = fract(uTime * 0.6667 + seed);
        pulse = smoothstep(0.0, 0.08, phase) * (1.0 - smoothstep(0.24, 0.42, phase));
        pulse = mix(0.12, 1.45, pulse);
      } else {
        // Brazier fire: warm gentle ember flicker
        pulse = 0.80 + 0.20 * sin(uTime * 6.4 + seed * 11.7);
      }
      float core = 1.0 - smoothstep(0.08, 0.42, r);
      float halo = exp(-r * r * 5.2) * (1.0 - smoothstep(0.75, 1.0, r));
      float shape = clamp(core * 0.95 + halo * 0.75, 0.0, 1.0);
      float emBoost = max(0.35, vFlags.y) * pulse * (1.0 + uWeatherNight * 0.95);
      float introWave = computeIntroPowerWaveScale(vWorldPos, uIntroPowerWave);
      vec3 spriteCol = mix(vColor, vec3(1.0, 0.97, 0.90), core * 0.55);
      vec3 glowCol = spriteCol * emBoost * fogVis * introWave;
      if (uHdrEnabled < 0.5) {
        float mg = max(1.0, max(glowCol.r, max(glowCol.g, glowCol.b)));
        glowCol /= mg;
      } else {
        glowCol = clamp(glowCol, vec3(0.0), vec3(2.8));
      }
      float outAlpha = clamp(shape * min(1.0, pulse * 0.95) * fogVis, 0.0, 1.0);
      float introLit = mix(1.0, clamp(introWave, 0.22, 1.35), clamp(uIntroPowerWave.w, 0.0, 1.0));
      outColor = vec4(spriteCol * min(1.35, emBoost * 0.55) * introLit * outAlpha, outAlpha);
      outNormalDepthId = vec4(0.5, 0.5, 1.0, 0.0);
      outEmissive = vec4(glowCol * shape, 0.0);
      return;
    }

    // Hero smoke-column ribbon (refinery flare stacks & crash sites, visible from two screens away)
    float h = clamp(vUv.y, 0.0, 1.0);
    bool stack = vFlags.x < -2.25;
    float riseMask = smoothstep(0.0, 0.18, h);
    float drift = sin(h * 5.2 - uTime * 1.35 + seed) * (0.22 * riseMask * (0.25 + 0.75 * h));
    float puff = 0.055 * riseMask * sin(h * 11.5 - uTime * 2.4 + seed * 2.1);
    float halfW = mix(0.11, 0.44, pow(max(h, 1e-5), 0.65)) + puff;
    // Short player vents break into overlapping lobes with a lit top plane.
    // The high industrial landmarks keep their long, wind-blown silhouettes.
    float curl = h * 22.0 - uTime * 4.3 + seed;
    if (stack) {
      float swell = sin(curl + 0.8 * sin(curl * 0.54));
      drift = riseMask * (0.085 * sin(curl * 0.48) + 0.12 * h);
      halfW = 0.117 + riseMask * (0.13 + 0.088 * h + 0.068 * swell + 0.022 * sin(2.0 * curl));
    }
    float dCol = abs((vUv.x - 0.5) - drift) / max(0.08, halfW);
    if (dCol > 1.0) discard;

    float bodyMask = 1.0 - smoothstep(0.78, 1.0, dCol);
    float inkBand = smoothstep(0.72, 0.92, dCol) * bodyMask;
    float vertEnv = smoothstep(0.0, 0.08, h) * (1.0 - smoothstep(0.68, 1.0, h));
    float billowShade = 0.82 + 0.18 * sin(h * 8.0 - uTime * 1.8 + dCol * 2.5);
    if (stack) {
      float edge = max(fwidth(dCol), 0.045);
      bodyMask = 1.0 - smoothstep(0.97 - edge, 0.97 + edge, dCol);
      inkBand = smoothstep(0.77 - edge, 0.85 + edge, dCol);
      float plane = sin(curl - dCol * 1.6) + (vUv.x - 0.5);
      billowShade = 0.83 + 0.42 * smoothstep(-0.12, 0.14, plane) + 0.46 * smoothstep(0.68, 0.88, plane);
      vertEnv = smoothstep(0.0, 0.055, h) * (1.0 - smoothstep(0.32, 1.0, h));
    }
    float emberBase = exp(-h * 6.8) * max(0.0, vFlags.y);
    vec3 smokeBase = vColor * billowShade;
    smokeBase = mix(smokeBase, vec3(1.0, 0.54, 0.18), clamp(emberBase * 0.55, 0.0, 0.72));
    smokeBase = mix(smokeBase, uInkColor, inkBand * 0.68);
    smokeBase = applyAtmosphericHaze(smokeBase, vViewPos);

    vec3 cloudEmissive = vec3(0.0);
    vec3 fogCloudCol = fogMasks.x < 0.999 ? sampleFogCloud(vWorldPos, cloudEmissive) : vec3(0.0);
    smokeBase = mix(fogCloudCol, smokeBase, fogMasks.x);

    float smokeAlpha = clamp(bodyMask * vertEnv * mix(0.72, 0.36, h) * fogMasks.x, 0.0, 0.86);
    if (smokeAlpha < 0.01) discard;
    vec3 baseEmber = vec3(1.0, 0.48, 0.14) * emberBase * fogVis * 0.85;
    outColor = vec4(smokeBase * smokeAlpha, smokeAlpha);
    outNormalDepthId = vec4(0.5, 0.5, 1.0, 0.0);
    // Alpha is the smoke's coverage, so the "over" blend dims the glow behind it; the ember adds on top.
    outEmissive = vec4(baseEmber * smokeAlpha, smokeAlpha);
    return;
  }

  float modeVal = max(0.0, vFlags.x);
  float animMode = floor(modeVal / 100.0 + 0.001);
  float rem100 = modeVal - animMode * 100.0;
  float isBrand = step(39.5, rem100);
  float rem40 = rem100 - isBrand * 40.0;
  float isDeadSign = step(19.5, rem40);
  float rem20 = rem40 - isDeadSign * 20.0;
  float isWayfinding = step(9.5, rem20);
  bool isSolarpunk = uSolarpunkMode > 0.5;
  float glitch = isSolarpunk ? 0.0 : clamp(rem20 - isWayfinding * 10.0, 0.0, 1.0);
  // An emissive of exactly 0 is a dead mount (#77): it writes nothing to the emissive target.
  float emBoost = vFlags.y <= 0.0 ? 0.0 : max(0.25, vFlags.y);
  float seed = vFlags.z;

  vec2 uv = vUv;
  float flicker = isSolarpunk ? 1.0 : (0.96 + 0.04 * sin(uTime * 2.4 + seed * 17.3));
  vec2 corpCell = vec2(340.0 / 2048.0, 170.0 / 2048.0);
  vec4 tileRect = isBrand > 0.5
    ? vec4(floor(vUv.x / corpCell.x) * corpCell.x, floor(vUv.y / corpCell.y) * corpCell.y, corpCell.x, corpCell.y)
    : getSignageTileRect(vUv);
  vec2 tileLocal = clamp((vUv - tileRect.xy) / max(tileRect.zw, vec2(0.001)), 0.0, 1.0);
  float animWipeBoost = 0.0;
  float flipPhaseBoost = 1.0;

  // Ordinary shader-animated signs (#97, zero CPU repaints):
  //   animMode 1 = tile-local UV horizontal marquee scroll
  //   animMode 2 = holographic scanline wipe
  //   animMode 3 = 4-frame flipbook cell animation
  if (isDeadSign < 0.5 && isWayfinding < 0.5 && animMode > 0.5) {
    if (animMode < 1.5) {
      if (tileLocal.y > 0.28 && tileLocal.y < 0.74) {
        uv.x = marqueeScrollU(vUv.x, tileRect.x, tileRect.z, uTime, seed);
      }
    } else if (animMode < 2.5) {
      animWipeBoost = wipeBoostAt(tileLocal.y, uTime, seed);
    } else {
      float flipCell = flipCellAt(uTime, seed);
      vec2 cellOffset = vec2(mod(flipCell, 2.0), floor(flipCell * 0.5)) * 0.5;
      if (tileLocal.x > 0.64 && tileLocal.y > 0.62) {
        vec2 sub = clamp((tileLocal - vec2(0.64, 0.62)) / vec2(0.32, 0.32), 0.0, 1.0);
        vec2 flipLocal = vec2(0.64, 0.62) + (cellOffset * 0.5 + sub * 0.25) * vec2(0.32, 0.32);
        uv = tileRect.xy + flipLocal * tileRect.zw;
      }
      flipPhaseBoost = 0.88 + 0.16 * mod(flipCell + 1.0, 2.0);
    }
  }

  // Battle damage glitch: horizontal scan-band tears, chromatic offset & intermittent blackout
  if (glitch > 0.02) {
    float band = floor(vUv.y * 28.0 + uTime * 9.0);
    float tearRand = fract(sin(band * 91.7 + seed * 37.1) * 43758.5453);
    float tearTrigger = step(1.0 - glitch * 0.42, tearRand);
    uv.x += tearTrigger * (tearRand - 0.5) * 0.045 * glitch;

    float dropWave = sin(uTime * (14.0 + glitch * 16.0) + seed * 29.0);
    float dropMask = smoothstep(-0.3, 0.35, dropWave + (1.0 - glitch) * 0.85);
    flicker *= mix(0.18, 1.0, dropMask);
  }

  // Subtle CRT micro-scanline modulation (disabled on Solarpunk enamel boards & SVG billboards that already bake CRT scanlines)
  float scanline = (isSolarpunk || isBrand > 0.5) ? 1.0 : (0.92 + 0.08 * sin(gl_FragCoord.y * 1.45 + uTime * 4.0));

  vec2 clampedUv = clamp(uv, 0.001, 0.999);
  // Negative mipmap LOD bias keeps oblique RTS billboard typography & retro-CRT phosphor grids razor sharp
  vec4 texSample = isBrand > 0.5
    ? texture(uCorpSignageTex, clampedUv, -0.75)
    : isWayfinding > 0.5
      ? texture(uWayfindingTex, clampedUv, -0.45)
      : texture(uSignageTex, clampedUv);
  if (glitch > 0.12) {
    float chromaShift = 0.0035 * glitch;
    vec2 uvR = clamp(uv + vec2(chromaShift, 0.0), 0.001, 0.999);
    vec2 uvB = clamp(uv - vec2(chromaShift, 0.0), 0.001, 0.999);
    float rSplit = isBrand > 0.5
      ? texture(uCorpSignageTex, uvR, -0.75).r
      : isWayfinding > 0.5
        ? texture(uWayfindingTex, uvR, -0.45).r
        : texture(uSignageTex, uvR).r;
    float bSplit = isBrand > 0.5
      ? texture(uCorpSignageTex, uvB, -0.75).b
      : isWayfinding > 0.5
        ? texture(uWayfindingTex, uvB, -0.45).b
        : texture(uSignageTex, uvB).b;
    texSample.r = mix(texSample.r, rSplit, 0.65);
    texSample.b = mix(texSample.b, bSplit, 0.65);
  }

  if (texSample.a < 0.05) discard;

  // Apply subtle territory influence tinting without washing out signage contrast
  vec3 signCol = isSolarpunk
    ? mix(texSample.rgb, texSample.rgb * (vec3(0.76) + vColor * 0.34), 0.16)
    : isBrand > 0.5
      ? mix(texSample.rgb, texSample.rgb * (vec3(0.90) + vColor * 0.14), 0.04)
      : mix(texSample.rgb, texSample.rgb * (vec3(0.55) + vColor * 0.72), 0.28);
  if (!isSolarpunk && animWipeBoost > 0.001) {
    signCol += (vec3(0.20, 0.85, 1.0) + vColor * 0.35) * animWipeBoost;
  }
  signCol *= flipPhaseBoost;

  // Dead signs (#96): abandoned/DEAD_COLOR_STYLE signs reuse the same atlas tile at low brightness
  // with a procedural missing-letter mask and seeded flicker (zero new atlas cells).
  float deadGlowScale = 1.0;
  if (isDeadSign > 0.5) {
    float missingLetterMask = deadLetterMask(vUv, seed);
    float deadTick = floor(uTime * 7.5 + seed * 23.0);
    float deadRand = fract(sin(deadTick * 91.7 + seed * 43.3) * 43758.5453);
    float deadFlicker = mix(0.26, 1.0, step(0.84, deadRand));
    float deadDim = clamp(uDeadSignBrightness > 0.001 ? uDeadSignBrightness : 0.22, 0.05, 0.45);
    signCol *= missingLetterMask * deadDim * deadFlicker;
    flicker = deadFlicker;
    deadGlowScale = 0.14 * missingLetterMask;
  }

  // Ion storm / orbital re-entry electromagnetic interference shimmer
  if (uIonStorm > 0.05 && isDeadSign < 0.5) {
    float ionWave = 0.5 + 0.5 * sin(vUv.y * 40.0 - uTime * 24.0 + seed * 11.0);
    signCol = mix(signCol, vec3(0.45, 0.42, 1.0), clamp(uIonStorm * 0.18 * ionWave, 0.0, 0.3));
  }

  float introWave = computeIntroPowerWaveScale(vWorldPos, uIntroPowerWave);
  float fogVis = fogMasks.x * mix(0.26, 1.0, fogMasks.y);
  float nightBoost = isSolarpunk ? mix(0.26, 0.92, uWeatherNight) : (1.0 + uWeatherNight * 0.85);
  if (isDeadSign < 0.5 && !isSolarpunk && emBoost < 0.9) {
    signCol *= mix(0.24, 1.0, clamp(emBoost / 0.9, 0.0, 1.0));
  }
  float glowStrength = emBoost * nightBoost * flicker * scanline * deadGlowScale * introWave;

  vec3 spWarmBacklight = isSolarpunk ? mix(vec3(1.0), vec3(1.04, 0.96, 0.84), uWeatherNight) : vec3(1.0);
  vec3 litColor = signCol * spWarmBacklight * scanline * flicker * mix(0.55, 1.0, fogMasks.y) * mix(1.0, clamp(introWave, 0.22, 1.35), clamp(uIntroPowerWave.w, 0.0, 1.0));
  vec3 hazedLit = applyAtmosphericHaze(litColor, vViewPos, vWorldPos.y);
  litColor = isBrand > 0.5 ? mix(litColor, hazedLit, 0.45) : hazedLit;

  vec3 cloudEmissive = vec3(0.0);
  vec3 fogCloudCol = fogMasks.x < 0.999 ? sampleFogCloud(vWorldPos, cloudEmissive) : vec3(0.0);
  litColor = mix(fogCloudCol, litColor, fogMasks.x);

  vec3 rawGlow;
  if (isBrand > 0.5) {
    // Crisp backlit CRT/LED billboard: vivid artwork stays legible in RT0 while only a selective,
    // saturation-preserving neon halo feeds Bloom & RT-GI so bright text never washes out to blurry white.
    vec3 selectiveNeon = pow(max(signCol, vec3(0.0)), vec3(1.65));
    float brandGlowGain = isSolarpunk
      ? mix(0.08, 0.24, uWeatherNight)
      : mix(0.14, 0.34, uWeatherNight);
    rawGlow = selectiveNeon * spWarmBacklight * emBoost * brandGlowGain * flicker * deadGlowScale * introWave * fogVis;
  } else {
    rawGlow = signCol * spWarmBacklight * glowStrength * fogVis * (isSolarpunk ? 0.62 : 0.95);
  }
  vec3 outGlow = rawGlow + cloudEmissive * (1.0 - fogMasks.x);

  float maxLit = max(1.0, max(litColor.r, max(litColor.g, litColor.b)));
  litColor /= maxLit;
  if (uHdrEnabled < 0.5) {
    float maxGlow = max(1.0, max(outGlow.r, max(outGlow.g, outGlow.b)));
    outGlow /= maxGlow;
  } else {
    outGlow = clamp(outGlow, vec3(0.0), vec3(2.4));
  }

  vec3 viewN = safeNormalize(vViewNormal) * (gl_FrontFacing ? 1.0 : -1.0);
  float linDepth = clamp(length(vViewPos) / 160.0, 0.0, 1.0);
  float fogIdFade = smoothstep(0.04, 0.25, fogMasks.x);

  outColor = vec4(litColor, 1.0);
  outNormalDepthId = vec4(viewN.xy * 0.5 + 0.5, linDepth, 0.85 * fogIdFade);
  outEmissive = vec4(outGlow, 0.0);
}

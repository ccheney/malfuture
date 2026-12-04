#version 300 es
precision highp float;

in vec3 vWorldPos;
in vec3 vLocalPos;
in vec3 vLocalNormal;
in vec3 vWorldNormal;
in vec3 vViewPos;
in vec3 vViewNormal;
in vec3 vColor;
in vec3 vFlags;
in float vSeed;
in float vStyleIdx;
in float vObjectId;

uniform float uHdrEnabled;

// @include ./commonLighting.glsl

void resolveBuildingPalette(int idx, out vec3 hull, out vec3 trim, out vec3 neonA, out vec3 neonB) {
  if (idx == 0) {
    // Neo-Tokyo Magenta
    hull = vec3(0.24, 0.23, 0.31); trim = vec3(0.56, 0.58, 0.66);
    neonA = vec3(1.00, 0.18, 0.62); neonB = vec3(0.18, 0.94, 1.00);
  } else if (idx == 1) {
    // Brutalist Terracotta
    hull = vec3(0.56, 0.36, 0.28); trim = vec3(0.28, 0.26, 0.27);
    neonA = vec3(1.00, 0.66, 0.18); neonB = vec3(1.00, 0.92, 0.62);
  } else if (idx == 2) {
    // Bio-Corp Ceramic
    hull = vec3(0.76, 0.78, 0.74); trim = vec3(0.22, 0.28, 0.30);
    neonA = vec3(0.20, 0.96, 0.56); neonB = vec3(0.10, 0.80, 0.78);
  } else if (idx == 3) {
    // Syndicate Crimson
    hull = vec3(0.18, 0.19, 0.23); trim = vec3(0.46, 0.20, 0.22);
    neonA = vec3(1.00, 0.22, 0.28); neonB = vec3(1.00, 0.52, 0.14);
  } else if (idx == 4) {
    // Arcology Cobalt
    hull = vec3(0.32, 0.40, 0.52); trim = vec3(0.68, 0.74, 0.82);
    neonA = vec3(0.22, 0.60, 1.00); neonB = vec3(0.82, 0.96, 1.00);
  } else if (idx == 5) {
    // Acid Ochre Yard
    hull = vec3(0.64, 0.52, 0.26); trim = vec3(0.25, 0.27, 0.31);
    neonA = vec3(0.76, 1.00, 0.22); neonB = vec3(1.00, 0.68, 0.14);
  } else if (idx == 6) {
    // Ultraviolet Market
    hull = vec3(0.24, 0.20, 0.36); trim = vec3(0.48, 0.38, 0.30);
    neonA = vec3(0.68, 0.32, 1.00); neonB = vec3(1.00, 0.36, 0.56);
  } else if (idx == 7) {
    // Chalk Solar-Tech
    hull = vec3(0.74, 0.71, 0.64); trim = vec3(0.34, 0.38, 0.44);
    neonA = vec3(1.00, 0.82, 0.28); neonB = vec3(0.28, 0.90, 0.88);
  } else if (idx == 8) {
    // Verdigris Foundry
    hull = vec3(0.25, 0.38, 0.36); trim = vec3(0.58, 0.34, 0.22);
    neonA = vec3(1.00, 0.42, 0.12); neonB = vec3(0.34, 0.95, 0.68);
  } else {
    // Stealth Blacknet
    hull = vec3(0.16, 0.18, 0.21); trim = vec3(0.30, 0.34, 0.39);
    neonA = vec3(0.95, 0.18, 0.24); neonB = vec3(0.34, 0.72, 1.00);
  }
}

layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outNormalDepthId;
layout(location = 2) out vec4 outEmissive;

void main() {
  if (uIgnoreFog < 0.5) {
    vec2 groundUv = clamp(vWorldPos.xz / uMapWorldSize, 0.001, 0.999);
    if (texture(uFogTex, groundUv).r < 0.08) discard;
  }

  float seedRand = fract(sin(vSeed * 12.9898) * 43758.5453);
  vec3 baseColor = vColor;

  vec3 pHull = baseColor;
  vec3 pTrim = baseColor;
  vec3 pNeonA = vec3(0.18, 0.94, 1.00);
  vec3 pNeonB = vec3(1.00, 0.66, 0.18);
  if (vStyleIdx >= -0.5 && vFlags.z > 0.5) {
    resolveBuildingPalette(int(floor(vStyleIdx + 0.5)), pHull, pTrim, pNeonA, pNeonB);
    if (vFlags.z < 1.5) baseColor = pHull * mix(0.90, 1.10, seedRand);
    else if (vFlags.z < 2.5) baseColor = pTrim * mix(0.90, 1.10, seedRand);
    else if (vFlags.z < 3.5) baseColor = pNeonA;
    else baseColor = pNeonB;
  }

  // Procedural multi-floor cyberpunk facade window grids (office blocks, ribbon towers, Kowloon habs, corporate slits)
  vec3 windowGlow = vec3(0.0);
  float windowMask = 0.0;
  vec3 absLN = abs(normalize(vLocalNormal));
  if (
    vStyleIdx >= -0.5 &&
    vFlags.x < 0.15 &&
    vFlags.z > 0.5 &&
    vFlags.z < 2.5 &&
    abs(vWorldNormal.y) < 0.30 &&
    max(absLN.x, absLN.z) > 0.65 &&
    vLocalPos.y > 0.42
  ) {
    float facadeU = absLN.x > absLN.z ? vLocalPos.z : vLocalPos.x;
    float facadeV = vLocalPos.y;
    int winStyle = int(mod(floor(vStyleIdx + 0.5) + floor(seedRand * 4.0), 4.0));

    float colScale = winStyle == 1 ? 1.85 : (winStyle == 2 ? 4.2 : (winStyle == 3 ? 2.4 : 3.2));
    float rowScale = winStyle == 1 ? 2.6 : (winStyle == 2 ? 3.4 : (winStyle == 3 ? 1.8 : 2.8));
    vec2 winUv = vec2(facadeU * colScale, facadeV * rowScale);
    vec2 cell = floor(winUv);
    vec2 fUv = fract(winUv);

    vec2 frameMin = winStyle == 1 ? vec2(0.08, 0.24) : (winStyle == 3 ? vec2(0.24, 0.14) : vec2(0.18, 0.22));
    float inPane = step(frameMin.x, fUv.x) * step(fUv.x, 1.0 - frameMin.x)
      * step(frameMin.y, fUv.y) * step(fUv.y, 1.0 - frameMin.y);

    if (inPane > 0.5) {
      float faceSide = absLN.x > absLN.z ? (vLocalNormal.x > 0.0 ? 11.0 : 23.0) : (vLocalNormal.z > 0.0 ? 37.0 : 53.0);
      float cellHash = fract(sin(dot(cell, vec2(127.1, 311.7)) + vSeed * 19.3 + faceSide) * 43758.5453);
      float colorHash = fract(cellHash * 7.13 + seedRand * 3.7);

      // Street-level ground lobby windows slightly warmer/busier
      float lobbyBonus = vLocalPos.y < 0.85 ? 0.18 : 0.0;
      float occThresh = clamp(mix(0.36, 0.70, uWeatherNight) + lobbyBonus, 0.0, 0.90);

      // Subtle slow room-switch toggle on only ~4% of occupied rooms (zero strobe)
      float isToggleRoom = step(0.955, fract(cellHash * 17.3));
      float switchWave = smoothstep(0.35, 0.58, sin(uTime * 0.22 + cellHash * 41.0));
      float isLit = cellHash < occThresh ? (1.0 - isToggleRoom * 0.85 * switchWave) : 0.0;

      // Realistic cyberpunk interior tones + ~22% district neon accent rooms
      vec3 warmGold = vec3(1.00, 0.76, 0.38);
      vec3 warmIvory = vec3(1.00, 0.91, 0.76);
      vec3 coolFluoro = vec3(0.74, 0.94, 1.00);
      vec3 roomCol = colorHash < 0.38
        ? warmGold
        : colorHash < 0.64
          ? warmIvory
          : colorHash < 0.80
            ? coolFluoro
            : (colorHash < 0.90 ? pNeonA : pNeonB);

      // Subtle top-down blind shade inside lit glass vs dark tinted unlit glass
      float paneGrad = mix(0.76, 1.08, fUv.y);
      vec3 darkGlass = uInkColor * 1.15 + vec3(0.04, 0.07, 0.11);
      baseColor = mix(darkGlass, roomCol * paneGrad, isLit);
      windowMask = isLit;
      float wInt = mix(0.45, 1.18, uWeatherNight) * (0.85 + 0.30 * fract(cellHash * 3.9));
      windowGlow = roomCol * paneGrad * (isLit * wInt);
    }
  }

  if (windowMask < 0.1 && vFlags.y > 0.15 && vFlags.x < 0.15) {
    float brushVar;
    float panelInk = sampleTriplanarPanelInk(vLocalPos, vLocalNormal, brushVar);
    baseColor *= mix(0.93, 1.05, brushVar);
    baseColor = mix(baseColor, uInkColor, (1.0 - panelInk) * 0.68);
  } else if (vFlags.x < 0.15 && vStyleIdx < -0.5) {
    // Natural foliage & rock tonal variety across 400+ instanced trees/bushes/rocks
    baseColor *= mix(0.89, 1.11, seedRand);
  }

  // Snow accumulation on rooftops, trees & rocks + rain wetness
  if (vFlags.x < 0.2) {
    float propSnow = 0.0;
    if (uWeatherSnow > 0.005) {
      propSnow = smoothstep(0.40, 0.82, vWorldNormal.y) * clamp(uWeatherSnow * 0.90, 0.0, 0.90);
      baseColor = mix(baseColor, vec3(0.88, 0.93, 0.98), propSnow);
    }
    if (uWeatherWetness > 0.005) {
      baseColor *= mix(1.0, 0.82, uWeatherWetness * (1.0 - propSnow));
    }
  }

  vec2 fogMasks;
  vec3 litColor = computeComicLighting(baseColor, vWorldPos, vWorldNormal, vViewPos, vFlags.y, fogMasks);
  if (uWeatherLightning > 0.01) {
    litColor += vec3(0.75, 0.85, 1.0) * (uWeatherLightning * 0.16 * fogMasks.x);
  }

  vec3 emissiveColor = windowGlow;
  if (windowMask > 0.1) {
    litColor = mix(litColor, min(windowGlow * 1.12, vec3(1.0)), 0.78);
  }
  if (vFlags.x > 0.1) {
    // Mostly rock-steady cyberpunk neon; ~8% of signs exhibit a subtle ballast dip every ~7-15s
    float signHash = fract(vSeed * 13.7 + floor(vLocalPos.y * 1.1 + 0.5) * 2.9);
    float steadyHum = 0.96 + 0.04 * sin(uTime * 1.6 + vSeed * 23.0);
    float dipWave = sin(uTime * 0.62 + signHash * 31.0);
    float ballastDip = signHash > 0.92
      ? mix(0.28, 1.0, smoothstep(-0.88, -0.74, dipWave))
      : 1.0;
    float emissiveAmt = vFlags.x * steadyHum * ballastDip * (1.0 + uWeatherNight * 1.15);
    vec3 satEmissive = baseColor * clamp(emissiveAmt, 0.85, 1.65);
    litColor = mix(litColor, satEmissive, clamp(emissiveAmt * 0.52, 0.0, 0.86));
    emissiveColor += baseColor * min(emissiveAmt, 1.85);
  }

  float fogVis = fogMasks.x * mix(0.25, 1.0, fogMasks.y);
  vec3 outGlow = emissiveColor * fogVis;
  litColor = mix(litColor, outGlow, clamp(vFlags.x * 0.35, 0.0, 0.45) * fogVis);
  vec3 cloudEmissive = vec3(0.0);
  vec3 fogCloudCol = fogMasks.x < 0.999 ? sampleFogCloud(vWorldPos, cloudEmissive) : vec3(0.0);
  litColor = mix(fogCloudCol, litColor, fogMasks.x);
  outGlow += cloudEmissive * (1.0 - fogMasks.x);

  float maxLit = max(1.0, max(litColor.r, max(litColor.g, litColor.b)));
  litColor /= maxLit;
  if (uHdrEnabled < 0.5) {
    float maxGlow = max(1.0, max(outGlow.r, max(outGlow.g, outGlow.b)));
    outGlow /= maxGlow;
  } else {
    outGlow = clamp(outGlow, vec3(0.0), vec3(2.6));
  }

  vec3 viewN = normalize(vViewNormal);
  float linDepth = clamp(length(vViewPos) / 160.0, 0.0, 1.0);
  float fogIdFade = smoothstep(0.16, 0.52, fogMasks.x);

  outColor = vec4(litColor, 1.0);
  outNormalDepthId = vec4(viewN.xy * 0.5 + 0.5, linDepth, vObjectId * fogIdFade);
  outEmissive = vec4(outGlow, 0.0);
}

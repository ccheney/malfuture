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
in vec4 vCorners;
in float vBlinkMode;
flat in float vBeaconPhase;
in float vSeed;
in float vStyleIdx;
in float vObjectId;
flat in float vSeedRand;
flat in vec3 vNeonA;
flat in vec3 vNeonB;

uniform vec4 uIntroPowerWave;

// @include ./commonLighting.glsl
// @include ./surfaceDetail.glsl

layout(location = 0) out vec4 outNormalDepthId;
layout(location = 1) out vec4 outColor;
layout(location = 2) out vec4 outEmissive;

// @include ./lampCadence.glsl
// @include ./paintedEdges.glsl

// The camera mostly sees roofs, so grey ones get a colour of their own, a pale kerb and rain stains.
vec3 paintRoof(vec3 paint, float corner, float px, vec3 local, float seed) {
  float luma = dot(paint, vec3(0.2126, 0.7152, 0.0722));
  float spread = max(paint.r, max(paint.g, paint.b)) - min(paint.r, min(paint.g, paint.b));
  float plain = (1.0 - smoothstep(0.24, 0.42, luma)) * (1.0 - smoothstep(0.10, 0.22, spread));
  if (plain < 0.01) return paint;
  float pick = fract(seed * 7.31);
  vec3 coat = pick < 0.20 ? vec3(0.42, 0.47, 0.53)
    : pick < 0.38 ? vec3(0.55, 0.34, 0.25)
    : pick < 0.54 ? vec3(0.28, 0.45, 0.46)
    : pick < 0.70 ? vec3(0.58, 0.51, 0.38)
    : pick < 0.86 ? vec3(0.37, 0.36, 0.45)
    : vec3(0.40, 0.46, 0.34);
  float stain = fogNoise3(vec3(local.xz * 2.1, seed * 31.0));
  coat *= mix(0.84, 1.06, smoothstep(0.42, 0.50, stain));
  float kerb = smoothstep(0.045, 0.045 + px, corner) * (1.0 - smoothstep(0.115, 0.115 + px, corner));
  coat = mix(coat, coat * 1.35 + 0.05, kerb);
  return mix(paint, coat, plain * 0.82);
}

// Abandoned buildings: planks nailed over some windows, black broken panes in the rest.
vec3 boardedWindow(vec2 pane, float hash) {
  vec3 broken = vec3(0.055, 0.070, 0.095);
  if (hash > 0.55) {
    float shard = step(pane.x * (0.8 + hash) + pane.y, 0.74 + 0.3 * hash);
    return mix(broken, vec3(0.20, 0.27, 0.31), shard);
  }
  float slat = (pane.y + (pane.x - 0.5) * (hash - 0.28) * 0.7) * 4.2;
  float gap = step(0.80, fract(slat));
  vec3 plank = vec3(0.46, 0.33, 0.21) * (0.78 + 0.4 * fract(sin(floor(slat) * 12.9 + hash * 91.0) * 437.5));
  return mix(plank, broken, gap);
}

// Rust runs down the walls, plaster falls off in flat patches, and moss takes the ledges and feet.
vec3 weatherRuin(vec3 paint, vec3 local, vec3 n, float seed) {
  float wall = 1.0 - smoothstep(0.30, 0.60, abs(n.y));
  vec3 at = local + seed * 37.0;
  float patches = fogNoise3(at * 1.7);
  paint = mix(paint, paint * vec3(0.62, 0.60, 0.62), smoothstep(0.55, 0.57, patches) * 0.85);
  float run = fogNoise3(vec3(at.x * 5.3, at.y * 0.42, at.z * 5.3));
  paint = mix(paint, vec3(0.42, 0.20, 0.10), smoothstep(0.60, 0.64, run) * wall * 0.70);
  float damp = fogNoise3(at * 3.1 + 11.0);
  float ledge = max((1.0 - wall) * step(0.0, n.y) * 0.62, 1.0 - smoothstep(0.10, 0.75, local.y));
  return mix(paint, vec3(0.27, 0.36, 0.15), smoothstep(0.60, 0.63, damp * 0.7 + ledge * 0.40) * 0.8);
}

void main() {
  float pixel = length(fwidth(vLocalPos)) * 0.6;
  SkinFrame frame = SkinFrame(dFdx(vLocalPos), dFdy(vLocalPos), dFdx(vWorldPos), dFdy(vWorldPos));
  vec2 fogMasks = sampleFogMasks(vWorldPos);
  // Keep ground clutter, trees, and low structures hidden in unexplored fog, while letting tall neutral
  // skyscrapers (y > 4.5) rise gradually out of the deep volumetric mist bed (base fully swallowed by fog).
  bool isTallBuildingSilhouette =
    fogMasks.x < 0.008 && vStyleIdx >= -0.5 && vFlags.z > 0.5 && vFlags.z < 2.5 && vWorldPos.y > 4.5;
  if (fogMasks.x < 0.008 && !isTallBuildingSilhouette) discard;
  if (isTallBuildingSilhouette) {
    vec3 viewN = safeNormalize(vViewNormal);
    float linDepth = clamp(length(vViewPos) / 160.0, 0.0, 1.0);
    float peek = smoothstep(4.5, 9.5, vWorldPos.y);
    float rim = max(dot(safeNormalize(vWorldNormal), uSunDir), 0.0);
    vec3 silCol = mix(vec3(0.056, 0.068, 0.092), vec3(0.024, 0.032, 0.052), uWeatherNight)
                + vec3(0.048, 0.056, 0.072) * rim * peek;
    outColor = vec4(silCol, 1.0);
    outNormalDepthId = fogMaskedNormalDepth(viewN, linDepth, vWorldPos, 0.0, peek);
    outEmissive = vec4(0.0);
    return;
  }

  if (vStyleIdx < -1.01) {
    // Screen-door canopy cutaway. Keep a few brush strokes of the tree
    // and its shadow when a visible unit passes under the branches.
    float ink = fract(dot(floor(gl_FragCoord.xy), vec2(0.4375, 0.8125)));
    if (ink > 2.0 + vStyleIdx) discard;
  }
  float seedRand = vSeedRand;
  bool isDead = abs(vStyleIdx - 10.0) < 0.5;
  vec3 baseColor = vColor;
  vec3 pNeonA = vNeonA;
  vec3 pNeonB = vNeonB;

  // Procedural multi-floor cyberpunk facade window grids (office blocks, ribbon towers, Kowloon habs, corporate slits)
  vec3 windowGlow = vec3(0.0);
  float windowMask = 0.0;
  vec3 absLN = abs(safeNormalize(vLocalNormal));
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
      // Whole floors sit dark between busy ones, so a tower reads as stacked storeys and not as static.
      float floorHash = fract(sin(cell.y * 71.7 + vSeed * 9.1) * 9631.7);
      float occThresh = clamp(mix(0.30, 0.50, uWeatherNight) * (floorHash < 0.34 ? 0.24 : 1.18) + lobbyBonus, 0.0, 0.90);

      // Subtle slow room-switch toggle on only ~4% of occupied rooms (zero strobe); dead props stay dark
      float isToggleRoom = step(0.955, fract(cellHash * 17.3));
      float switchWave = smoothstep(0.35, 0.58, sin(uTime * 0.22 + cellHash * 41.0));
      float isLit = isDead ? 0.0 : (cellHash < occThresh ? (1.0 - isToggleRoom * 0.85 * switchWave) : 0.0);

      // Realistic cyberpunk interior tones + ~22% district neon accent rooms
      // On Solarpunk maps, warm stained-glass amber/parchment & serene aquamarine conservatory windows
      vec3 warmGold = uSolarpunkMode > 0.5 ? vec3(0.94, 0.77, 0.42) : vec3(1.00, 0.68, 0.27);
      vec3 warmIvory = uSolarpunkMode > 0.5 ? vec3(0.96, 0.91, 0.80) : vec3(1.00, 0.83, 0.55);
      vec3 coolFluoro = uSolarpunkMode > 0.5 ? vec3(0.36, 0.79, 0.72) : vec3(0.50, 0.86, 1.00);
      vec3 roomCol = colorHash < 0.38
        ? warmGold
        : colorHash < 0.64
          ? warmIvory
          : colorHash < 0.80
            ? coolFluoro
            : (colorHash < 0.90 ? pNeonA : pNeonB);

      // Subtle top-down blind shade inside lit glass vs dark tinted unlit glass
      float paneGrad = mix(0.76, 1.08, fUv.y);
      vec3 darkGlass = isDead
        ? boardedWindow(fUv, cellHash)
        : (uSolarpunkMode > 0.5
          ? (uInkColor * 0.95 + vec3(0.08, 0.16, 0.19))
          : (uInkColor * 1.15 + vec3(0.04, 0.07, 0.11)));
      baseColor = mix(darkGlass, roomCol * paneGrad, isLit);
      windowMask = isLit;
      float wInt = (uSolarpunkMode > 0.5 ? mix(0.20, 1.05, uWeatherNight) : mix(0.45, 1.05, uWeatherNight))
        * (0.85 + 0.30 * fract(cellHash * 3.9));
      windowGlow = isDead ? vec3(0.0) : roomCol * paneGrad * (isLit * wInt);
    }
  }

  if (windowMask < 0.1 && vFlags.y > 0.15 && vFlags.x < 0.15) {
    float brushVar;
    float panelInk = sampleTriplanarPanelInk(vLocalPos, vLocalNormal, brushVar);
    baseColor *= mix(0.93, 1.05, brushVar);
    baseColor = mix(baseColor, uInkColor, (1.0 - panelInk) * 0.34);
  } else if (vFlags.x < 0.15 && vStyleIdx < -0.5) {
    // Natural foliage & rock tonal variety across 400+ instanced trees/bushes/rocks
    baseColor *= mix(0.89, 1.11, seedRand);
  }

  float corner = cornerDistance(vCorners);
  if (vFlags.x < 0.15 && windowMask < 0.1) {
    baseColor = liftBlacks(baseColor);
    if (!isDead && vStyleIdx >= -0.5 && vWorldNormal.y > 0.9 && vLocalPos.y > 0.9)
      baseColor = paintRoof(baseColor, corner, pixel, vLocalPos, seedRand);
  }
  if (vFlags.x < 0.15 && windowMask < 0.1) {
    bool built = vStyleIdx >= -0.5;
    baseColor = weatherSkin(baseColor, vLocalPos, vLocalNormal, vWorldNormal, frame, step(0.30, vFlags.y), built ? 9.0 : 5.0, seedRand);
    if (!built) {
      // Anything greener than it is red or blue is a leaf.
      gThin = 0.62 * smoothstep(0.0, 0.10, baseColor.g - max(baseColor.r, baseColor.b)) * (1.0 - uWeatherSnow);
      gRough = max(gRough, 0.72);
    }
  } else if (windowMask < 0.1 || uWeatherNight < 0.5) {
    gRough = 0.12; // panes
  }
  if (vFlags.x < 0.15 && windowMask < 0.1)
    baseColor = paintEdges(baseColor, corner, pixel, vLocalPos, vWorldNormal, smoothstep(0.12, 0.3, vFlags.y));

  if (isDead) baseColor = weatherRuin(baseColor, vLocalPos, vWorldNormal, seedRand);

  // Snow accumulation on rooftops, trees & rocks + rain wetness
  if (vFlags.x < 0.2) {
    baseColor = laySnow(baseColor, corner, pixel, vLocalPos, vWorldNormal.y, clamp(uWeatherSnow, 0.0, 1.0));
    if (uWeatherWetness > 0.005) {
      baseColor *= mix(1.0, 0.82, uWeatherWetness * (1.0 - clamp(uWeatherSnow, 0.0, 1.0)));
    }
  }

  float unusedShadow;
  float specWeight = isDead ? vFlags.y * 0.30 : vFlags.y;
  vec3 litColor = computeComicLighting(baseColor, vWorldPos, vWorldNormal, vViewPos, specWeight, fogMasks, unusedShadow);
  // Skylight bouncing off adjacent façades. Keep the inked shadows but
  // let painted timber, hanging textiles and recessed balconies read in them.
  float skyBounce = (1.0-smoothstep(.0,.89,vWorldNormal.y)) * (1.0-uWeatherNight*.74);
  litColor += baseColor * vec3(.129,.157,.18) * skyBounce * mix(.44,1.0,fogMasks.y);
  if (uWeatherLightning > 0.01) {
    litColor += vec3(0.75, 0.85, 1.0) * (uWeatherLightning * 0.16 * fogMasks.x);
  }

  vec3 emissiveColor = isDead ? vec3(0.0) : windowGlow;
  if (!isDead && windowMask > 0.1) {
    litColor = mix(litColor, min(windowGlow * 1.12, vec3(1.0)), 0.78);
  }
  if (!isDead && vFlags.x > 0.1) {
    int blinkMode = int(floor(vBlinkMode + 0.5));
    float cadence = 1.0;
    if (blinkMode > 0) {
      cadence = evaluateLamp(blinkMode, uTime, vWorldPos, vLocalPos, vSeed, vBeaconPhase);
    } else if (uSolarpunkMode > 0.5) {
      // Calm, steady Solarpunk solar-lantern & bioluminescent breathing (zero dying-neon ballast flicker)
      cadence = 0.95 + 0.05 * sin(uTime * 1.1 + vSeed * 19.0);
    } else {
      // Mostly rock-steady cyberpunk neon; ~8% of signs exhibit a subtle ballast dip every ~7-15s
      float signHash = fract(vSeed * 13.7 + floor(vLocalPos.y * 1.1 + 0.5) * 2.9);
      float steadyHum = 0.96 + 0.04 * sin(uTime * 1.6 + vSeed * 23.0);
      float dipWave = sin(uTime * 0.62 + signHash * 31.0);
      float ballastDip = signHash > 0.92
        ? mix(0.28, 1.0, smoothstep(-0.88, -0.74, dipWave))
        : 1.0;
      cadence = steadyHum * ballastDip;
    }
    float emissiveAmt = vFlags.x * cadence * (1.0 + uWeatherNight * 1.15);
    // Blinking faces need the wide range to read as off; unflagged faces keep the original 0.85-1.65 look.
    vec3 satEmissive = blinkMode > 0
      ? baseColor * clamp(emissiveAmt, 0.18, 1.75)
      : baseColor * clamp(emissiveAmt, 0.85, 1.65);
    litColor = mix(litColor, satEmissive, clamp(emissiveAmt * 0.52, 0.0, 0.86));
    emissiveColor += baseColor * min(emissiveAmt, 1.85);
  }

  float introWave = computeIntroPowerWaveScale(vWorldPos, uIntroPowerWave);
  float fogVis = fogMasks.x * mix(0.48, 1.0, fogMasks.y);
  vec3 outGlow = emissiveColor * introWave * fogVis + gGlint;
  if (!isDead) {
    litColor = mix(litColor, outGlow, clamp(vFlags.x * 0.35, 0.0, 0.45) * fogVis);
  }
  vec3 cloudEmissive = vec3(0.0);
  vec3 fogCloudCol = fogMasks.x < 0.999 ? sampleFogCloud(vWorldPos, cloudEmissive) : vec3(0.0);
  litColor = mix(fogCloudCol, litColor, fogMasks.x);
  outGlow += cloudEmissive * (1.0 - fogMasks.x);

  float maxLit = max(1.0, max(litColor.r, max(litColor.g, litColor.b)));
  litColor /= maxLit;
  outGlow = capGlow(outGlow);

  vec3 viewN = safeNormalize(vViewNormal);
  float linDepth = clamp(length(vViewPos) / 160.0, 0.0, 1.0);

  outColor = vec4(litColor, 1.0);
  outNormalDepthId = fogMaskedNormalDepth(viewN, linDepth, vWorldPos, vObjectId, fogMasks.x);
  outEmissive = vec4(isDead ? vec3(0.0) : outGlow, 0.5 * partsAreFine(pixel));
}

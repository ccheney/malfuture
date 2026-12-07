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

layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outNormalDepthId;
layout(location = 2) out vec4 outEmissive;

// 1. Obstruction beacons blinking at 40 cycles/minute (40 / 60 = 0.6667 Hz).
// beaconPhase comes from the instance origin and matches the pre-bloom halo sprite.
float blinkBeacon40Cpm(float t, float beaconPhase) {
  float phase = fract(t * 0.6667 + beaconPhase);
  float rise = smoothstep(0.0, 0.08, phase);
  float fall = 1.0 - smoothstep(0.24, 0.42, phase);
  return mix(0.08, 1.48, rise * fall);
}

// 2. Sequential strobes firing in phase order along pylon/utility runs
float blinkSequentialStrobe(float t, vec3 worldPos, float seed) {
  float corridorPhase = dot(worldPos.xz, vec2(0.048, 0.042)) + fract(seed * 0.13) * 0.08;
  float wave = fract(t * 1.15 - corridorPhase);
  float pulse = smoothstep(0.0, 0.05, wave) * (1.0 - smoothstep(0.12, 0.24, wave));
  return mix(0.14, 1.55, pulse);
}

// 3. Dying/flickering neon sign letters
float blinkDyingNeon(float t, vec3 localPos, float seed) {
  float letterCell = floor(localPos.x * 4.2 + 0.5) + floor(localPos.y * 2.6 + 0.5) * 7.0 + floor(localPos.z * 3.1 + 0.5) * 13.0;
  float letterHash = fract(sin(letterCell * 17.31 + seed * 43.17) * 43758.5453);
  if (letterHash < 0.58) {
    return 0.94 + 0.06 * sin(t * 9.0 + letterHash * 19.0);
  }
  if (letterHash > 0.90) {
    float spark = step(0.96, fract(sin(floor(t * 7.0) * 12.9898 + letterHash * 91.7) * 43758.5453));
    return mix(0.05, 0.72, spark);
  }
  float cycle = sin(t * (0.85 + letterHash * 0.9) + letterHash * 37.0);
  float buzz = fract(sin(floor(t * 18.0) * 78.233 + letterHash * 53.1) * 43758.5453);
  float onWindow = smoothstep(-0.25, 0.15, cycle);
  return mix(0.08, 1.18, onWindow * step(0.24, buzz));
}

// 4. Valve indicator lights (double-pulse telemetry heartbeat)
float blinkValveIndicator(float t, vec3 localPos, float seed) {
  float valveHash = fract(sin(dot(floor(localPos * 2.0 + 0.5), vec3(13.7, 29.3, 41.1)) + seed * 11.3) * 43758.5453);
  float cycle = fract(t * 0.8 + valveHash);
  float pip1 = step(0.04, cycle) * (1.0 - step(0.14, cycle));
  float pip2 = step(0.22, cycle) * (1.0 - step(0.32, cycle));
  return mix(0.22, 1.42, max(pip1, pip2));
}

// 5. Traveling energy/fluid pulse down pipeline props
float blinkPipelinePulse(float t, vec3 worldPos, vec3 localPos, float seed) {
  float flowCoord = dot(worldPos.xz, vec2(0.45, 0.45)) + (localPos.x + localPos.z) * 0.25;
  float wave = 0.5 + 0.5 * sin(flowCoord * 3.14159 - t * 3.2 + fract(seed * 0.23) * 1.5);
  float pulse = pow(max(wave, 1e-5), 2.2);
  return mix(0.32, 1.55, pulse);
}

float evaluatePropBlink(int mode, float t, vec3 worldPos, vec3 localPos, float seed) {
  if (mode == 1) return blinkBeacon40Cpm(t, vBeaconPhase);
  if (mode == 2) return blinkSequentialStrobe(t, worldPos, seed);
  if (mode == 3) return blinkDyingNeon(t, localPos, seed);
  if (mode == 4) return blinkValveIndicator(t, localPos, seed);
  if (mode == 5) return blinkPipelinePulse(t, worldPos, localPos, seed);
  return 1.0;
}

void main() {
  vec2 fogMasks = sampleFogMasks(vWorldPos);
  if (fogMasks.x < 0.008) discard;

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
      float occThresh = clamp(mix(0.36, 0.70, uWeatherNight) + lobbyBonus, 0.0, 0.90);

      // Subtle slow room-switch toggle on only ~4% of occupied rooms (zero strobe); dead props stay dark
      float isToggleRoom = step(0.955, fract(cellHash * 17.3));
      float switchWave = smoothstep(0.35, 0.58, sin(uTime * 0.22 + cellHash * 41.0));
      float isLit = isDead ? 0.0 : (cellHash < occThresh ? (1.0 - isToggleRoom * 0.85 * switchWave) : 0.0);

      // Realistic cyberpunk interior tones + ~22% district neon accent rooms
      // On Solarpunk maps, warm stained-glass amber/parchment & serene aquamarine conservatory windows
      vec3 warmGold = uSolarpunkMode > 0.5 ? vec3(0.94, 0.77, 0.42) : vec3(1.00, 0.76, 0.38);
      vec3 warmIvory = uSolarpunkMode > 0.5 ? vec3(0.96, 0.91, 0.80) : vec3(1.00, 0.91, 0.76);
      vec3 coolFluoro = uSolarpunkMode > 0.5 ? vec3(0.36, 0.79, 0.72) : vec3(0.74, 0.94, 1.00);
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
        ? (uInkColor * 1.05 + vec3(0.025, 0.03, 0.038))
        : (uSolarpunkMode > 0.5
          ? (uInkColor * 0.95 + vec3(0.08, 0.16, 0.19))
          : (uInkColor * 1.15 + vec3(0.04, 0.07, 0.11)));
      baseColor = mix(darkGlass, roomCol * paneGrad, isLit);
      windowMask = isLit;
      float wInt = (uSolarpunkMode > 0.5 ? mix(0.20, 1.05, uWeatherNight) : mix(0.45, 1.18, uWeatherNight))
        * (0.85 + 0.30 * fract(cellHash * 3.9));
      windowGlow = isDead ? vec3(0.0) : roomCol * paneGrad * (isLit * wInt);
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

  // Dead/abandoned style: desaturate, fracture-weather, and add base soot across hull, trim, and unstyled props
  if (isDead) {
    float deadLuma = dot(baseColor, vec3(0.2126, 0.7152, 0.0722));
    baseColor = mix(baseColor, vec3(deadLuma), 0.55);
    vec3 grimeSample = texture(uPanelInkTex, vWorldPos.xz * 0.14 + vec2(vLocalPos.y * 0.18, vSeed * 0.13)).rgb;
    float crackMask = mix(0.78, 1.0, grimeSample.g);
    float grimePatch = mix(0.84, 1.0, grimeSample.b);
    float baseSoot = 1.0 - clamp(1.0 - vLocalPos.y * 0.28, 0.0, 1.0) * 0.18;
    baseColor *= crackMask * grimePatch * baseSoot * 0.86;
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

  float unusedShadow;
  float specWeight = isDead ? vFlags.y * 0.30 : vFlags.y;
  vec3 litColor = computeComicLighting(baseColor, vWorldPos, vWorldNormal, vViewPos, specWeight, fogMasks, unusedShadow);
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
      cadence = evaluatePropBlink(blinkMode, uTime, vWorldPos, vLocalPos, vSeed);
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
  float fogVis = fogMasks.x * mix(0.25, 1.0, fogMasks.y);
  vec3 outGlow = emissiveColor * introWave * fogVis;
  if (!isDead) {
    litColor = mix(litColor, outGlow, clamp(vFlags.x * 0.35, 0.0, 0.45) * fogVis);
  }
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

  vec3 viewN = safeNormalize(vViewNormal);
  float linDepth = clamp(length(vViewPos) / 160.0, 0.0, 1.0);
  float fogIdFade = smoothstep(0.16, 0.52, fogMasks.x);

  outColor = vec4(litColor, 1.0);
  outNormalDepthId = vec4(viewN.xy * 0.5 + 0.5, linDepth, vObjectId * fogIdFade);
  outEmissive = isDead ? vec4(0.0) : vec4(outGlow, 0.0);
}

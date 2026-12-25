// The fog-of-war smoke march. The reduced-size smoke pass and the composite's own per-pixel march share it.
uniform sampler2D uFogTex;
uniform sampler2D uCityGlowTex;
uniform sampler3D uSmokeNoise3D;
uniform sampler2D uHeightFieldTex;
uniform float uHasHeightField;
uniform mat4 uInvViewProj;
uniform float uCameraHeight;

const float FOG_VOL_MIN_Y = -0.4;
const float FOG_VOL_MAX_Y = 14.5;

// How far apart in depth two pixels may lie and still share their smoke, in the units of the depth texture.
float smokeReach(float depth) {
  return (0.9 + depth * 2.4) / 160.0;
}

float sampleObstacleHeight(vec2 xz, float invMap) {
  if (uHasHeightField < 0.5) return 0.0;
  vec2 uv = clamp(xz * invMap, 0.002, 0.998);
  vec2 hf = texture(uHeightFieldTex, uv).rg;
  return mix(-2.0, 22.0, max(hf.r, hf.g));
}

// Compute outward + swirling whip vector along an active fog-clearing wave using uFogTex.r gradient
vec2 computeClearWhipDir(vec2 xz, float invMap, out vec2 outOutward) {
  float eps = 2.4 * invMap;
  vec2 uv = clamp(xz * invMap, 0.004, 0.996);
  float fE = texture(uFogTex, uv + vec2(eps, 0.0)).r;
  float fW = texture(uFogTex, uv - vec2(eps, 0.0)).r;
  float fN = texture(uFogTex, uv + vec2(0.0, eps)).r;
  float fS = texture(uFogTex, uv - vec2(0.0, eps)).r;
  // Points from bright revealed vision OUTWARD into the retreating fog wall
  vec2 g = vec2(fW - fE, fS - fN);
  float len2 = dot(g, g);
  outOutward = len2 > 1e-6 ? g * inversesqrt(len2) : vec2(0.707, 0.707);
  return vec2(-outOutward.y, outOutward.x); // swirling tangent around the clearing front
}

// Continuous 3D volumetric smoke density combining:
//  - Slow, monumental 0.20x-speed drift across 3 non-aligned pyroclastic cloud scales (zero UV warping)
//  - Ragged organic multi-scale smoke border (breaks up circular unit vision arcs into curling smoke tongues)
//  - Active billowing, outward-whipping, fractal-dissolving reveal wave driven by uFogTex.r - uFogTex.g!
float sampleSmokeVolume(
  vec3 p,
  float t,
  float invMap,
  float detailWeight,
  float obsLift,
  out float outHNorm,
  out float outIsBillow,
  out float outClearPulse
) {
  vec2 fuv = clamp(p.xz * invMap, 0.001, 0.999);
  vec2 fogRG = texture(uFogTex, fuv).rg;
  float fVis = fogRG.r;
  float fSmoke = fogRG.g;
  // Active dissipation pulse (> 0 while smoke is billowing & whipping away behind newly revealed terrain!)
  outClearPulse = clamp(fVis - fSmoke, 0.0, 1.0);
  outHNorm = 1.0;
  outIsBillow = 0.0;

  // Early exit if completely clear of both static shroud and active clearing trails
  if (fVis > 0.56 && fSmoke > 0.56) return 0.0;

  // Non-aligned rotation matrices so the 3 cloud scales drift in independent directions & speeds
  const mat2 R1 = mat2( 0.799, -0.602,  0.602,  0.799); // 37 deg
  const mat2 R2 = mat2( 0.616,  0.788, -0.788,  0.616); // -52 deg

  // Broad weather map (~130u scale) + ragged organic smoke-border fingers (breaks up circular unit vision!)
  vec2 pMacro = p.xz - vec2(0.32, 0.18) * t;
  vec4 nMacro = texture(uSmokeNoise3D, vec3(pMacro * 0.0095, (p.y - t * 0.16) * 0.022));
  float stormFront = smoothstep(0.18, 0.84, nMacro.r);
  float clearWave = smoothstep(0.02, 0.35, outClearPulse);

  // Nothing reaches above the tallest dome this column allows, wherever the ragged border falls.
  float deckTop = mix(5.8, FOG_VOL_MAX_Y, stormFront);
  float highest = deckTop + obsLift + clearWave * 2.8;
  if (p.y - FOG_VOL_MIN_Y > 1.0502 * max(highest - FOG_VOL_MIN_Y, 1.0)) return 0.0;

  // Ragged multi-scale smoke rim: pushes irregular billowing tongues & receding bays across the fog border
  float borderLobe = 0.5;
  float borderWisp = 0.5;
  float edgeMask = fVis;
  float activeMask = fSmoke;
  // The rim moves the mask by at most 0.204. This deep in the shroud, all that depends on it is at its limit anyway.
  if (fVis > 0.08 || clearWave > 0.0) {
    borderLobe = texture(uSmokeNoise3D, vec3((p.xz - vec2(-0.18, 0.24) * t) * 0.022, p.y * 0.04)).r;
    borderWisp = texture(uSmokeNoise3D, vec3((p.xz + vec2(0.28, -0.20) * t) * 0.068, p.y * 0.08 - t * 0.35)).g;
    float edgePerturb = ((borderLobe * 0.62 + borderWisp * 0.38) - 0.50) * 0.34;
    // Slightly wider raggedness at mid-height so upper smoke tendrils curl naturally past the ground line
    edgeMask = clamp(fVis + edgePerturb * (0.75 + 0.45 * smoothstep(1.0, 7.5, p.y)), 0.0, 1.0);
    activeMask = clamp(fSmoke + edgePerturb * 0.85, 0.0, 1.0);
  }
  float staticShroud = 1.0 - smoothstep(0.05, 0.46, edgeMask);

  // Active clearing smoke whip: pushes & curls dissolving smoke OUTWARD, SIDEWAYS & UPWARD as a unit clears it!
  vec3 sp = p;
  if (clearWave > 0.005) {
    vec2 outDir;
    vec2 tanDir = computeClearWhipDir(p.xz, invMap, outDir);
    float swirlSign = borderWisp > 0.48 ? 1.0 : -1.0;
    float gust = outClearPulse * (0.65 + 0.70 * borderWisp);
    // Smoke surges outward away from unit, whips in curling tendrils, and billows upward as it evaporates!
    sp.xz -= outDir * (gust * 6.8) + tanDir * (gust * swirlSign * 4.8 * (borderLobe - 0.25));
    sp.y -= gust * 4.2;
  }

  // Active smoke presence combines static ragged shroud + lingering dissipating clearing billows
  float smokePresence = max(staticShroud, (1.0 - smoothstep(0.05, 0.56, activeMask)) * clearWave);
  if (smokePresence < 0.005) return 0.0;

  // Cloud deck ceiling rises organically into towering pyroclastic domes (+ billowing surge on clearing!)
  float borderRise = smoothstep(0.0, 0.36, smokePresence);
  float domeTop = deckTop * mix(0.26, 1.0, borderRise) + obsLift + clearWave * 2.8;
  outHNorm = clamp((p.y - FOG_VOL_MIN_Y) / max(domeTop - FOG_VOL_MIN_Y, 1.0), 0.0, 1.5);
  if (outHNorm > 1.05) return 0.0;

  // 1) Soft atmospheric mist bed (driven by staticShroud so revealed ground/units clear cleanly while wisps whip above!)
  float mistBed = exp(-max(p.y, 0.0) * 0.34) * smoothstep(0.02, 0.38, staticShroud) * (0.28 + 0.16 * nMacro.a);

  // Vertical dome envelope: billowing domes above the mist bed, lifting off the ground as they dissipate
  float baseLift = mix(0.0, 0.22, clearWave * smoothstep(0.08, 0.55, fSmoke));
  float vEnv = smoothstep(baseLift, baseLift + 0.16, outHNorm) * smoothstep(1.04, 0.44, outHNorm);
  float stormWeight = 0.72 + 0.28 * stormFront;
  // A billow starts at 0.14. Each layer below only carves smoke away, so stop once that is out of reach.
  if (smokePresence <= 0.02 || vEnv * stormWeight < 0.1399) return mistBed;

  // 2) Medium billowing pyroclastic cloud bodies (rigid slow drift + active clear whip)
  vec2 pMed = R1 * (sp.xz - vec2(-0.52, 0.78) * t);
  vec4 nMed = texture(uSmokeNoise3D, vec3(pMed * 0.031, (sp.y - t * 0.42) * 0.052));

  float bigShape = mix(nMed.r * 0.62 + nMed.g * 0.38, nMacro.r * 0.52 + nMed.r * 0.28 + nMed.g * 0.20, 0.55);
  if (bigShape / 0.62 * vEnv * stormWeight < 0.1399) return mistBed;

  // 3) Crisp fine cauliflower bumps & wispy tendrils
  vec2 pFine = R2 * (sp.xz - vec2(0.95, -0.68) * t);
  vec4 nFine = texture(uSmokeNoise3D, vec3(pFine * 0.088, (sp.y - t * 0.88) * 0.105));

  float fineCarve = nFine.g * 0.54 + nFine.b * 0.46;

  if (detailWeight > 0.55) {
    vec2 pMicro = sp.xz - vec2(-0.85, -0.55) * t;
    float micro = texture(uSmokeNoise3D, vec3(pMicro * 0.195, (sp.y - t * 1.25) * 0.20)).b;
    fineCarve = mix(fineCarve, fineCarve * 0.62 + micro * 0.38, smoothstep(0.55, 0.95, detailWeight));
  }

  // Fractal billow erosion: increases smoothly as fog clears so thin mist evaporates first & curling tendrils linger!
  float clearErode = clearWave * smoothstep(0.04, 0.60, fSmoke) * 0.58;
  float erodeAmt = mix(0.32, 0.48, outHNorm) + 0.08 * detailWeight + clearErode;
  float carved = clamp((bigShape - (1.0 - fineCarve) * erodeAmt) / 0.62, 0.0, 1.0);

  float billowFade = mix(1.0, smoothstep(0.60, 0.05, fSmoke), clearWave);
  float billow = smoothstep(0.14, 0.68, carved * vEnv * stormWeight)
               * smoothstep(0.02, 0.34, smokePresence) * billowFade;

  outIsBillow = billow;
  return max(mistBed, billow);
}

// Fast light-march density lookup (coarse+medium billows only, keeps 3-tap volumetric shadowing ultra fast!)
float sampleSmokeShadow(vec3 p, float t, float invMap) {
  vec2 fuv = clamp(p.xz * invMap, 0.001, 0.999);
  float shroud = 1.0 - smoothstep(0.04, 0.48, texture(uFogTex, fuv).g);
  if (shroud < 0.02 || p.y > FOG_VOL_MAX_Y) return 0.0;
  // The shadow starts at 0.24, and the noise below never exceeds 1.
  float hFade = smoothstep(FOG_VOL_MAX_Y, FOG_VOL_MAX_Y * 0.38, p.y);
  if (hFade < 0.2399) return 0.0;
  const mat2 R1 = mat2( 0.799, -0.602,  0.602,  0.799);
  float macro = texture(uSmokeNoise3D, vec3((p.xz - vec2(0.32, 0.18) * t) * 0.0095, (p.y - t * 0.16) * 0.022)).r;
  if ((macro * 0.45 + 0.55) * hFade < 0.2399) return 0.0;
  vec2 pMed = R1 * (p.xz - vec2(-0.52, 0.78) * t);
  vec4 nMed = texture(uSmokeNoise3D, vec3(pMed * 0.031, (p.y - t * 0.42) * 0.052));
  return smoothstep(0.24, 0.74, (macro * 0.45 + nMed.r * 0.35 + nMed.g * 0.20) * hFade) * shroud;
}

void smokePalette(out vec3 abyssCol, out vec3 shadowCol, out vec3 midCol, out vec3 litCol) {
  // High-contrast atmospheric smoke palette (deep charcoal soot cores, smoky slate bodies, bright silver-ash crests)
  abyssCol  = mix(vec3(0.036, 0.042, 0.058), vec3(0.018, 0.024, 0.040), uWeatherNight);
  shadowCol = mix(vec3(0.105, 0.118, 0.145), vec3(0.052, 0.066, 0.095), uWeatherNight);
  midCol    = mix(vec3(0.245, 0.265, 0.298), vec3(0.135, 0.158, 0.200), uWeatherNight);
  litCol    = mix(vec3(0.495, 0.515, 0.542), vec3(0.295, 0.330, 0.382), uWeatherNight);
  if (uSolarpunkMode > 0.5) {
    abyssCol  = mix(abyssCol,  vec3(0.036, 0.062, 0.072), 0.45);
    shadowCol = mix(shadowCol, vec3(0.108, 0.156, 0.168), 0.42);
    midCol    = mix(midCol,    vec3(0.265, 0.328, 0.330), 0.40);
    litCol    = mix(litCol,    vec3(0.525, 0.578, 0.555), 0.38);
  }
  midCol = mix(midCol, uHazeColor * mix(0.42, 0.30, uWeatherNight), 0.08);
  litCol = mix(litCol, uHazeColor * mix(0.54, 0.38, uWeatherNight), 0.10);
}

// Direction of the view ray and its distances to the ground plane and the scene. False when it never comes down.
bool smokeRay(vec2 screenUv, float centerDepth, out vec3 rayDir, out float tGround, out float sceneDist) {
  vec4 farClip = vec4(screenUv * 2.0 - 1.0, 1.0, 1.0);
  vec4 farWorld = uInvViewProj * farClip;
  rayDir = safeNormalize(farWorld.xyz / max(abs(farWorld.w), 1e-5) - uCameraPos);
  if (rayDir.y >= -0.002) return false;

  tGround = (FOG_VOL_MIN_Y - uCameraPos.y) / rayDir.y;
  sceneDist = centerDepth < 0.992 ? (centerDepth * 160.0) : max(160.0, tGround);
  return true;
}

// lit: smoke colour and how much of the surface behind still shows. glow: its city light and strongest clearing pulse.
void marchSmoke(vec2 screenUv, float centerDepth, float jitter, int steps, out vec4 lit, out vec4 glow) {
  lit = vec4(0.0, 0.0, 0.0, 1.0);
  glow = vec4(0.0);
  vec3 rayDir;
  float tGround;
  float sceneDist;
  if (!smokeRay(screenUv, centerDepth, rayDir, tGround, sceneDist)) return;
  float invMap = 1.0 / max(uMapWorldSize, 1.0);

  float tEnter = max(0.0, (FOG_VOL_MAX_Y - uCameraPos.y) / rayDir.y);
  float tExit = min(sceneDist, tGround);

  // Fast 5-point early-out checking both static shroud (r) and active clearing smoke trails (g)
  vec2 hitFogRG = texture(uFogTex, clamp((uCameraPos + rayDir * sceneDist).xz * invMap, 0.001, 0.999)).rg;
  float minFog = min(hitFogRG.r, hitFogRG.g);
  if (tExit > tEnter + 0.05) {
    vec3 p0 = uCameraPos + rayDir * tEnter;
    vec3 p1 = uCameraPos + rayDir * mix(tEnter, tExit, 0.25);
    vec3 p2 = uCameraPos + rayDir * mix(tEnter, tExit, 0.50);
    vec3 p3 = uCameraPos + rayDir * mix(tEnter, tExit, 0.75);
    vec3 p4 = uCameraPos + rayDir * tExit;
    vec2 f0 = texture(uFogTex, clamp(p0.xz * invMap, 0.001, 0.999)).rg;
    vec2 f1 = texture(uFogTex, clamp(p1.xz * invMap, 0.001, 0.999)).rg;
    vec2 f2 = texture(uFogTex, clamp(p2.xz * invMap, 0.001, 0.999)).rg;
    vec2 f3 = texture(uFogTex, clamp(p3.xz * invMap, 0.001, 0.999)).rg;
    vec2 f4 = texture(uFogTex, clamp(p4.xz * invMap, 0.001, 0.999)).rg;
    minFog = min(minFog, min(f0.r, f0.g));
    minFog = min(minFog, min(f1.r, f1.g));
    minFog = min(minFog, min(f2.r, f2.g));
    minFog = min(minFog, min(f3.r, f3.g));
    minFog = min(minFog, min(f4.r, f4.g));
  }
  if (minFog > 0.56) return;

  vec3 abyssCol;
  vec3 shadowCol;
  vec3 midCol;
  vec3 litCol;
  smokePalette(abyssCol, shadowCol, midCol, litCol);

  vec3 sunDir = safeNormalize(uSunDir);
  float nightScale = mix(0.64, 1.12, uWeatherNight);
  float detailWeight = 1.0 - smoothstep(50.0, 110.0, max(uCameraHeight, 18.0)) * 0.55;
  // 80% slower majestic atmospheric smoke animation (0.20x speed)
  float t = uTime * 0.20;

  // Smooth wide-radius obstacle lift (smoke naturally mounds softly around cliffs & skyscrapers)
  vec3 midRayP = uCameraPos + rayDir * mix(tEnter, tExit, 0.55);
  float obsLift = 0.0;
  if (uHasHeightField > 0.5) {
    float eps = 6.0;
    float hAvg = sampleObstacleHeight(midRayP.xz, invMap) * 0.32
               + (sampleObstacleHeight(midRayP.xz + vec2(eps, 0.0), invMap)
                + sampleObstacleHeight(midRayP.xz - vec2(eps, 0.0), invMap)
                + sampleObstacleHeight(midRayP.xz + vec2(0.0, eps), invMap)
                + sampleObstacleHeight(midRayP.xz - vec2(0.0, eps), invMap)) * 0.17;
    obsLift = clamp((hAvg - 2.0) * 0.28, 0.0, 2.8);
  }

  vec3 accum = vec3(0.0);
  float trans = 1.0;
  float topWeight = 0.0;
  float maxClearPulse = 0.0;
  vec3 cityGlowAccum = vec3(0.0);

  if (tExit > tEnter + 0.05) {
    float stepLen = (tExit - tEnter) / float(steps);
    for (int i = 0; i < steps; i++) {
      float marchT = tEnter + (float(i) + jitter) * stepLen;
      vec3 p = uCameraPos + rayDir * marchT;

      float hNorm;
      float isBillow;
      float clearPulse;
      float d = sampleSmokeVolume(p, t, invMap, detailWeight, obsLift, hNorm, isBillow, clearPulse);
      if (d < 0.008) continue;
      maxClearPulse = max(maxClearPulse, clearPulse);

      // 3-tap volumetric sunward self-shadowing (tall billowing puffs cast soft realistic shadows onto lower smoke!)
      float s1 = sampleSmokeShadow(p + sunDir * 1.6, t, invMap);
      float s2 = sampleSmokeShadow(p + sunDir * 4.2, t, invMap);
      float s3 = sampleSmokeShadow(p + sunDir * 8.2, t, invMap);
      float sunOD = s1 * 0.45 + s2 * 0.72 + s3 * 0.85;

      // Dual-lobe Beer-Powder multiple scattering: bright sunlit billow crests + deep dark charcoal cores
      float hClamped = clamp(hNorm, 0.0, 1.0);
      float direct = exp(-sunOD * 2.55);
      float multiScatter = exp(-sunOD * 0.58) * 0.36;
      float powder = mix(0.45, 1.38, 1.0 - exp(-d * 4.2));
      float heightAmbient = 0.22 + 0.78 * pow(hClamped, 0.78);
      // Clearing tendrils catch extra airy rim light as they thin and scatter into open air!
      float clearLift = clearPulse * 0.24 * (1.0 - d * 0.45);
      float lightVal = clamp((direct * powder + multiScatter) * heightAmbient * 1.18 + clearLift, 0.0, 1.0);

      // Realistic soft volumetric shading + subtle 22% painterly tonal grouping to sit harmoniously in MALFUTURE
      vec3 realCol = mix(abyssCol, shadowCol, smoothstep(0.0, 0.32, lightVal));
      realCol = mix(realCol, midCol, smoothstep(0.28, 0.66, lightVal));
      realCol = mix(realCol, litCol, smoothstep(0.60, 0.96, lightVal));

      vec3 paintCol = mix(abyssCol, shadowCol, smoothstep(0.16, 0.28, lightVal));
      paintCol = mix(paintCol, midCol, smoothstep(0.42, 0.56, lightVal));
      paintCol = mix(paintCol, litCol, smoothstep(0.70, 0.84, lightVal));
      vec3 smokeCol = mix(realCol, paintCol, 0.22);

      // Dense billow cores darken realistically into brooding charcoal smoke
      float darkCore = smoothstep(0.38, 0.82, isBillow) * (1.0 - hClamped * 0.62) * (1.0 - direct * 0.65);
      smokeCol = mix(smokeCol, abyssCol, darkCore * 0.45);

      // City neon underglow scatters warmly upward through the lower mist bed & dim undersides of smoke clouds
      vec2 glowUv = clamp(p.xz * invMap, 0.002, 0.998);
      float edgeFade = smoothstep(0.0, 0.05, glowUv.x) * smoothstep(1.0, 0.95, glowUv.x)
                     * smoothstep(0.0, 0.05, glowUv.y) * smoothstep(1.0, 0.95, glowUv.y);
      vec3 rawCity = texture(uCityGlowTex, glowUv).rgb * edgeFade;
      vec3 cityNeon = rawCity / (vec3(1.0) + rawCity * 0.80);
      float underScatter = exp(-hClamped * 2.8) * (1.0 - darkCore * 0.72);
      vec3 cityLit = cityNeon * (underScatter * 0.62 * nightScale);

      // Smooth Beer-Lambert front-to-back optical transmittance (silky feathery smoke with zero dither grain!)
      float sigma = mix(0.38, 0.72, smoothstep(0.05, 0.55, isBillow));
      float stepAlpha = 1.0 - exp(-d * stepLen * sigma);
      float w = trans * stepAlpha;
      accum += w * (smokeCol + cityLit);
      cityGlowAccum += w * cityLit * 0.28;
      topWeight += w * hClamped;
      trans *= (1.0 - stepAlpha);
      if (trans < 0.012) break;
    }
  }

  // Weather & disaster atmospheric scattering across the 3D smoke tops
  float smokeCov = 1.0 - trans;
  if (uWeatherLightning > 0.01) {
    accum += vec3(0.55, 0.68, 0.92) * (uWeatherLightning * (0.14 * smokeCov + 0.55 * topWeight));
  }
  if (uIonStorm > 0.001) {
    accum += vec3(0.24, 0.13, 0.46) * (uIonStorm * (0.14 * smokeCov + 0.40 * topWeight));
  }
  if (uDisasterReentry > 0.001) {
    accum += vec3(0.62, 0.20, 0.06) * (uDisasterReentry * 0.14 * smokeCov);
  }
  lit = vec4(accum, trans);
  glow = vec4(cityGlowAccum, maxClearPulse);
}

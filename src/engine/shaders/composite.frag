#version 300 es
precision highp float;
precision mediump sampler3D;

// @include ./commonUbo.glsl

in vec2 vUv;

uniform sampler2D uColorTex;
uniform sampler2D uNormalDepthIdTex;
uniform sampler2D uBloomTex;
uniform sampler2D uEmissiveTex;
uniform sampler2D uRayTraceTex;
uniform sampler2D uFogTex;
uniform sampler2D uCityGlowTex;
uniform sampler3D uSmokeNoise3D;
uniform sampler2D uHeightFieldTex;
uniform float uHasHeightField;
uniform mat4 uInvViewProj;
uniform float uVolFogActive;
uniform vec2 uResolution;
uniform float uCameraHeight;
uniform float uBloomStrength;
uniform float uOutlineStrength;
uniform float uImpactLightning;
uniform float uRayTraceStrength;
uniform float uHdrPeak;
uniform float uStoryMode;

// @include ./spaceSky.glsl

out vec4 outColor;

// Linear Rec.709 (sRGB) -> Linear Display P3 (D65)
const mat3 SRGB_TO_P3 = mat3(
  0.8224621, 0.0331941, 0.0170827,
  0.1775380, 0.9668058, 0.0723974,
  0.0000000, 0.0000000, 0.9105199
);

vec3 srgbToLinear(vec3 c) {
  vec3 x = max(c, vec3(0.0));
  vec3 lo = x / 12.92;
  vec3 hi = pow(max((x + 0.055) / 1.055, vec3(1e-5)), vec3(2.4));
  return mix(lo, hi, step(vec3(0.04045), x));
}

vec3 decodeNormal(vec2 enc) {
  vec2 xy = enc * 2.0 - 1.0;
  float z = sqrt(max(0.0, 1.0 - dot(xy, xy)));
  return vec3(xy, z);
}

// Printer's-ink colour: dull tones gain saturation, already vivid ones and near-blacks stay put.
vec3 vividPaint(vec3 c) {
  float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float spread = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
  float gain = 0.30 * (1.0 - smoothstep(0.25, 0.75, spread)) * smoothstep(0.03, 0.20, luma);
  return max(luma + (c - luma) * (1.0 + gain), vec3(0.0));
}

// Light past full brightness pales toward white slowly, where clipping each channel would bleach it.
vec3 holdHue(vec3 c) {
  float peak = max(c.r, max(c.g, c.b));
  if (peak <= 1.0) return c;
  return mix(c / peak, vec3(1.0), 0.55 * (1.0 - 1.0 / peak));
}

float ignNoise(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}

float ignTriangularDither(vec2 p) {
  return ignNoise(p) - ignNoise(p.yx + vec2(23.0, 53.0));
}

const float FOG_VOL_MIN_Y = -0.4;
const float FOG_VOL_MAX_Y = 14.5;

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

void evaluateVolumetricFog(
  vec2 screenUv,
  float centerDepth,
  float inkEdge,
  inout vec3 inked,
  inout vec3 emissiveAdd,
  inout vec3 rtAdd
) {
  vec4 farClip = vec4(screenUv * 2.0 - 1.0, 1.0, 1.0);
  vec4 farWorld = uInvViewProj * farClip;
  vec3 rayDir = safeNormalize(farWorld.xyz / max(abs(farWorld.w), 1e-5) - uCameraPos);
  if (rayDir.y >= -0.002) return;

  float tGround = (FOG_VOL_MIN_Y - uCameraPos.y) / rayDir.y;
  float sceneDist = centerDepth < 0.992 ? (centerDepth * 160.0) : max(160.0, tGround);
  vec3 hitPos = uCameraPos + rayDir * sceneDist;
  float invMap = 1.0 / max(uMapWorldSize, 1.0);
  vec2 hitUv = clamp(hitPos.xz * invMap, 0.001, 0.999);
  vec2 hitFogRG = texture(uFogTex, hitUv).rg;
  float fAtHit = hitFogRG.r;

  float tEnter = max(0.0, (FOG_VOL_MAX_Y - uCameraPos.y) / rayDir.y);
  float tExit = min(sceneDist, tGround);

  // Fast 5-point early-out checking both static shroud (r) and active clearing smoke trails (g)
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

  // High-contrast atmospheric smoke palette (deep charcoal soot cores, smoky slate bodies, bright silver-ash crests)
  vec3 abyssCol  = mix(vec3(0.036, 0.042, 0.058), vec3(0.018, 0.024, 0.040), uWeatherNight);
  vec3 shadowCol = mix(vec3(0.105, 0.118, 0.145), vec3(0.052, 0.066, 0.095), uWeatherNight);
  vec3 midCol    = mix(vec3(0.245, 0.265, 0.298), vec3(0.135, 0.158, 0.200), uWeatherNight);
  vec3 litCol    = mix(vec3(0.495, 0.515, 0.542), vec3(0.295, 0.330, 0.382), uWeatherNight);
  if (uSolarpunkMode > 0.5) {
    abyssCol  = mix(abyssCol,  vec3(0.036, 0.062, 0.072), 0.45);
    shadowCol = mix(shadowCol, vec3(0.108, 0.156, 0.168), 0.42);
    midCol    = mix(midCol,    vec3(0.265, 0.328, 0.330), 0.40);
    litCol    = mix(litCol,    vec3(0.525, 0.578, 0.555), 0.38);
  }
  midCol = mix(midCol, uHazeColor * mix(0.42, 0.30, uWeatherNight), 0.08);
  litCol = mix(litCol, uHazeColor * mix(0.54, 0.38, uWeatherNight), 0.10);

  vec3 sunDir = safeNormalize(uSunDir);
  float nightScale = mix(0.64, 1.12, uWeatherNight);
  float detailWeight = 1.0 - smoothstep(50.0, 110.0, max(uCameraHeight, 18.0)) * 0.55;
  float jitter = ignNoise(gl_FragCoord.xy);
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
    const int VOL_STEPS = 24;
    float stepLen = (tExit - tEnter) / float(VOL_STEPS);
    for (int i = 0; i < VOL_STEPS; i++) {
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

  float hitShroud = 1.0 - smoothstep(0.06, 0.38, fAtHit);
  float smokeCov = 1.0 - trans;

  // Weather & disaster atmospheric scattering across the 3D smoke tops
  if (uWeatherLightning > 0.01) {
    accum += vec3(0.55, 0.68, 0.92) * (uWeatherLightning * (0.14 * smokeCov + 0.55 * topWeight));
  }
  if (uIonStorm > 0.001) {
    accum += vec3(0.24, 0.13, 0.46) * (uIonStorm * (0.14 * smokeCov + 0.40 * topWeight));
  }
  if (uDisasterReentry > 0.001) {
    accum += vec3(0.62, 0.20, 0.06) * (uDisasterReentry * (0.14 * smokeCov + 0.36 * trans * hitShroud));
  }

  // City underglow diffuses up ONLY from ground level through thinner gaps between dark clouds
  vec2 hitGlowUv = clamp(hitPos.xz * invMap, 0.002, 0.998);
  float hitEdgeFade = smoothstep(0.0, 0.05, hitGlowUv.x) * smoothstep(1.0, 0.95, hitGlowUv.x)
                    * smoothstep(0.0, 0.05, hitGlowUv.y) * smoothstep(1.0, 0.95, hitGlowUv.y);
  vec3 rawHitCity = texture(uCityGlowTex, hitGlowUv).rgb * hitEdgeFade;
  vec3 hitCityNeon = rawHitCity / (vec3(1.0) + rawHitCity * 0.80);
  float groundOnly = 1.0 - smoothstep(1.8, 6.8, hitPos.y);
  float gapLight = smoothstep(0.04, 0.55, trans) * hitShroud * groundOnly;
  vec3 floorGapGlow = hitCityNeon * (nightScale * (0.08 * trans * hitShroud * groundOnly + 0.50 * gapLight));

  // Keep steady live-visible ground units crisp (<= 26% overhang), while actively clearing wisps
  // can whip gracefully across newly revealed ground (up to 68% translucent smoke curls) as they dissolve!
  float liveGroundGuard = smoothstep(0.50, 0.82, fAtHit) * (1.0 - smoothstep(1.1, 2.5, hitPos.y));
  float liveCap = mix(0.26, 0.68, smoothstep(0.05, 0.45, maxClearPulse));
  float effectiveCov = mix(smokeCov, min(smokeCov, liveCap), liveGroundGuard);
  float effTrans = 1.0 - effectiveCov;
  vec3 effAccum = smokeCov > 0.001 ? accum * (effectiveCov / smokeCov) : vec3(0.0);

  // Tall skyscrapers (y > 6.2) loom smoothly from the deep mist bed while lower mesas stay softly veiled
  vec3 baseUnder = inked;
  if (hitShroud > 0.01) {
    float spireRise = smoothstep(6.2, 12.2, hitPos.y);
    float spireWarmRim = smoothstep(15.0, 6.2, hitPos.y) * spireRise;
    vec3 spireCol = mix(shadowCol * 1.12, midCol * 0.68, smoothstep(6.2, 18.5, hitPos.y))
                  + hitCityNeon * (spireWarmRim * 0.14 * nightScale);
    vec3 groundMist = mix(abyssCol * 1.15, shadowCol * 0.72, 0.35) + floorGapGlow;
    vec3 mistUnder = mix(groundMist, spireCol, spireRise);
    float landmarkPeek = smoothstep(2.6, 7.5, hitPos.y) * hitShroud;
    float outlineKeep = inkEdge * landmarkPeek * (0.32 + 0.58 * effTrans);
    baseUnder = mix(baseUnder, mistUnder, hitShroud * (1.0 - spireRise * 0.18));
    baseUnder = mix(baseUnder, uInkColor * 0.75, clamp(outlineKeep, 0.0, 0.88));
  }

  inked = baseUnder * effTrans + effAccum;
  // Subtle ghostly comic-ink contour of tall cliffs & skyscrapers peeking through thinner rolling smoke
  if (hitShroud > 0.05 && hitPos.y > 2.6 && inkEdge > 0.12) {
    float cliffOutlineVis = inkEdge * smoothstep(2.6, 6.2, hitPos.y) * hitShroud * (0.14 + 0.48 * effTrans);
    inked = mix(inked, uInkColor * 0.75, clamp(cliffOutlineVis, 0.0, 0.70));
  }

  emissiveAdd = emissiveAdd * effTrans + cityGlowAccum * (effectiveCov / max(smokeCov, 0.001))
              + hitCityNeon * (nightScale * 0.24 * gapLight);
  rtAdd *= effTrans;
}

void main() {
  vec3 baseColor = texture(uColorTex, vUv).rgb;
  vec4 center = texture(uNormalDepthIdTex, vUv);
  float centerDepth = center.z;
  float centerId = center.w;
  // Only the G-buffer clear can have both encoded normal components this low.
  bool space = center.x + center.y < 0.125;

  // Responsive 1.0-1.25px Sobel ink line thickness: crisp foreground silhouettes, clean distant detail
  float edge = 0.0;
  vec3 lineInk = uInkColor;
  if (!space && uOutlineStrength > 0.001) {
    float story = step(0.5, uStoryMode);
    float resScale = clamp(min(uResolution.x, uResolution.y) / 900.0, 1.0, mix(1.25, 1.0, story));
    float depthThick = mix(mix(1.22, 0.92, story), mix(1.0, 0.85, story), smoothstep(0.18, 0.58, centerDepth));
    vec2 texel = (1.0 / uResolution) * max(resScale, depthThick);

    // 3x3 neighborhood samples from RT1
    vec4 sTL = texture(uNormalDepthIdTex, vUv + vec2(-texel.x,  texel.y));
    vec4 sTC = texture(uNormalDepthIdTex, vUv + vec2(     0.0,  texel.y));
    vec4 sTR = texture(uNormalDepthIdTex, vUv + vec2( texel.x,  texel.y));
    vec4 sML = texture(uNormalDepthIdTex, vUv + vec2(-texel.x,      0.0));
    vec4 sMR = texture(uNormalDepthIdTex, vUv + vec2( texel.x,      0.0));
    vec4 sBL = texture(uNormalDepthIdTex, vUv + vec2(-texel.x, -texel.y));
    vec4 sBC = texture(uNormalDepthIdTex, vUv + vec2(     0.0, -texel.y));
    vec4 sBR = texture(uNormalDepthIdTex, vUv + vec2( texel.x, -texel.y));

    // Sobel depth gradient
    float gxD = -sTL.z - 2.0 * sML.z - sBL.z + sTR.z + 2.0 * sMR.z + sBR.z;
    float gyD = -sTL.z - 2.0 * sTC.z - sTR.z + sBL.z + 2.0 * sBC.z + sBR.z;
    float depthGrad = abs(gxD) + abs(gyD);

    // Sobel view-normal gradient
    vec3 nTL = decodeNormal(sTL.xy);
    vec3 nTC = decodeNormal(sTC.xy);
    vec3 nTR = decodeNormal(sTR.xy);
    vec3 nML = decodeNormal(sML.xy);
    vec3 nMR = decodeNormal(sMR.xy);
    vec3 nBL = decodeNormal(sBL.xy);
    vec3 nBC = decodeNormal(sBC.xy);
    vec3 nBR = decodeNormal(sBR.xy);

    vec3 gxN = -nTL - 2.0 * nML - nBL + nTR + 2.0 * nMR + nBR;
    vec3 gyN = -nTL - 2.0 * nTC - nTR + nBL + 2.0 * nBC + nBR;
    float normalGrad = length(gxN) + length(gyN);

    // Object ID boundary check (works cleanly in both RGBA16F and RGBA8)
    vec4 nbrId = vec4(sTC.w, sBC.w, sML.w, sMR.w);
    vec4 nbrDepth = vec4(sTC.z, sBC.z, sML.z, sMR.z);
    vec4 idStep = smoothstep(vec4(0.002), vec4(0.004), abs(nbrId - centerId));
    // The line belongs to whatever is behind. Inking the subject's own pixels as well would eat
    // most of a small unit at match distance.
    float ownSide = mix(mix(0.80, 0.12, smoothstep(0.08, 0.34, centerDepth)), 1.0, story);
    idStep *= mix(vec4(ownSide), vec4(1.0), step(nbrDepth, vec4(centerDepth)));
    float idEdge = max(max(idStep.x, idStep.y), max(idStep.z, idStep.w));
    if (story > 0.5 && idEdge > 0.001) {
      // In close-up/medium story shots, keep true foreground-vs-background silhouette ID edges crisp
      // while gently softening coplanar internal limb-joint seams (elbows, knees, cuffs, eyelids) so
      // small characters never turn into solid black silhouettes.
      float maxNbrDepthDiff = max(
        max(abs(sTC.z - centerDepth), abs(sBC.z - centerDepth)),
        max(abs(sML.z - centerDepth), abs(sMR.z - centerDepth))
      );
      float silhouetteWeight = mix(0.24, 0.88, smoothstep(0.0014, 0.0048, maxNbrDepthDiff));
      idEdge *= silhouetteWeight;
    }

    // Terrain noise suppression: objectId == 0.0 keeps smooth ground & curved banks free of tile staircases
    float isTerrain = 1.0 - step(0.002, centerId);
    float depthThreshLow = mix(mix(0.011, 0.026, story), 0.042, isTerrain);
    float depthThreshHigh = mix(mix(0.030, 0.072, story), 0.095, isTerrain);
    // A turn of about 15 degrees starts a line and 35 completes it, so curved shells stay clean.
    float normalThreshLow = mix(mix(1.00, 1.48, story), 1.48, isTerrain);
    float normalThreshHigh = mix(mix(2.30, 2.55, story), 2.35, isTerrain);

    float relDepthEdge = smoothstep(depthThreshLow, depthThreshHigh, depthGrad / max(centerDepth, mix(0.05, 0.14, story)));
    float normalEdge = smoothstep(normalThreshLow, normalThreshHigh, normalGrad) * mix(1.0, 0.62, story);

    float distFade = smoothstep(0.96, 0.48, centerDepth);
    // Lines inside a model are lighter than its silhouette, and fade as it shrinks on screen.
    // At match distance a full-strength line is as wide as the part it describes.
    float inner = max(relDepthEdge, normalEdge) * distFade;
    float shrink = smoothstep(0.10, 0.46, centerDepth) * (1.0 - isTerrain) * (1.0 - story);
    inner *= mix(1.0, 0.36, shrink);
    // Models store how small their parts are on screen. Inking parts only pixels wide would leave
    // a small unit as a black smudge.
    inner *= 1.0 - 0.8 * texture(uEmissiveTex, vUv).a * (1.0 - isTerrain) * (1.0 - story);
    edge = max(idEdge, inner);
    edge = clamp(edge, 0.0, mix(0.94, 0.80, story)) * uOutlineStrength;
    lineInk = mix(mix(baseColor * 0.20, uInkColor, 0.35), uInkColor, max(idEdge, max(isTerrain, story)));
  }

  vec3 inked = mix(baseColor, lineInk, edge);

  // Subtle theme sky/horizon haze on inked base BEFORE emissive/bloom/RTGI so night neon stays crisp
  float zoomFade = 1.0 - smoothstep(54.0, 102.0, max(uCameraHeight, 18.0)) * 0.68;
  float nightFade = mix(1.0, 0.42, uWeatherNight);
  float aerialMist = smoothstep(0.56, 0.96, centerDepth) * 0.12 * zoomFade * nightFade;
  vec3 themeSkyCol = uHazeColor * mix(0.88, 0.50, uWeatherNight);
  if (space) {
    // Retain light and smoke already blended over the ink clear in RT0.
    inked = spaceSky(vUv) + max(baseColor - uInkColor, vec3(0.0));
  } else {
    inked = mix(inked, themeSkyCol, aerialMist);
  }

  // Selective bloom + Screen-Space Ray-Traced Neon GI & Reflections over inked cel scene
  vec3 bloom = uBloomStrength > 0.001 ? texture(uBloomTex, vUv).rgb * uBloomStrength : vec3(0.0);
  vec3 sharpEmissive = texture(uEmissiveTex, vUv).rgb * 0.24;
  vec3 emissiveAdd = (bloom + sharpEmissive) * mix(1.0, 0.45, edge);
  vec3 rtAdd = vec3(0.0);
  if (uRayTraceStrength > 0.01) {
    vec3 rtSample = texture(uRayTraceTex, vUv).rgb * 2.0;
    float giBoost = uRayTraceStrength * mix(0.42, 0.76, uWeatherNight) * mix(1.0, 0.28, edge);
    rtAdd = rtSample * giBoost;
  }
  float totalLightning = uWeatherLightning + uImpactLightning;
  vec3 lightningAdd = totalLightning > 0.01 ? vec3(0.75, 0.85, 1.0) * (totalLightning * 0.14) : vec3(0.0);

  // True 3D Volumetric Fog-of-War Smoke Raymarch against scene depth (wraps buildings, cliffs & cities in 3D!)
  if (!space && uVolFogActive > 0.5 && uIgnoreFog < 0.5) {
    evaluateVolumetricFog(vUv, centerDepth, edge, inked, emissiveAdd, rtAdd);
  }

  // Subtle comic vignette factor
  vec2 vigUv = vUv * 2.0 - 1.0;
  float vig = dot(vigUv * vec2(0.88, 1.0), vigUv * vec2(0.88, 1.0));
  float vigMask = smoothstep(0.55, 1.65, vig) * 0.20;

  if (uHdrEnabled > 0.5) {
    // Keep cel-shaded albedo & ink anchored in [0, 1] SDR paper white
    vec3 sdrBase = inked;
    if (uDisasterReentry > 0.001) {
      float rAmt = clamp(uDisasterReentry * 0.42, 0.0, 0.55);
      sdrBase = mix(sdrBase, sdrBase * vec3(1.16, 0.84, 0.68) + vec3(0.08, 0.025, 0.01), rAmt);
    }
    if (uIonStorm > 0.001) {
      float iAmt = clamp(uIonStorm * 0.42, 0.0, 0.55);
      sdrBase = mix(sdrBase, sdrBase * vec3(0.82, 0.84, 1.16) + vec3(0.03, 0.02, 0.09), iAmt);
    }
    sdrBase = vividPaint(sdrBase);
    vec3 baseClamp = clamp(sdrBase, 0.0, 1.0);
    vec3 sCurve = baseClamp * baseClamp * (3.0 - 2.0 * baseClamp);
    baseClamp = mix(baseClamp, sCurve, 0.14);
    baseClamp *= mix(vec3(1.0), vec3(1.015, 1.004, 0.982), smoothstep(0.25, 0.85, dot(baseClamp, vec3(0.2126, 0.7152, 0.0722))));
    baseClamp = mix(baseClamp, uInkColor, vigMask);

    // Convert combined sRGB signal in [0, 1] via piecewise IEC sRGB so sub-1.0 bloom tails and RT-GI
    // preserve exact SDR parity, and map >1.0 excess into HDR headroom without core blowout.
    float peak = max(1.2, uHdrPeak);
    vec3 rawEmit = max(vec3(0.0), emissiveAdd + rtAdd + lightningAdd) * (1.0 - vigMask * 0.7);
    vec3 totalSrgb = baseClamp + rawEmit;
    vec3 sdrPart = srgbToLinear(holdHue(totalSrgb));
    float hdrExcess = max(max(totalSrgb.r, max(totalSrgb.g, totalSrgb.b)) - 1.0, 0.0);
    vec3 combined = sdrPart * (1.0 + hdrExcess * (1.0 + (peak - 1.0) * 0.65));

    // C1-smooth hue-preserving headroom rolloff above 1.0 up to uHdrPeak (zero hue clipping)
    float lum = dot(combined, vec3(0.2126, 0.7152, 0.0722));
    vec3 hdrCol = combined;
    if (lum > 1.0) {
      float headroom = max(0.2, peak - 1.0);
      float excess = lum - 1.0;
      float mappedLum = 1.0 + headroom * (excess / (excess + headroom));
      hdrCol = combined * (mappedLum / max(lum, 0.0001));
    }

    if (uHdrP3 > 0.5) {
      hdrCol = max(vec3(0.0), SRGB_TO_P3 * hdrCol);
    }
    outColor = vec4(hdrCol, 1.0);
    return;
  }

  vec3 finalCol = inked + emissiveAdd;
  if (uRayTraceStrength > 0.01) {
    finalCol += rtAdd;
    finalCol = finalCol / (vec3(1.0) + max(vec3(0.0), finalCol - vec3(0.85)) * 0.35);
  }
  if (totalLightning > 0.01) {
    finalCol += lightningAdd;
  }
  if (uDisasterReentry > 0.001) {
    float rAmt = clamp(uDisasterReentry * 0.42, 0.0, 0.55);
    finalCol = mix(finalCol, finalCol * vec3(1.16, 0.84, 0.68) + vec3(0.08, 0.025, 0.01), rAmt);
  }
  if (uIonStorm > 0.001) {
    float iAmt = clamp(uIonStorm * 0.42, 0.0, 0.55);
    finalCol = mix(finalCol, finalCol * vec3(0.82, 0.84, 1.16) + vec3(0.03, 0.02, 0.09), iAmt);
  }

  finalCol = vividPaint(holdHue(finalCol));

  // Subtle warm Moebius comic paper tone & crisp S-curve contrast
  vec3 sCurve = finalCol * finalCol * (3.0 - 2.0 * finalCol);
  finalCol = mix(finalCol, sCurve, 0.14);
  finalCol *= mix(vec3(1.0), vec3(1.015, 1.004, 0.982), smoothstep(0.25, 0.85, dot(finalCol, vec3(0.2126, 0.7152, 0.0722))));

  // Subtle comic vignette
  finalCol = mix(finalCol, uInkColor, vigMask);

  // Subtle triangular-PDF IGN dither before 8-bit SDR quantization to eliminate bloom & horizon mist banding
  finalCol += vec3(ignTriangularDither(gl_FragCoord.xy) * (0.85 / 255.0));
  outColor = vec4(clamp(finalCol, 0.0, 1.0), 1.0);
}

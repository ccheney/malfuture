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
uniform float uVolFogActive;
uniform sampler2D uSmokeLitTex;
uniform sampler2D uSmokeGlowTex;
uniform sampler2D uSmokeGuideTex;
uniform int uSmokeTexel; // screen pixels per smoke texel, 0 when no small smoke picture was drawn
uniform vec2 uResolution;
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

// @include ./smokeMarch.glsl

// Scale the small smoke picture up along depth edges: blend the nearest smoke texels that lie on this pixel's surface.
// False when none does, for example on a mast thinner than the gap between them. That pixel needs its own march.
bool upscaleSmoke(float centerDepth, out vec4 lit, out vec4 glow) {
  vec2 st = (floor(gl_FragCoord.xy) - float(uSmokeTexel / 2)) / float(uSmokeTexel);
  float reach = smokeReach(centerDepth);

  // Most pixels lie on the same smooth surface as every smoke texel around them.
  vec2 uv = (st + 0.5) / vec2(textureSize(uSmokeLitTex, 0));
  vec2 guide = textureLod(uSmokeGuideTex, uv, 0.0).rg;
  if (guide.y > 0.999 && abs(guide.x - centerDepth) < 0.5 * reach) {
    lit = textureLod(uSmokeLitTex, uv, 0.0);
    glow = textureLod(uSmokeGlowTex, uv, 0.0);
    return true;
  }

  vec2 base = floor(st);
  vec2 f = st - base;
  ivec2 last = textureSize(uSmokeLitTex, 0) - 1;
  ivec2 lastPixel = textureSize(uNormalDepthIdTex, 0) - 1;
  float sum = 0.0;
  lit = vec4(0.0);
  glow = vec4(0.0);
  for (int k = 0; k < 4; k++) {
    ivec2 corner = ivec2(k & 1, k >> 1);
    ivec2 q = clamp(ivec2(base) + corner, ivec2(0), last);
    vec4 surface = texelFetch(uNormalDepthIdTex, min(q * uSmokeTexel + uSmokeTexel / 2, lastPixel), 0);
    if (surface.x + surface.y < 0.125) continue;
    vec2 near = mix(1.0 - f, f, vec2(corner));
    float gap = (surface.z - centerDepth) / reach;
    float w = (near.x * near.y + 0.002) * exp(-gap * gap);
    lit += texelFetch(uSmokeLitTex, q, 0) * w;
    glow += texelFetch(uSmokeGlowTex, q, 0) * w;
    sum += w;
  }
  if (sum < 0.02) return false;
  lit /= sum;
  glow /= sum;
  return true;
}

void evaluateVolumetricFog(
  vec2 screenUv,
  float centerDepth,
  float inkEdge,
  inout vec3 inked,
  inout vec3 emissiveAdd,
  inout vec3 rtAdd
) {
  vec3 rayDir;
  float tGround;
  float sceneDist;
  if (!smokeRay(screenUv, centerDepth, rayDir, tGround, sceneDist)) return;

  vec3 hitPos = uCameraPos + rayDir * sceneDist;
  float invMap = 1.0 / max(uMapWorldSize, 1.0);
  float fAtHit = texture(uFogTex, clamp(hitPos.xz * invMap, 0.001, 0.999)).r;

  vec4 lit;
  vec4 glow;
  if (uSmokeTexel < 1 || !upscaleSmoke(centerDepth, lit, glow)) {
    marchSmoke(screenUv, centerDepth, ignNoise(gl_FragCoord.xy), 24, lit, glow);
  }
  if (lit.a > 0.9999 && fAtHit > 0.56) return;

  vec3 abyssCol;
  vec3 shadowCol;
  vec3 midCol;
  vec3 litCol;
  smokePalette(abyssCol, shadowCol, midCol, litCol);

  float nightScale = mix(0.64, 1.12, uWeatherNight);
  vec3 accum = lit.rgb;
  float trans = lit.a;
  vec3 cityGlowAccum = glow.rgb;
  float maxClearPulse = glow.a;
  float hitShroud = 1.0 - smoothstep(0.06, 0.38, fAtHit);
  float smokeCov = 1.0 - trans;
  if (uDisasterReentry > 0.001) {
    accum += vec3(0.62, 0.20, 0.06) * (uDisasterReentry * 0.36 * trans * hitShroud);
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

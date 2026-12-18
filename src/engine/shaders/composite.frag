#version 300 es
precision highp float;

// @include ./commonUbo.glsl

in vec2 vUv;

uniform sampler2D uColorTex;
uniform sampler2D uNormalDepthIdTex;
uniform sampler2D uBloomTex;
uniform sampler2D uEmissiveTex;
uniform sampler2D uRayTraceTex;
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

float ignNoise(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}

float ignTriangularDither(vec2 p) {
  return ignNoise(p) - ignNoise(p.yx + vec2(23.0, 53.0));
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
    float idDiff = 0.0;
    idDiff = max(idDiff, abs(sTC.w - centerId));
    idDiff = max(idDiff, abs(sBC.w - centerId));
    idDiff = max(idDiff, abs(sML.w - centerId));
    idDiff = max(idDiff, abs(sMR.w - centerId));
    float idEdge = smoothstep(0.002, 0.004, idDiff);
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
    float normalThreshLow = mix(mix(0.38, 1.48, story), 1.48, isTerrain);
    float normalThreshHigh = mix(mix(0.88, 2.55, story), 2.35, isTerrain);

    float relDepthEdge = smoothstep(depthThreshLow, depthThreshHigh, depthGrad / max(centerDepth, mix(0.05, 0.14, story)));
    float normalEdge = smoothstep(normalThreshLow, normalThreshHigh, normalGrad) * mix(1.0, 0.62, story);

    float distFade = smoothstep(0.96, 0.48, centerDepth);
    edge = max(idEdge, max(relDepthEdge, normalEdge) * distFade);
    edge = clamp(edge, 0.0, mix(0.94, 0.80, story)) * uOutlineStrength;
  }

  vec3 inked = mix(baseColor, uInkColor, edge);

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
    vec3 baseClamp = clamp(sdrBase, 0.0, 1.0);
    vec3 sCurve = baseClamp * baseClamp * (3.0 - 2.0 * baseClamp);
    baseClamp = mix(baseClamp, sCurve, 0.14);
    baseClamp *= mix(vec3(1.0), vec3(1.015, 1.004, 0.982), smoothstep(0.25, 0.85, dot(baseClamp, vec3(0.2126, 0.7152, 0.0722))));
    baseClamp = mix(baseClamp, uInkColor, vigMask);

    // Convert combined sRGB signal in [0, 1] via piecewise IEC sRGB so sub-1.0 bloom tails and RT-GI
    // preserve exact SDR parity, and map >1.0 excess linearly into HDR headroom without core blowout.
    float peak = max(1.2, uHdrPeak);
    vec3 rawEmit = max(vec3(0.0), emissiveAdd + rtAdd + lightningAdd) * (1.0 - vigMask * 0.7);
    vec3 totalSrgb = baseClamp + rawEmit;
    vec3 sdrPart = srgbToLinear(clamp(totalSrgb, 0.0, 1.0));
    vec3 hdrExcess = max(totalSrgb - vec3(1.0), vec3(0.0));
    vec3 combined = sdrPart + hdrExcess * (1.0 + (peak - 1.0) * 0.65);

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

  // Exact SDR path (bit-for-bit parity with original composite)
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

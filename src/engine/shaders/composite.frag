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
uniform vec2 uFilmStock; // the display curve for this screen's range
uniform float uStoryMode;
uniform sampler2D uOcclusionTex;
uniform sampler2D uReflectionTex;
uniform sampler2D uAtmosphereTex;
uniform float uOcclusionStrength;
uniform float uReflectionStrength;
uniform float uHazeDensity;

// @include ./lens.glsl
// @include ./spaceSky.glsl

out vec4 outColor;

// @include ./displayLight.glsl
// @include ./atmosphere.glsl

vec3 decodeNormal(vec2 enc) {
  vec2 xy = enc * 2.0 - 1.0;
  float z = sqrt(max(0.0, 1.0 - dot(xy, xy)));
  return vec3(xy, z);
}

// Printer's-ink colour: dull tones gain saturation, already vivid ones and near-blacks stay put.
vec3 vividPaint(vec3 c) {
  float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float spread = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
  float gain = 0.40 * (1.0 - smoothstep(0.30, 0.85, spread)) * smoothstep(0.03, 0.20, luma);
  return max(luma + (c - luma) * (1.0 + gain), vec3(0.0));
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
bool upscaleSmoke(vec2 pixel, float centerDepth, out vec4 lit, out vec4 glow) {
  vec2 st = (floor(pixel) - float(uSmokeTexel / 2)) / float(uSmokeTexel);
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
  inout vec3 glow,
  inout vec3 light
) {
  vec3 rayDir;
  float tGround;
  float sceneDist;
  if (!smokeRay(screenUv, centerDepth, rayDir, tGround, sceneDist)) return;

  vec3 hitPos = uCameraPos + rayDir * sceneDist;
  float invMap = 1.0 / max(uMapWorldSize, 1.0);
  float fAtHit = texture(uFogTex, clamp(hitPos.xz * invMap, 0.001, 0.999)).r;

  vec4 lit;
  vec4 smokeGlow;
  if (uSmokeTexel < 1 || !upscaleSmoke(uLens.w > 0.0 ? screenUv * uResolution : gl_FragCoord.xy, centerDepth, lit, smokeGlow)) {
    marchSmoke(screenUv, centerDepth, ignNoise(gl_FragCoord.xy), 24, lit, smokeGlow);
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
  vec3 cityGlowAccum = smokeGlow.rgb;
  float maxClearPulse = smokeGlow.a;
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

  glow = glow * effTrans + cityGlowAccum * (effectiveCov / max(smokeCov, 0.001))
       + hitCityNeon * (nightScale * 0.24 * gapLight);
  light *= effTrans;
}

void main() {
  vec2 seen = bendLight(vUv);
  vec3 baseColor = texture(uColorTex, seen).rgb;
  vec4 center = texture(uNormalDepthIdTex, seen);
  float centerDepth = center.z;
  float centerId = center.w;
  vec4 emissive = texture(uEmissiveTex, seen);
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
    vec4 sTL = texture(uNormalDepthIdTex, seen + vec2(-texel.x,  texel.y));
    vec4 sTC = texture(uNormalDepthIdTex, seen + vec2(     0.0,  texel.y));
    vec4 sTR = texture(uNormalDepthIdTex, seen + vec2( texel.x,  texel.y));
    vec4 sML = texture(uNormalDepthIdTex, seen + vec2(-texel.x,      0.0));
    vec4 sMR = texture(uNormalDepthIdTex, seen + vec2( texel.x,      0.0));
    vec4 sBL = texture(uNormalDepthIdTex, seen + vec2(-texel.x, -texel.y));
    vec4 sBC = texture(uNormalDepthIdTex, seen + vec2(     0.0, -texel.y));
    vec4 sBR = texture(uNormalDepthIdTex, seen + vec2( texel.x, -texel.y));

    // Sobel depth gradient
    float gxD = -sTL.z - 2.0 * sML.z - sBL.z + sTR.z + 2.0 * sMR.z + sBR.z;
    float gyD = -sTL.z - 2.0 * sTC.z - sTR.z + sBL.z + 2.0 * sBC.z + sBR.z;
    // Low quality stores distance in 8 bits. The step from one value to the next is no edge.
    float rounding = uGlowCeiling < 1.5 ? 6.0 / 255.0 : 0.0;
    float depthGrad = max(abs(gxD) + abs(gyD) - rounding, 0.0);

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
    inner *= 1.0 - 0.8 * emissive.a * (1.0 - isTerrain) * (1.0 - story);
    edge = max(idEdge, inner);
    edge = clamp(edge, 0.0, mix(0.94, 0.80, story)) * uOutlineStrength;
    lineInk = mix(mix(baseColor * 0.20, uInkColor, 0.35), uInkColor, max(idEdge, max(isTerrain, story)));
  }

  vec3 inked = mix(baseColor, lineInk, edge);
  // Painted glow, and light that already is light. They meet the paint at the very end.
  vec3 glow = emissive.rgb * mix(1.0, 0.45, edge);
  vec3 light = vec3(0.0);

  // Corners and the foot of every wall sink toward the ink instead of plain grey.
  if (!space && uOcclusionStrength > 0.001) {
    float closed = (1.0 - texture(uOcclusionTex, seen).r) * uOcclusionStrength;
    inked *= mix(vec3(1.0), mix(uShadowTint, uInkColor, 0.35), closed);
  }

  // Wet ground and open water carry the picture of what stands behind them.
  if (uReflectionStrength > 0.001 && centerId < 0.002) {
    vec4 mirror = texture(uReflectionTex, seen) * uReflectionStrength;
    inked = inked * (1.0 - mirror.a) + min(mirror.rgb, vec3(mirror.a));
    glow = glow * (1.0 - 0.5 * mirror.a) + max(mirror.rgb - mirror.a, vec3(0.0));
  }

  // Subtle theme sky/horizon haze on inked base BEFORE emissive/bloom/RTGI so night neon stays crisp
  float zoomFade = 1.0 - smoothstep(54.0, 102.0, max(uCameraHeight, 18.0)) * 0.68;
  float nightFade = mix(1.0, 0.42, uWeatherNight);
  float aerialMist = smoothstep(0.56, 0.96, centerDepth) * 0.12 * zoomFade * nightFade;
  vec3 themeSkyCol = uHazeColor * mix(0.88, 0.50, uWeatherNight);
  if (space) {
    // Retain light and smoke already blended over the ink clear in RT0.
    inked = spaceSky(seen) + max(baseColor - uInkColor, vec3(0.0));
  } else {
    inked = mix(inked, themeSkyCol, aerialMist);
  }

  // Haze over the low ground, thin enough to read every unit through it
  if (!space && uHazeDensity > 0.0001) {
    vec4 farWorld = uInvViewProj * vec4(seen * 2.0 - 1.0, 1.0, 1.0);
    vec3 rayDir = safeNormalize(farWorld.xyz / max(abs(farWorld.w), 1e-5) - uCameraPos);
    vec4 air = texture(uAtmosphereTex, seen);
    float thick = uHazeDensity * hazeDepth(rayDir, uCameraPos.y + rayDir.y * centerDepth * 160.0);
    float through = exp(-thick * air.a);
    inked = inked * through + air.rgb * ((1.0 - through) / max(air.a, 0.02));
    glow *= mix(1.0, through, 0.5);
  }

  // Bloom is light spread by the lens, and traced light is light bounced off the paint around it.
  // Next to daylight a lamp's halo is faint, and it never greys the ink.
  if (uBloomStrength > 0.001) {
    light += texture(uBloomTex, seen).rgb * (uBloomStrength * mix(uStoryMode > 0.5 ? 0.85 : 0.40, 1.0, uWeatherNight) * mix(1.0, 0.42, edge));
  }
  if (uRayTraceStrength > 0.01) {
    vec3 bounced = texture(uRayTraceTex, seen).rgb * (2.0 * uRayTraceStrength * mix(0.42, 0.76, uWeatherNight) * mix(1.0, 0.28, edge));
    // Bounced light is dim. The square alone would lose it against the paint it falls on.
    light += glowLight(bounced) + bounced * 0.30;
  }
  float totalLightning = uWeatherLightning + uImpactLightning;
  if (totalLightning > 0.01) light += glowLight(vec3(0.75, 0.85, 1.0) * (totalLightning * 0.14));

  // True 3D Volumetric Fog-of-War Smoke Raymarch against scene depth (wraps buildings, cliffs & cities in 3D!)
  if (!space && uVolFogActive > 0.5 && uIgnoreFog < 0.5) {
    evaluateVolumetricFog(seen, centerDepth, edge, inked, glow, light);
  }

  // Subtle comic vignette factor
  vec2 vigUv = vUv * 2.0 - 1.0;
  float vig = dot(vigUv * vec2(0.88, 1.0), vigUv * vec2(0.88, 1.0));
  float vigMask = smoothstep(0.55, 1.65, vig) * 0.20;

  if (uDisasterReentry > 0.001) {
    float rAmt = clamp(uDisasterReentry * 0.42, 0.0, 0.55);
    inked = mix(inked, inked * vec3(1.16, 0.84, 0.68) + vec3(0.08, 0.025, 0.01), rAmt);
  }
  if (uIonStorm > 0.001) {
    float iAmt = clamp(uIonStorm * 0.42, 0.0, 0.55);
    inked = mix(inked, inked * vec3(0.82, 0.84, 1.16) + vec3(0.03, 0.02, 0.09), iAmt);
  }

  // Finish the paint in display colours: fuller hues, a touch of contrast, warm paper, vignette.
  vec3 paint = clamp(vividPaint(inked), 0.0, 1.0);
  paint = clamp(paint * 1.035, 0.0, 1.0);
  paint = mix(paint, paint * paint * (3.0 - 2.0 * paint), 0.27);
  paint *= mix(vec3(1.0), vec3(1.015, 1.004, 0.982), smoothstep(0.25, 0.85, dot(paint, vec3(0.2126, 0.7152, 0.0722))));
  paint = clamp(mix(paint, uInkColor, vigMask), 0.0, 1.0);

  // By day the paint around a tinted window is bright, and the square alone would leave the glass dull.
  light = (light + glowLight(glow) * mix(0.92, 0.62, uWeatherNight) + glow * (0.34 * (1.0 - uWeatherNight))) * (1.0 - vigMask * 0.7);
  vec3 shown = lightOverPaint(srgbToLinear(paint), light, uFilmStock);

  if (uHdrEnabled > 0.5) {
    // A wide-gamut screen can show purer neon than sRGB holds. Paint keeps its exact colour, light may use the rest.
    if (uHdrP3 > 0.5) {
      float lamp = clamp(max(light.r, max(light.g, light.b)) * 0.4, 0.0, 1.0);
      shown = max(mix(SRGB_TO_P3 * shown, shown, 0.65 * lamp), vec3(0.0));
    }
    outColor = vec4(shown, 1.0);
    return;
  }

  // Subtle triangular-PDF IGN dither before 8-bit SDR quantization to eliminate bloom & horizon mist banding
  vec3 finalCol = linearToSrgb(shown) + vec3(ignTriangularDither(gl_FragCoord.xy) * (0.85 / 255.0));
  outColor = vec4(clamp(finalCol, 0.0, 1.0), 1.0);
}

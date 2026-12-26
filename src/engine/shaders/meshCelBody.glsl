precision highp float;

#ifdef INSTANCED
in vec4 vWorldPos_Snow;
in vec4 vLocalPos_Stealth;
in vec3 vLocalNormal;
in vec3 vWorldNormal;
in vec3 vColor;
in vec3 vFlags;
in vec4 vCorners;
flat in vec4 vFacPrimary_ObjId;
flat in vec4 vFacSecondary_HitFlash;
flat in vec4 vFacAccent_Emissive;
flat in vec4 vTint_BuildProg;
flat in vec4 vVetTrim_VetRank;

flat in vec2 vFracture;
#else
in vec3 vWorldPos;
in vec3 vLocalPos;
in vec3 vLocalNormal;
in vec3 vWorldNormal;
in vec3 vViewPos;
in vec3 vViewNormal;
in vec2 vUv;
in vec3 vColor;
in vec3 vFlags;
in vec4 vCorners;

uniform float uObjectId;
uniform vec3 uFactionPrimary;
uniform vec3 uFactionSecondary;
uniform vec3 uFactionAccent;
uniform vec3 uTint;
uniform float uHitFlash;
uniform float uEmissiveBoost;
uniform float uBuildProgress;
uniform float uEntitySnow;
uniform float uVetRank;
uniform vec3 uVetTrimColor;
uniform float uStealthFade;
uniform vec2 uFracture;
#endif
uniform vec4 uIntroPowerWave;

// @include ./commonLighting.glsl
// @include ./surfaceDetail.glsl

layout(location = 0) out vec4 outNormalDepthId;
layout(location = 1) out vec4 outColor;
layout(location = 2) out vec4 outEmissive;

// @include ./fracture.glsl
// @include ./lampCadence.glsl
// @include ./buildingLight.glsl
// @include ./unitFinish.glsl
// @include ./storyLight.glsl
// @include ./paintedEdges.glsl

void main() {
#ifdef INSTANCED
  vec3 vWorldPos = vWorldPos_Snow.xyz;
  float uEntitySnow = vWorldPos_Snow.w;
  vec3 vLocalPos = vLocalPos_Stealth.xyz;
  float uStealthFade = vLocalPos_Stealth.w;
  vec3 uFactionPrimary = vFacPrimary_ObjId.rgb;
  float uObjectId = vFacPrimary_ObjId.w;
  vec3 uFactionSecondary = vFacSecondary_HitFlash.rgb;
  float uHitFlash = vFacSecondary_HitFlash.w;
  vec3 uFactionAccent = vFacAccent_Emissive.rgb;
  float uEmissiveBoost = vFacAccent_Emissive.w;
  vec3 uTint = vTint_BuildProg.rgb;
  float uBuildProgress = vTint_BuildProg.w;
  vec3 uVetTrimColor = vVetTrim_VetRank.rgb;
  float uVetRank = vVetTrim_VetRank.w;

  vec2 uFracture = vFracture;
  vec3 vViewPos = (uView * vec4(vWorldPos, 1.0)).xyz;
  vec3 vViewNormal = mat3(uView) * vWorldNormal;
#endif
  float pixel = length(fwidth(vLocalPos)) * 0.6;
  SkinFrame frame = SkinFrame(dFdx(vLocalPos), dFdy(vLocalPos), dFdx(vWorldPos), dFdy(vWorldPos));
  vec2 fogMasks = sampleFogMasks(vWorldPos);
  if (fogMasks.x < 0.008) discard;
  vec3 viewN = safeNormalize(vViewNormal);
  float linDepth = clamp(length(vViewPos) / 160.0, 0.0, 1.0);

  float corner = cornerDistance(vCorners);
  float fMask = vFlags.z;
  vec3 baseColor = vColor;
  if (fMask > 0.01 && uFactionPrimary.x >= 0.0) {
    if (fMask <= 1.05) {
      baseColor = mix(vColor, uFactionPrimary, clamp(fMask, 0.0, 1.0));
    } else if (fMask <= 2.2) {
      baseColor = mix(uFactionPrimary, uFactionSecondary, clamp(fMask - 1.0, 0.0, 1.0));
    } else {
      baseColor = uFactionAccent;
    }
  }
  baseColor *= uTint;

  // Wave 2: Veterancy gold/chrome chevron trim override when uVetRank >= 1.0
  if (uVetRank >= 0.5 && (fMask > 1.05 || vFlags.y > 0.45)) {
    vec3 autoVetCol = uVetRank >= 1.5 ? vec3(0.90, 0.96, 1.0) : vec3(0.98, 0.80, 0.28);
    vec3 vetCol = dot(uVetTrimColor, uVetTrimColor) > 0.01 ? uVetTrimColor : autoVetCol;
    float chevronPhase = abs(fract((vLocalPos.y * 2.2 + abs(vLocalPos.x) * 1.6) * 0.85) - 0.5) * 2.0;
    float chevronBand = 1.0 - smoothstep(0.18, 0.34, chevronPhase);
    float trimWeight = fMask > 1.05 ? 0.68 : chevronBand * 0.45;
    baseColor = mix(baseColor, vetCol, trimWeight);
  }

  // Triplanar Moebius panel seams, recessed sub-panels, louvers & rivets on industrial meshes
  if (vFlags.y > 0.15 && vFlags.x < 0.15) {
    float brushVar;
    float panelInk = sampleTriplanarPanelInk(vLocalPos, vLocalNormal, brushVar);
    baseColor *= mix(0.93, 1.05, brushVar);
    // The tiled seams ignore the shape. Buildings keep them as faint plating.
    baseColor = mix(baseColor, uInkColor, (1.0 - panelInk) * (uVetRank < 0.0 ? 0.34 : 0.0));
  }
  if (vFlags.x < 0.15 && uStoryKey < 0.5) {
    bool building = uVetRank < 0.0;
    float metal = building ? step(0.30, vFlags.y) : 1.0;
    baseColor = weatherSkin(baseColor, vLocalPos, vLocalNormal, vWorldNormal, frame, metal, building ? 9.0 : 3.6, fract(fract(uObjectId) * 37.7));
  }
  if (vFlags.x < 0.15)
    baseColor = paintEdges(liftBlacks(baseColor), corner, pixel, vLocalPos, vWorldNormal, smoothstep(0.12, 0.3, vFlags.y));

  // Upward-facing snow accumulation & rain wetness on buildings and units
  if (vFlags.x < 0.2) {
    baseColor = laySnow(baseColor, corner, pixel, vLocalPos, vWorldNormal.y, clamp(uEntitySnow, 0.0, 1.0));
    if (uWeatherWetness > 0.005) {
      baseColor *= mix(1.0, 0.84, uWeatherWetness * (1.0 - clamp(uEntitySnow, 0.0, 1.0)));
    }
  }

  float unusedShadow;
  vec3 litColor = computeComicLighting(
    baseColor,
    vWorldPos,
    vWorldNormal,
    vViewPos,
    vFlags.y,
    fogMasks,
    unusedShadow,
    step(0.5, uStoryKey)
  );

  if (vFlags.x < 0.15) {
    if (uVetRank < 0.0) litColor = architecturalFill(litColor, baseColor, vWorldNormal, fogMasks.y);
    else litColor = mobileFinish(litColor, baseColor, vWorldNormal, vLocalPos, vWorldPos, fMask, fogMasks.y);
  }

  litColor = storyFill(litColor, baseColor, viewN, vWorldPos, length(vViewPos));
  if (uWeatherWetness > 0.01 && vFlags.x < 0.2) {
    vec3 wv = safeNormalize(uCameraPos - vWorldPos);
    vec3 wh = safeNormalize(uSunDir + wv);
    float wetRim = smoothstep(0.74, 0.88, max(dot(safeNormalize(vWorldNormal), wh), 0.0)) * fogMasks.x;
    litColor += vec3(0.74, 0.88, 1.0) * (wetRim * uWeatherWetness * 0.24);
  }
  if (uWeatherLightning > 0.01) {
    litColor += vec3(0.75, 0.85, 1.0) * (uWeatherLightning * 0.18 * fogMasks.x);
  }

  // Emissive lights, neon signage, visors, obelisk charge flare (dims cleanly when poweredOff, pops at night)
  float nightBoost = 1.0 + uWeatherNight * 0.95;
  float lamp = vFlags.x;
  if (lamp >= 9.99) lamp = meshLamp(lamp, vWorldPos, vLocalPos, uVetRank, uEmissiveBoost);
  float emissiveAmt = lamp * uEmissiveBoost * nightBoost;
  vec3 emissiveColor = vec3(0.0);
  if (vFlags.x > 0.1) {
    if (uEmissiveBoost < 0.25) {
      litColor = mix(litColor, baseColor * 0.24, 0.65);
      emissiveColor = baseColor * emissiveAmt * 0.35;
    } else {
      vec3 lampColor = lampPaint(baseColor, viewN, vViewPos);
      vec3 satEmissive = lampColor * clamp(emissiveAmt, 0.65, 1.35);
      litColor = mix(litColor, satEmissive, clamp(emissiveAmt * 0.52, 0.0, 0.82));
      emissiveColor = lampColor * min(emissiveAmt, 1.45);
    }
  }

  // Construction blueprint scanline effect when uBuildProgress < 0.99
  if (uBuildProgress < 0.99) {
    float scan = step(0.5, fract(vWorldPos.y * 2.5 - uTime * 2.0));
    vec3 wireTint = mix(vec3(0.18, 0.85, 1.0), uFactionSecondary, scan);
    litColor = mix(litColor * 0.65, wireTint * 0.95, 0.35);
    emissiveColor += wireTint * (0.25 * (1.0 - uBuildProgress));
  }

  // Damage hit flash: brightens the paint but leaves the ink and panels readable
  if (uHitFlash > 0.01) {
    vec3 flashCol = vec3(1.0, 0.94, 0.72);
    litColor = mix(litColor * (1.0 + 0.35 * uHitFlash), flashCol, uHitFlash * 0.52);
    emissiveColor += flashCol * (uHitFlash * 0.4);
  }

  // Respect Fog of War on emissives, hit flashes, and construction scanlines
  if (uFracture.y > 0.0) shadeFracture(uFracture,vLocalPos,litColor,emissiveColor);
  float introWave = computeIntroPowerWaveScale(vWorldPos, uIntroPowerWave);
  float fogVis = fogMasks.x * mix(0.48, 1.0, fogMasks.y);
  vec3 outGlow = emissiveColor * introWave * fogVis + gGlint;
  if (uVetRank >= 0.5 && fMask > 1.05) {
    vec3 vetGlowCol = uVetRank >= 1.5 ? vec3(0.86, 0.95, 1.0) : vec3(1.0, 0.82, 0.28);
    outGlow += vetGlowCol * (0.28 * fogVis);
  }
  litColor = mix(litColor, outGlow, clamp(lamp * 0.35 * min(uEmissiveBoost, 1.0), 0.0, 0.45) * fogVis);

  // Wave 2: Stealth Bio-Park / Sleeper concealed unit silhouette fade
  if (uStealthFade > 0.01) {
    vec3 stealthV = safeNormalize(uCameraPos - vWorldPos);
    float stealthRim = pow(max(clamp(1.0 - abs(dot(safeNormalize(vWorldNormal), stealthV)), 0.0, 1.0), 1e-5), 1.8);
    float stealthScan = 0.5 + 0.5 * sin(vWorldPos.y * 14.0 - uTime * 5.0);
    vec3 cloakTint = mix(vec3(0.08, 0.24, 0.22), vec3(0.24, 0.92, 0.68), stealthRim * 0.78 + stealthScan * 0.22);
    litColor = mix(litColor, cloakTint, clamp(uStealthFade * 0.78, 0.0, 0.85));
    outGlow += vec3(0.18, 0.88, 0.62) * (stealthRim * uStealthFade * 0.65 * fogVis);
  }

  vec3 cloudEmissive = vec3(0.0);
  vec3 fogCloudCol = fogMasks.x < 0.999 ? sampleFogCloud(vWorldPos, cloudEmissive) : vec3(0.0);
  litColor = mix(fogCloudCol, litColor, fogMasks.x);
  outGlow += cloudEmissive * (1.0 - fogMasks.x);

  // Hue-preserving normalization so bright greens never clip independently in RGBA8
  float maxLit = max(1.0, max(litColor.r, max(litColor.g, litColor.b)));
  litColor /= maxLit;
  outGlow = capGlow(outGlow);

  // Encode team and selection into the low four bits. Preserve a changing high nibble
  // for the comic edge detector. Only eligible unit surfaces set the marker in RT0.
  float slot = floor(uObjectId);
  float surfaceId = slot > 0.0 ? (16.0 * floor(fract(uObjectId) * 15.0) + slot) / 255.0 : uObjectId;
  outColor = vec4(litColor, slot > 0.0 ? 1.0/3.0 : 1.0);
  outNormalDepthId = fogMaskedNormalDepth(viewN, linDepth, vWorldPos, surfaceId, fogMasks.x);
  outEmissive = vec4(outGlow, uVetRank < 0.0 ? 0.5 * partsAreFine(pixel) : partsAreFine(pixel));
}

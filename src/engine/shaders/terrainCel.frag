#version 300 es
precision highp float;

in vec3 vWorldPos;
in vec3 vWorldNormal;
in vec3 vViewPos;
in vec3 vViewNormal;
in vec2 vUv;
in vec3 vColor;
in vec3 vFlags;

uniform sampler2D uNoiseTex;
uniform sampler2D uRootTex;
uniform sampler2D uBiomeTex;
uniform sampler2D uInfluenceTex;
uniform sampler2D uSnowTrackTex;
uniform sampler2D uRoadTex;
uniform sampler2D uBakedLightTex;
uniform sampler2D uDecalMapTex;
uniform sampler2D uDecalAtlasTex;
uniform sampler2D uHeightFieldTex;
uniform float uHasHeightField;
uniform float uShowPlacementGrid;
uniform vec2 uPlacementCenter;
uniform float uShowInfluence;
uniform vec3 uInfluenceColor;
uniform vec4 uIntroPowerWave;

#define GROUND_RECEIVER
// @include ./commonLighting.glsl

layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outNormalDepthId;
layout(location = 2) out vec4 outEmissive;

// Night weight of the baked light map. At 1.0 the worst night review shots ran 1.79x master's mean
// luminance; at 0.5 every shot stays under the 1.6x bound while roads and districts still read as light.
const float BAKED_NIGHT_GAIN = 0.5;

// Decal frame (#95). With +X east and +Z south, a decal facing yaw has forward (sin yaw, cos yaw) and
// right (-cos yaw, sin yaw). Atlas u runs along the right and atlas v from the far (forward) edge to the
// near edge, so a word reads left to right, top to bottom, for a viewer facing the decal's yaw, and an
// arrow drawn pointing up the tile points forward. The frame is a rotation, never a reflection.
// Only hazard rings (decal 3) glow; painted road words and arrows (10..15) stay matte.
float decalGlowWeight(int decalId, float paint, float night) {
  return decalId == 3 ? paint * (0.14 + night * 0.24) : 0.0;
}

float decalLocalX(float relX, float relZ, float yaw) {
  return -relX * cos(yaw) + relZ * sin(yaw);
}

float decalLocalY(float relX, float relZ, float yaw) {
  return -(relX * sin(yaw) + relZ * cos(yaw));
}

void main() {
  // Screen derivatives of the continuous world position, taken in uniform control flow. Decal atlas lookups
  // build their gradients from these, so the fract() wrap and the per-cell decal centres never pick a coarse mip.
  vec2 worldDx = dFdx(vWorldPos.xz);
  vec2 worldDy = dFdy(vWorldPos.xz);
  vec3 viewN = safeNormalize(vViewNormal);
  float linDepth = clamp(length(vViewPos) / 160.0, 0.0, 1.0);
  vec2 mapUv = clamp(vWorldPos.xz / uMapWorldSize, 0.001, 0.999);
  vec3 bakedLight = texture(uBakedLightTex, mapUv).rgb;
  vec2 fogMasks = sampleFogMasks(vWorldPos);
  if (fogMasks.x <= 0.0001 && uShowPlacementGrid < 0.5) {
    vec3 cloudEmissive = vec3(0.0);
    vec3 fogCloudCol = sampleFogCloud(vWorldPos, cloudEmissive);
    // Links and districts glow faintly through unexplored fog, by night only (and stay dark ahead of the intro wave)
    float introWaveFog = computeIntroPowerWaveScale(vWorldPos, uIntroPowerWave);
    vec3 fogBaked = bakedLight * mix(0.03, BAKED_NIGHT_GAIN, uWeatherNight) * introWaveFog;
    fogCloudCol += fogBaked * 0.10;
    cloudEmissive += fogBaked * 0.10;
    outColor = vec4(clamp(fogCloudCol, 0.0, 1.0), 1.0);
    outNormalDepthId = vec4(viewN.xy * 0.5 + 0.5, linDepth, 0.0);
    outEmissive = vec4(cloudEmissive, 0.0);
    return;
  }

  vec4 noiseA = texture(uNoiseTex, vWorldPos.xz * 0.042);
  vec4 noiseB = texture(uNoiseTex, vWorldPos.xz * 0.145);
  vec4 noiseC = texture(uNoiseTex, vWorldPos.xz * 0.52);
  vec4 rootSample = texture(uRootTex, mapUv);
  vec4 infSample = texture(uInfluenceTex, mapUv);

  // Domain-warped organic splat lookup for natural water/marsh shorelines
  vec2 organicWarp = (vec2(noiseA.r, noiseA.g) - 0.5) * 0.022 + (vec2(noiseB.r, noiseB.g) - 0.5) * 0.009;
  vec4 splatOrg = texture(uBiomeTex, clamp(mapUv + organicWarp, 0.002, 0.998));
  vec4 splatSoft = texture(uBiomeTex, clamp(mapUv + organicWarp * 0.45, 0.002, 0.998));

  float acidSurge = clamp(uAcidLevelOffset, 0.0, 2.0);
  float floodElev = -0.35 + acidSurge * 0.68;
  float elevFloodMask = acidSurge > 0.001
    ? smoothstep(floodElev + 0.14, floodElev - 0.16, vWorldPos.y + (noiseA.r - 0.5) * 0.14)
      * smoothstep(0.02, 0.28, splatOrg.r + splatOrg.g * 0.6 + acidSurge * 0.25)
    : 0.0;
  float waterMask = clamp(max(smoothstep(0.42, 0.58, splatOrg.r), elevFloodMask), 0.0, 1.0);
  float shoreWetMask = smoothstep(0.14, 0.46, max(splatOrg.r, elevFloodMask * 0.75));
  float marshMask = smoothstep(0.18, 0.72, splatOrg.g + (noiseA.b - 0.5) * 0.24);
  float concreteMask = smoothstep(0.26, 0.74, splatSoft.b + (noiseB.r - 0.5) * 0.22);

  // Crisp pre-baked world-space road SDF & corridor mask (1 world unit per texel, zero diagonal smearing)
  vec4 roadS = texture(uRoadTex, mapUv);
  float roadSdf = (roadS.r - 0.5) * 12.0;
  float asphaltMask = smoothstep(-0.08, 0.08, roadSdf) * (1.0 - waterMask);
  float curbLip = smoothstep(-0.26, -0.04, roadSdf) * (1.0 - smoothstep(0.02, 0.14, roadSdf)) * (1.0 - waterMask);

  // Detect urban pavement & real-time crater depth directly from crater/influence map + vertex data
  float cDepth = clamp(max(infSample.g, vFlags.z), 0.0, 1.0);
  float cHeat = infSample.b;
  float vLum = dot(vColor, vec3(0.2126, 0.7152, 0.0722));
  float craterDarken = min(clamp(vLum / 0.24, 0.34, 1.0), 1.0 - smoothstep(0.08, 0.72, cDepth) * 0.72);
  float isUrbanPavement = (1.0 - marshMask) * (1.0 - waterMask) * (1.0 - asphaltMask)
    * (1.0 - smoothstep(0.06, 0.16, vColor.r - vColor.b))
    * smoothstep(0.16, 0.26, vLum)
    * smoothstep(0.75, 0.90, vWorldNormal.y);
  float urbanSurfaceMask = clamp(max(max(concreteMask, asphaltMask), isUrbanPavement * 0.72), 0.0, 1.0);
  float isNatural = 1.0 - urbanSurfaceMask * 0.85;

  // Natural soil + weathered urban concrete + marsh moss + dark asphalt blends
  float brushNoise = noiseA.r * 0.65 + noiseB.r * 0.35;
  float brushHigh = smoothstep(0.50, 0.70, brushNoise);
  float brushLow = smoothstep(0.50, 0.70, 1.0 - brushNoise);

  bool isSolarpunk = uSolarpunkMode > 0.5;
  vec3 marshCol = isSolarpunk ? vec3(0.275, 0.447, 0.333) : vec3(0.185, 0.335, 0.255);
  vec3 mossTint = isSolarpunk ? vec3(0.369, 0.541, 0.361) : vec3(0.275, 0.455, 0.215);
  vec3 concreteCol = (isSolarpunk
    ? mix(vec3(0.784, 0.749, 0.659), vec3(0.847, 0.816, 0.737), noiseA.b * 0.6 + noiseB.b * 0.4)
    : mix(vec3(0.325, 0.362, 0.405), vec3(0.395, 0.435, 0.480), noiseA.b * 0.6 + noiseB.b * 0.4)
  ) * mix(0.42, 1.0, craterDarken);
  vec3 asphaltCol = (isSolarpunk
    ? mix(vec3(0.659, 0.616, 0.525), vec3(0.755, 0.715, 0.625), noiseB.g * 0.55 + noiseC.r * 0.45)
    : mix(vec3(0.145, 0.158, 0.180), vec3(0.195, 0.210, 0.236), noiseB.g * 0.55 + noiseC.r * 0.45)
  ) * mix(0.42, 1.0, craterDarken);

  // Preserve vertex-baked cyberpunk urban pavement, natural terracotta dirt, and charred crater soot
  vec3 landAlbedo = vColor * (0.94 + brushNoise * 0.12 + (noiseC.r - 0.5) * 0.10 * isNatural);
  landAlbedo = mix(landAlbedo, marshCol * mix(0.45, 1.0, craterDarken), marshMask * 0.78);
  landAlbedo = mix(landAlbedo, mossTint * mix(0.45, 1.0, craterDarken), marshMask * brushHigh * 0.34);

  // Subtle cliff strata on steeper rocky faces
  if (vWorldNormal.y < 0.84) {
    float ledgeMask = smoothstep(0.62, 0.84, vWorldNormal.y);
    vec3 sandstone = (isSolarpunk ? vec3(0.769, 0.678, 0.529) : vec3(0.75, 0.56, 0.40)) * mix(0.45, 1.0, craterDarken);
    landAlbedo = mix(landAlbedo, sandstone, ledgeMask * 0.42);
    float cliffWeight = smoothstep(0.84, 0.62, vWorldNormal.y);
    float contourFrac = fract(vWorldPos.y * 1.25 + noiseA.r * 0.45);
    float contourLine = 1.0 - smoothstep(0.04, 0.12, min(contourFrac, 1.0 - contourFrac));
    landAlbedo = mix(landAlbedo, uInkColor * 1.32, contourLine * cliffWeight * 0.54);
  }

  // Weathered industrial concrete base pads (or sunlit Solarpunk travertine paving), seams & trim
  if (concreteMask > 0.001) {
    vec2 blockCell = floor(vWorldPos.xz / 44.0);
    float blockTone = fract(sin(dot(blockCell, vec2(41.3, 97.7))) * 43758.5453);
    vec3 blockTint = isSolarpunk ? vec3(1.03, 0.99, 0.93) : vec3(0.84, 0.90, 1.06);
    concreteCol = mix(concreteCol, concreteCol * blockTint, blockTone * (isSolarpunk ? 0.28 : 0.45));
    landAlbedo = mix(landAlbedo, concreteCol, concreteMask * 0.86);
  }
  float urbanPaveMask = clamp(max(concreteMask, isUrbanPavement) * (1.0 - asphaltMask) * (1.0 - waterMask) * (1.0 - marshMask), 0.0, 1.0);
  vec3 grateGlow = vec3(0.0);
  if (urbanPaveMask > 0.02) {
    vec2 slabCell = floor(vWorldPos.xz * 0.25);
    float slabHash = fract(sin(dot(slabCell, vec2(127.1, 311.7))) * 43758.5453);
    vec2 slabUv = fract(vWorldPos.xz * 0.25);
    vec2 slabEdge = min(slabUv, 1.0 - slabUv);
    float minSlabEdge = min(slabEdge.x, slabEdge.y);
    float slabSeam = 1.0 - smoothstep(0.012, 0.036, minSlabEdge);
    // Subtle chamfered bevel highlight along expansion joint lip
    float slabChamfer = smoothstep(0.028, 0.048, minSlabEdge) * (1.0 - smoothstep(0.056, 0.088, minSlabEdge)) * concreteMask;
    vec2 subUv = fract(vWorldPos.xz * 0.5);
    vec2 subEdge = min(subUv, 1.0 - subUv);
    float subSeam = (1.0 - smoothstep(0.008, 0.024, min(subEdge.x, subEdge.y))) * 0.44;
    float paveSeam = clamp(max(slabSeam, subSeam), 0.0, 1.0) * urbanPaveMask * craterDarken;
    // Chamfered concrete pad outer curb trim transition where concrete meets dirt/marsh
    float concreteTrimEdge = smoothstep(0.20, 0.34, concreteMask) * (1.0 - smoothstep(0.46, 0.68, concreteMask)) * urbanPaveMask * craterDarken;
    float concreteOuterLip = smoothstep(0.22, 0.27, concreteMask) * (1.0 - smoothstep(0.29, 0.35, concreteMask)) * urbanPaveMask * craterDarken;
    if (isSolarpunk) {
      // Sunlit travertine tilework with thin warm limestone mortar seams and zero subway grates
      landAlbedo *= mix(1.0, 0.96 + slabHash * 0.08 + (noiseC.g - 0.5) * 0.04, urbanPaveMask * 0.72);
      landAlbedo = mix(landAlbedo, landAlbedo * 1.06, slabChamfer * 0.38 * craterDarken);
      landAlbedo = mix(landAlbedo, concreteCol * 1.08, concreteTrimEdge * 0.44);
      vec3 warmMortar = vec3(0.50, 0.45, 0.37) * mix(0.45, 1.0, craterDarken);
      landAlbedo = mix(landAlbedo, warmMortar, clamp(paveSeam * 0.34 + concreteOuterLip * 0.32, 0.0, 0.52));
    } else {
      landAlbedo *= mix(1.0, 0.92 + slabHash * 0.14 + (noiseC.g - 0.5) * 0.08, urbanPaveMask * 0.80);
      landAlbedo = mix(landAlbedo, landAlbedo * 1.10, slabChamfer * 0.42 * craterDarken);
      landAlbedo = mix(landAlbedo, concreteCol * 1.14, concreteTrimEdge * 0.48);
      landAlbedo = mix(landAlbedo, uInkColor * 1.45, clamp(paveSeam * 0.42 + concreteOuterLip * 0.36, 0.0, 0.65));

      // Recessed cyberpunk sidewalk utility / subway ventilation grates with subtle under-glow
      if (slabHash > 0.88) {
        vec2 gLocal = abs(slabUv - vec2(0.5));
        float inGrate = (1.0 - smoothstep(0.18, 0.22, max(gLocal.x, gLocal.y))) * urbanPaveMask * craterDarken;
        float slatBar = step(0.45, fract(slabUv.x * 16.0));
        landAlbedo = mix(landAlbedo, uInkColor * 1.25, inGrate * slatBar * 0.65);
        if (slabHash > 0.955) {
          vec3 subCol = slabHash > 0.978 ? vec3(0.18, 0.88, 1.0) : vec3(1.0, 0.58, 0.18);
          grateGlow += subCol * (inGrate * (1.0 - slatBar) * (0.28 + uWeatherNight * 0.72));
        }
      }
    }
  }

  // Clean architectural asphalt avenues with to-scale markings driven by exact SDF & single-axis corridors
  float gutterMask = 0.0;
  vec3 roadGlow = grateGlow;
  if (asphaltMask > 0.001 || curbLip > 0.001) {
    float corridorRaw = roadS.b;
    float corridorMask = smoothstep(0.32, 0.78, corridorRaw) * asphaltMask;
    float signedCenter = (roadS.g - 0.5) * 8.0;
    float centerDist = abs(signedCenter);

    // Axis code: 0.0 = N/S, 0.333 = E/W, 0.667 = NE-SW diag, 1.0 = NW-SE diag
    float axisCode = roadS.a;
    float roadLong = vWorldPos.z;
    if (axisCode >= 0.17 && axisCode < 0.50) {
      roadLong = vWorldPos.x;
    } else if (axisCode >= 0.50 && axisCode < 0.83) {
      roadLong = (vWorldPos.x + vWorldPos.z) * 0.70710678;
    } else if (axisCode >= 0.83) {
      roadLong = (vWorldPos.x - vWorldPos.z) * 0.70710678;
    }

    if (isSolarpunk) {
      // Sunlit pale sandstone-cobble promenades with clean stone curb edging & warm flagstone seams
      vec2 cobbleGrid = vec2(roadLong * 0.65, signedCenter * 0.85);
      float cobbleRow = floor(cobbleGrid.y);
      vec2 cobbleStagger = vec2(cobbleGrid.x + mod(cobbleRow, 2.0) * 0.5, cobbleGrid.y);
      vec2 cobbleCell = floor(cobbleStagger);
      float cobbleHash = fract(sin(dot(cobbleCell, vec2(127.1, 311.7))) * 43758.5453);
      vec2 cobbleUv = fract(cobbleStagger);
      vec2 cobbleEdge = min(cobbleUv, 1.0 - cobbleUv);
      float cobbleSeam = (1.0 - smoothstep(0.025, 0.065, min(cobbleEdge.x, cobbleEdge.y))) * asphaltMask * craterDarken;

      float curbJoint = 1.0 - smoothstep(0.02, 0.06, abs(fract(roadLong * 0.5) - 0.5));
      float curbCrown = smoothstep(-0.22, -0.08, roadSdf) * (1.0 - smoothstep(0.00, 0.07, roadSdf));
      vec3 curbStone = mix(vec3(0.76, 0.72, 0.62), vec3(0.89, 0.86, 0.77), curbCrown * 0.72)
        * (1.0 - curbJoint * 0.14)
        * mix(0.45, 1.0, craterDarken);
      vec3 stoneMortar = vec3(0.50, 0.46, 0.38) * mix(0.45, 1.0, craterDarken);
      vec3 centerInlay = vec3(0.86, 0.82, 0.72) * mix(0.45, 1.0, craterDarken);
      float centerStrip = smoothstep(0.14, 0.04, centerDist) * corridorMask * 0.42;
      float shoulderTrim = smoothstep(0.09, 0.02, abs(roadSdf - 0.28)) * asphaltMask * 0.38;

      vec3 promenadeCol = asphaltCol * (0.95 + cobbleHash * 0.10);
      promenadeCol = mix(promenadeCol, centerInlay, clamp(centerStrip + shoulderTrim, 0.0, 0.55) * craterDarken);
      promenadeCol = mix(promenadeCol, stoneMortar, cobbleSeam * 0.24);

      landAlbedo = mix(landAlbedo, promenadeCol, asphaltMask * 0.96);
      landAlbedo = mix(landAlbedo, curbStone, curbLip * 0.88);
      gutterMask = 0.0;
      roadGlow = vec3(0.0);
    } else {
      // Subtle darker tire-wear tracks centered in each lane (~0.95u from centerline)
      float tireTrack = (1.0 - smoothstep(0.10, 0.34, abs(centerDist - 0.95))) * corridorMask;
      // Wet-gutter channel along inner curb edge (~0.0..0.48u inside asphalt boundary)
      gutterMask = smoothstep(-0.02, 0.09, roadSdf) * (1.0 - smoothstep(0.28, 0.62, roadSdf)) * asphaltMask;

      // Crisp, to-scale lane markings proportioned to street vehicles (~0.6u-0.75u car width)
      float dashPhase = fract(roadLong * 0.42);
      float centerDash = smoothstep(0.068, 0.020, centerDist)
        * smoothstep(0.18, 0.24, dashPhase)
        * (1.0 - smoothstep(0.62, 0.68, dashPhase))
        * corridorMask;

      // Constant-width outer shoulder edge line inset cleanly inside curb (works around turns & intersections)
      float shoulderLine = smoothstep(0.062, 0.018, abs(roadSdf - 0.32)) * asphaltMask;

      // Approach-lane stop bar & perpendicular zebra crosswalk bars at grid crossings / junctions
      float crosswalkZone = smoothstep(0.10, 0.19, corridorRaw)
        * (1.0 - smoothstep(0.32, 0.44, corridorRaw))
        * asphaltMask
        * smoothstep(0.28, 0.46, roadSdf);
      float zebraPhase = fract(signedCenter * 1.65 + 0.25);
      float zebraBar = smoothstep(0.16, 0.24, zebraPhase) * (1.0 - smoothstep(0.72, 0.80, zebraPhase));
      float crosswalk = crosswalkZone * zebraBar;

      float stopZone = smoothstep(0.36, 0.42, corridorRaw) * (1.0 - smoothstep(0.46, 0.54, corridorRaw)) * asphaltMask;
      float stopBar = stopZone * step(0.14, centerDist) * smoothstep(0.30, 0.46, roadSdf);

      // Subtle recessed road edge cat's-eye reflectors every ~4 world units
      float studCycle = fract(roadLong * 0.25);
      float catEye = smoothstep(0.055, 0.015, abs(studCycle - 0.5))
        * smoothstep(0.065, 0.020, abs(roadSdf - 0.26))
        * corridorMask * craterDarken;

      vec3 roadAmber = vec3(0.78, 0.60, 0.22);
      vec3 roadWhite = vec3(0.76, 0.80, 0.84);
      // Chamfered concrete curb trim: lighter bevel crown, darker gutter lip & expansion joints every 2u
      float curbJoint = 1.0 - smoothstep(0.02, 0.06, abs(fract(roadLong * 0.5) - 0.5));
      float curbCrown = smoothstep(-0.22, -0.08, roadSdf) * (1.0 - smoothstep(0.00, 0.07, roadSdf));
      vec3 curbConcrete = mix(vec3(0.22, 0.25, 0.29), vec3(0.34, 0.38, 0.43), curbCrown * 0.68)
        * (1.0 - curbJoint * 0.18)
        * mix(0.45, 1.0, craterDarken);

      float tarSeam = smoothstep(0.86, 0.95, noiseB.b) * asphaltMask * craterDarken;
      float paintWear = 0.88 + noiseC.r * 0.12;
      vec3 roadPainted = asphaltCol * (1.0 - tireTrack * 0.16 - tarSeam * 0.22 - gutterMask * 0.12);
      roadPainted = mix(roadPainted, roadAmber, centerDash * 0.76 * paintWear * craterDarken);
      roadPainted = mix(
        roadPainted,
        roadWhite,
        clamp(shoulderLine * 0.42 + stopBar * 0.54 + crosswalk * 0.68, 0.0, 0.72) * paintWear * craterDarken
      );

      landAlbedo = mix(landAlbedo, roadPainted, asphaltMask * 0.97);
      landAlbedo = mix(landAlbedo, curbConcrete, curbLip * 0.86);

      // Subtle recessed avenue cat's-eye & sidewalk vent glow (zero intersection contour blobs)
      vec3 studGlowCol = mix(vec3(0.22, 0.86, 1.0), vec3(1.0, 0.68, 0.22), step(0.5, fract(roadLong * 0.05)));
      roadGlow = studGlowCol * (catEye * (0.14 + uWeatherNight * 0.42)) + grateGlow;
    }
  }

  // Damp muddy-moss bank collar before river water (warm limestone pebble shore on Solarpunk maps)
  vec3 shoreCol = isSolarpunk ? vec3(0.58, 0.59, 0.49) : vec3(0.18, 0.27, 0.20);
  landAlbedo = mix(landAlbedo, shoreCol, shoreWetMask * (isSolarpunk ? 0.38 : 0.52));
  landAlbedo = clamp(landAlbedo * (1.0 + (brushHigh - brushLow) * 0.045), 0.0, 1.0);

  // Map-space baked ground decals: parking bays, helipad H, hazard rings, stains, track ballast & wet apron hooks
  vec2 decalTexCoord = clamp(mapUv, 0.001, 0.999) * 384.0;
  vec2 decalCell = clamp(floor(decalTexCoord), vec2(0.0), vec2(383.0));
  vec2 decalTexCenter = (decalCell + 0.5) * (uMapWorldSize / 384.0);
  vec4 decalRaw = texelFetch(uDecalMapTex, ivec2(decalCell), 0);
  int dRByte = int(round(decalRaw.r * 255.0));
  int dAByte = int(round(decalRaw.a * 255.0));
  int decalId = dRByte & 15;
  int decalHueId = (dRByte >> 4) & 7;
  int decalYawCode = ((dRByte >> 7) << 3) | (dAByte & 7);
  int decalRadCode = (dAByte >> 3) & 3;
  int decalStainOverlay = (dAByte >> 5) & 3;
  float decalWetPad = float((dAByte >> 7) & 1);
  bool hasCoverOutline = (decalId == 0 && decalHueId == 6);
  vec3 decalGlow = vec3(0.0);

  if ((decalId > 0 || hasCoverOutline || decalStainOverlay > 0) && waterMask < 0.72) {
    float decDx = (decalRaw.g - 0.5) * 32.0;
    float decDz = (decalRaw.b - 0.5) * 32.0;
    vec2 decCenter = decalTexCenter - vec2(decDx, decDz);
    float decRad = decalRadCode == 0 ? 3.5 : (decalRadCode == 1 ? 5.2 : (decalRadCode == 2 ? 7.4 : 10.5));
    float decYaw = float(decalYawCode) * (6.2831853 / 16.0);
    vec2 relW = vWorldPos.xz - decCenter;
    vec2 localPos = vec2(decalLocalX(relW.x, relW.y, decYaw), decalLocalY(relW.x, relW.y, decYaw));
    vec2 localUv = localPos / (decRad * 2.0) + 0.5;
    vec2 localDx = vec2(decalLocalX(worldDx.x, worldDx.y, decYaw), decalLocalY(worldDx.x, worldDx.y, decYaw));
    vec2 localDy = vec2(decalLocalX(worldDy.x, worldDy.y, decYaw), decalLocalY(worldDy.x, worldDy.y, decYaw));
    float inBounds = step(0.0, localUv.x) * step(localUv.x, 1.0) * step(0.0, localUv.y) * step(localUv.y, 1.0);
    float dryMask = (1.0 - waterMask) * mix(0.45, 1.0, craterDarken);

    if (decalStainOverlay > 0) {
      int stainTile = decalStainOverlay == 1 ? 5 : (decalStainOverlay == 2 ? 4 : 6);
      vec2 stainOrigin = vec2(mod(float(stainTile), 4.0), floor(float(stainTile) / 4.0)) * 0.25;
      bool stainOnDecal = decalId >= 4 && decalId <= 6;
      vec2 stainLocal = stainOnDecal ? localUv : fract(vWorldPos.xz * 0.075 + organicWarp * 1.2);
      vec2 stainUv = stainOrigin + clamp(stainLocal, 0.04, 0.96) * 0.25;
      float stainScale = stainOnDecal ? 0.25 / (decRad * 2.0) : 0.25 * 0.075;
      vec2 stainDx = (stainOnDecal ? localDx : worldDx) * stainScale;
      vec2 stainDy = (stainOnDecal ? localDy : worldDy) * stainScale;
      vec4 stainSample = textureGrad(uDecalAtlasTex, stainUv, stainDx, stainDy);
      float radFade = 1.0 - smoothstep(0.22, 0.98, length(localPos) / max(decRad, 0.5));
      float stainAmt = stainSample.r * radFade * (1.0 - waterMask);
      if (decalStainOverlay == 1) {
        vec3 oilCol = mix(vec3(0.07, 0.075, 0.09), vec3(0.14, 0.12, 0.20), stainSample.b * 0.65);
        landAlbedo = mix(landAlbedo, oilCol, stainAmt * 0.68);
      } else if (decalStainOverlay == 2) {
        landAlbedo = mix(landAlbedo, vec3(0.11, 0.095, 0.09), stainAmt * 0.72);
      } else {
        vec3 acidCol = mix(vec3(0.24, 0.42, 0.14), vec3(0.40, 0.78, 0.20), stainSample.b * 0.55);
        landAlbedo = mix(landAlbedo, acidCol, stainAmt * 0.68);
        decalGlow += vec3(0.32, 0.78, 0.16) * (stainAmt * 0.16);
      }
    }

    if ((decalId > 0 || hasCoverOutline) && inBounds > 0.5 && !(decalId >= 4 && decalId <= 6 && decalStainOverlay > 0)) {
      vec2 sampleLocal = localUv;
      vec2 sampleDx = localDx / (decRad * 2.0);
      vec2 sampleDy = localDy / (decRad * 2.0);
      if (decalId == 7) {
        sampleLocal = vec2(fract(localPos.y * 0.28), clamp(localPos.x / (decRad * 1.5) + 0.5, 0.05, 0.95));
        sampleDx = vec2(localDx.y * 0.28, localDx.x / (decRad * 1.5));
        sampleDy = vec2(localDy.y * 0.28, localDy.x / (decRad * 1.5));
      }
      vec2 tileOrigin = vec2(mod(float(decalId), 4.0), floor(float(decalId) / 4.0)) * 0.25;
      vec4 atlasSample = textureGrad(
        uDecalAtlasTex,
        tileOrigin + clamp(sampleLocal, 0.04, 0.96) * 0.25,
        sampleDx * 0.25,
        sampleDy * 0.25
      );

      vec3 decalTint = vec3(0.84, 0.82, 0.72);
      if (decalHueId == 1) decalTint = vec3(0.40, 1.00, 0.20);
      else if (decalHueId == 2) decalTint = vec3(0.667, 0.957, 1.00);
      else if (decalHueId == 3) decalTint = vec3(1.00, 0.60, 0.078);
      else if (decalHueId == 4) decalTint = vec3(0.702, 0.302, 1.00);
      else if (decalHueId == 5) decalTint = vec3(0.95, 0.72, 0.24);
      else if (decalHueId == 6) decalTint = vec3(0.27, 0.92, 1.00);
      else if (decalHueId == 7) decalTint = vec3(0.42, 0.31, 0.23);

      if (hasCoverOutline) {
        // Cover ring: dark ink edge first, cyan core on top, faint glow so it reads under lit kits and at night
        float coverInkW = atlasSample.g * dryMask * 0.62;
        float coverPaintW = atlasSample.r * dryMask * 0.72;
        landAlbedo = mix(landAlbedo, uInkColor * 0.6, coverInkW);
        landAlbedo = mix(landAlbedo, decalTint, coverPaintW);
        decalGlow += decalTint * (atlasSample.r * dryMask * (0.08 + uWeatherNight * 0.22));
      } else {
        float paintW = atlasSample.r * dryMask * 0.86;
        float inkW = atlasSample.g * dryMask * 0.52;
        landAlbedo = mix(landAlbedo, decalTint, paintW);
        landAlbedo = mix(landAlbedo, uInkColor * 1.25, inkW);
      }
      decalGlow += decalTint * decalGlowWeight(decalId, atlasSample.r * dryMask, uWeatherNight);
    }
  }

  // Dynamic snow accumulation + carved vehicle/infantry tracks
  float snowFinal = 0.0;
  if (uWeatherSnow > 0.005) {
    float snowTrack = texture(uSnowTrackTex, mapUv).r;
    float snowCover = clamp(
      uWeatherSnow * smoothstep(0.45, 0.85, vWorldNormal.y) * (0.72 + 0.28 * noiseA.r) * (1.0 - waterMask) * (1.0 - cHeat * 0.85),
      0.0,
      0.96
    );
    snowFinal = snowCover * (1.0 - snowTrack * 0.78);
    vec3 snowCol = vec3(0.88, 0.93, 0.98) * (0.96 + noiseC.r * 0.07);
    vec3 trackSlate = vec3(0.42, 0.48, 0.56);
    landAlbedo = mix(landAlbedo, trackSlate, snowCover * snowTrack * 0.72);
    landAlbedo = mix(landAlbedo, snowCol, snowFinal);
  }

  // Organic world-space puddles on urban pavement/asphalt & permanent nocturnal gutter dampness
  float pField = noiseA.b * 0.56 + noiseB.r * 0.44;
  float flatUrban = max(urbanSurfaceMask, decalWetPad)
    * smoothstep(0.92, 0.98, vWorldNormal.y)
    * (1.0 - snowFinal) * (1.0 - waterMask) * (1.0 - smoothstep(0.18, 0.85, cDepth));
  float rainPuddle = uWeatherWetness > 0.005
    ? smoothstep(0.56, 0.69, pField) * (0.50 + 0.50 * asphaltMask) * smoothstep(0.08, 0.68, uWeatherWetness)
    : 0.0;
  float nocturnalPuddle = isSolarpunk
    ? 0.0
    : smoothstep(0.66, 0.78, pField) * (0.38 + 0.62 * gutterMask) * (0.28 + 0.72 * uWeatherNight);
  float puddleMask = clamp(max(rainPuddle, nocturnalPuddle * 0.68) * flatUrban, 0.0, 1.0);
  if (uWeatherWetness > 0.005) {
    float wetFactor = uWeatherWetness * (1.0 - snowFinal) * (1.0 - waterMask);
    landAlbedo *= mix(1.0, 0.87, wetFactor);
  }
  landAlbedo *= mix(1.0, 0.78, puddleMask * 0.85);

  // Dramatic 3D blast crater shading: dark cavity AO, charred soot halo, radial rim fractures & hot slag core
  float pitAO = 0.0;
  vec3 slagGlow = vec3(0.0);
  if (cDepth > 0.025) {
    float rimHalo = smoothstep(0.03, 0.20, cDepth) * (1.0 - smoothstep(0.32, 0.66, cDepth));
    pitAO = smoothstep(0.18, 0.85, cDepth);

    // Radial fracture spokes radiating around the upturned concrete/asphalt rim lip
    float tileUv = 2.0 / max(uMapWorldSize, 1.0);
    float cL = texture(uInfluenceTex, clamp(mapUv + vec2(-tileUv, 0.0), 0.002, 0.998)).g;
    float cR = texture(uInfluenceTex, clamp(mapUv + vec2( tileUv, 0.0), 0.002, 0.998)).g;
    float cD = texture(uInfluenceTex, clamp(mapUv + vec2(0.0, -tileUv), 0.002, 0.998)).g;
    float cU = texture(uInfluenceTex, clamp(mapUv + vec2(0.0,  tileUv), 0.002, 0.998)).g;
    vec2 cGrad = vec2(cR - cL, cU - cD);
    float gradMag = length(cGrad);
    float radAng = atan(cGrad.y, cGrad.x);
    float crackJitter = noiseB.r * 0.58 + noiseA.g * 0.42;
    float spokeDist = abs(fract(radAng * (9.0 / 6.2831853) + crackJitter * 0.52) - 0.5) * 2.0;
    float radialCrack = (1.0 - smoothstep(0.03, 0.12, spokeDist)) * smoothstep(0.03, 0.16, gradMag) * rimHalo;
    float ringCrack = (1.0 - smoothstep(0.04, 0.13, abs(fract(cDepth * 4.2 + noiseB.b * 0.28) - 0.5))) * rimHalo * 0.62;
    float fracture = clamp(max(radialCrack, ringCrack), 0.0, 1.0);

    vec3 scorchedRim = vec3(0.24, 0.19, 0.16);
    vec3 pitSoot = vec3(0.085, 0.080, 0.090);
    landAlbedo = mix(landAlbedo, scorchedRim, rimHalo * 0.66);
    landAlbedo = mix(landAlbedo, pitSoot, pitAO * 0.82);
    landAlbedo = mix(landAlbedo, uInkColor * 0.85, fracture * 0.84);

    // Subtle glowing hot slag/ember core inside deep fresh impact bowls
    float hotMask = smoothstep(0.48, 0.88, cDepth) * smoothstep(0.38, 0.76, noiseB.r * 0.68 + noiseA.r * 0.32) * (0.35 + 0.65 * cHeat);
    float emberPulse = 0.76 + 0.24 * sin(uTime * 4.2 + vWorldPos.x * 1.7 + vWorldPos.z * 1.3);
    vec3 emberCol = mix(vec3(0.92, 0.26, 0.05), vec3(1.0, 0.66, 0.16), smoothstep(0.62, 0.94, cDepth));
    slagGlow = emberCol * (hotMask * emberPulse * 0.68);
  }

  // Subterranean Vitrix bio-mineral soil staining & capillary veins (R=std, G=volatile, B=moisture; R+G=Starfire)
  float viridianRoot = rootSample.r;
  float voltaicRoot = rootSample.g;
  float moisture = rootSample.b;
  float virMask = 0.0;
  float volMask = 0.0;
  float starMask = 0.0;
  vec3 rootGlow = min(roadGlow, vec3(0.44));
  if ((viridianRoot > 0.05 || voltaicRoot > 0.05 || moisture > 0.001) && isNatural > 0.001) {
    float starfireRoot = smoothstep(0.18, 0.42, min(viridianRoot, voltaicRoot));
    float virSolo = viridianRoot * (1.0 - starfireRoot);
    float volSolo = voltaicRoot * (1.0 - starfireRoot);

    float stainVir = smoothstep(0.06, 0.52, virSolo) * isNatural;
    float stainVol = smoothstep(0.06, 0.52, volSolo) * isNatural;
    float stainStar = smoothstep(0.08, 0.50, starfireRoot) * isNatural;
    vec3 virSoil = vec3(0.24, 0.21, 0.16);
    vec3 volSoil = vec3(0.16, 0.15, 0.22);
    vec3 starSoil = vec3(0.26, 0.14, 0.22);
    landAlbedo = mix(landAlbedo, virSoil, stainVir * 0.50);
    landAlbedo = mix(landAlbedo, volSoil, stainVol * 0.55);
    landAlbedo = mix(landAlbedo, starSoil, stainStar * 0.58);
    landAlbedo = mix(landAlbedo, landAlbedo * vec3(0.84, 0.88, 0.82), moisture * 0.35 * isNatural);

    float vein = smoothstep(0.68, 0.92, max(noiseA.g * 0.85, noiseB.b * 0.92));
    virMask = smoothstep(0.16, 0.54, virSolo) * vein * isNatural;
    volMask = smoothstep(0.16, 0.54, volSolo) * vein * isNatural;
    starMask = smoothstep(0.14, 0.50, starfireRoot) * vein * isNatural;

    float pulse = 0.78 + 0.22 * sin(uTime * 2.2 + vWorldPos.x * 0.4 + vWorldPos.z * 0.4);
    float starPulse = 0.82 + 0.18 * sin(uTime * 3.6 + vWorldPos.x * 0.55 - vWorldPos.z * 0.45);
    float virIntensity = min(virMask * 0.22 * pulse, 0.24);
    float volIntensity = min(volMask * 0.34 * pulse, 0.36);
    float starIntensity = min(starMask * 0.52 * starPulse, 0.56);
    vec3 virGlow = vec3(0.68, 0.46, 0.20) * virIntensity;
    vec3 volGlow = vec3(0.62, 0.28, 0.74) * volIntensity;
    vec3 starVeinCol = mix(vec3(1.00, 0.22, 0.68), vec3(1.00, 0.84, 0.32), 0.5 + 0.5 * sin(uTime * 2.8 + noiseA.r * 6.283));
    vec3 starGlow = starVeinCol * starIntensity;
    rootGlow = min(min(virGlow + volGlow + roadGlow, vec3(0.44)) + starGlow, vec3(0.68));
  }

  float landShadow;
  vec3 litLand = computeComicLighting(landAlbedo, vWorldPos, vWorldNormal, vViewPos, vFlags.y, fogMasks, landShadow);

  // Localized rain/nocturnal puddle specular, wet-gutter sheen & raindrop ripples
  float wetSheenDrive = max(uWeatherWetness, max(puddleMask * 0.55, gutterMask * (0.28 + uWeatherNight * 0.48)));
  if (wetSheenDrive > 0.01 && snowFinal < 0.8 && waterMask < 0.5) {
    vec3 wn = safeNormalize(vWorldNormal);
    vec3 wv = safeNormalize(uCameraPos - vWorldPos);
    vec3 wh = safeNormalize(uSunDir + wv);
    float specBase = max(dot(wn, wh), 0.0);
    if (puddleMask > 0.02) {
      float rippleHighlight = 0.0;
      if (uWeatherWetness > 0.05) {
        vec2 rpCell = floor(vWorldPos.xz * 1.15);
        vec2 rpFrac = fract(vWorldPos.xz * 1.15) - 0.5;
        float rpHash = fract(sin(dot(rpCell, vec2(127.1, 311.7))) * 43758.5453);
        float rpT = fract(uTime * 0.85 + rpHash);
        float rpRing = 1.0 - smoothstep(0.02, 0.07, abs(length(rpFrac) - rpT * 0.44));
        rippleHighlight = rpRing * (1.0 - rpT) * puddleMask * uWeatherWetness * fogMasks.x;
      }
      float puddleSpec = smoothstep(0.76, 0.92, specBase) * puddleMask * fogMasks.x;
      litLand += (uSunColor * 0.55 + vec3(0.32, 0.42, 0.54)) * (puddleSpec * 0.24 + rippleHighlight * 0.16);
    }
    float gutterBankSpec = smoothstep(0.80, 0.93, specBase)
      * max(gutterMask, shoreWetMask * (1.0 - waterMask) * 0.65)
      * (1.0 - snowFinal) * (1.0 - waterMask) * fogMasks.x;
    litLand += vec3(0.52, 0.66, 0.82) * (gutterBankSpec * (0.04 + uWeatherNight * 0.06 + uWeatherWetness * 0.08));
  }
  if (uWeatherLightning > 0.01) {
    litLand += vec3(0.75, 0.85, 1.0) * (uWeatherLightning * 0.22 * fogMasks.x);
  }

  // Strong dark cavity ambient occlusion inside deep blasted crater bowls
  if (pitAO > 0.01) {
    float rimCatch = smoothstep(0.15, 0.65, dot(safeNormalize(vWorldNormal), uSunDir));
    litLand *= mix(1.0, mix(0.44, 0.82, rimCatch), pitAO);
  }

  // Short-range height-field foundation contact AO for buildings & tall static props (visible at all PerfGovernor levels)
  if (uHasHeightField > 0.5 && uMapWorldSize > 1.0) {
    float hfSpan = 1.45 / uMapWorldSize;
    vec2 hfC = texture(uHeightFieldTex, mapUv).rg;
    vec2 hfN = texture(uHeightFieldTex, clamp(mapUv + vec2(0.0, hfSpan), 0.001, 0.999)).rg;
    vec2 hfS = texture(uHeightFieldTex, clamp(mapUv - vec2(0.0, hfSpan), 0.001, 0.999)).rg;
    vec2 hfE = texture(uHeightFieldTex, clamp(mapUv + vec2(hfSpan, 0.0), 0.001, 0.999)).rg;
    vec2 hfW = texture(uHeightFieldTex, clamp(mapUv - vec2(hfSpan, 0.0), 0.001, 0.999)).rg;
    float occC = max(0.0, hfC.g - hfC.r);
    float occRing = (max(0.0, hfN.g - hfN.r) + max(0.0, hfS.g - hfS.r) + max(0.0, hfE.g - hfE.r) + max(0.0, hfW.g - hfW.r)) * 0.25;
    float contactOcc = smoothstep(0.015, 0.20, max(occC * 0.55, occRing));
    litLand *= mix(1.0, 0.72, contactOcc * (1.0 - waterMask) * fogMasks.x);
  }

  float introWave = computeIntroPowerWaveScale(vWorldPos, uIntroPowerWave);
  vec3 cloudEmissive = vec3(0.0);
  vec3 fogCloudCol = fogMasks.x < 0.999 ? sampleFogCloud(vWorldPos, cloudEmissive) : vec3(0.0);
  // Baked light map, one budget across its three paths: it tints the lit ground through the albedo
  // (so tile lines, lot outlines and road paint stay readable), adds a small share to the emissive
  // buffer for bloom, and feeds the traced bounce in rtGi.frag. Close to nothing by day.
  float bakedNight = mix(0.03, BAKED_NIGHT_GAIN, uWeatherNight);
  if (fogMasks.x < 0.999) {
    vec3 fogBaked = bakedLight * bakedNight * introWave;
    fogCloudCol += fogBaked * 0.10;
    cloudEmissive += fogBaked * 0.10;
  }

  float glowFade = fogMasks.x * mix(0.35, 1.0, fogMasks.y);
  vec3 bakedPool = bakedLight * bakedNight * (1.0 - waterMask * 0.65) * introWave;
  vec3 bakedGlow = bakedPool * 0.07 * glowFade;
  vec3 landGlow = (rootGlow * introWave + slagGlow + decalGlow * introWave) * glowFade;
  float veinBlend = clamp(max(max(virMask, volMask), starMask) * 0.48, 0.0, 0.58) * fogMasks.x;
  litLand = mix(litLand, landGlow * 1.1, veinBlend);
  litLand += landGlow * 0.42 + bakedPool * (landAlbedo * 0.6 + 0.02) * mix(0.45, 1.0, fogMasks.y);
  litLand = mix(fogCloudCol, litLand, fogMasks.x);

  // Animated organic luminous acid-green river water seamlessly blended along curved shorelines
  vec3 finalTerrain = litLand;
  vec3 finalEmissive = landGlow + bakedGlow + cloudEmissive * (1.0 - fogMasks.x);
  if (waterMask > 0.001) {
    float surgeSpeed = 1.0 + acidSurge * 0.85;
    vec2 wUv1 = vWorldPos.xz * 0.065 + vec2(uTime * 0.045 * surgeSpeed, uTime * 0.020 * surgeSpeed);
    vec2 wUv2 = vWorldPos.xz * 0.115 + vec2(-uTime * 0.028 * surgeSpeed, uTime * 0.046 * surgeSpeed);
    float w1 = texture(uPanelInkTex, wUv1).b;
    float w2 = texture(uPanelInkTex, wUv2).b;
    float waveField = w1 * 0.56 + w2 * 0.44;
    float rippleBand = abs(fract(waveField * 3.1) - 0.5) * 2.0;
    float rippleLine = 1.0 - smoothstep(0.04, 0.14, rippleBand);
    float crestMask = smoothstep(0.60, 0.82, waveField);
    float shoreFoam = smoothstep(0.74, 0.44, max(splatOrg.r, elevFloodMask * 0.82) + (noiseB.r - 0.5) * 0.18) * waterMask;

    vec3 seepBase = isSolarpunk
      ? vec3(0.141, 0.588, 0.639)
      : mix(vec3(0.525, 0.859, 0.388), vec3(0.60, 0.96, 0.34), clamp(acidSurge * 0.65, 0.0, 1.0));
    vec3 seepMint = isSolarpunk
      ? vec3(0.424, 0.824, 0.839)
      : mix(vec3(0.682, 0.949, 0.533), vec3(0.84, 1.00, 0.52), clamp(acidSurge * 0.65, 0.0, 1.0));
    vec3 oliveInk = isSolarpunk ? vec3(0.06, 0.28, 0.34) : vec3(0.14, 0.31, 0.14);

    vec3 waterCol = mix(seepBase, seepMint, crestMask * 0.62 + shoreFoam * 0.78);
    waterCol = mix(waterCol, oliveInk, rippleLine * (isSolarpunk ? 0.30 : 0.50) * (1.0 - shoreFoam * 0.7));
    waterCol *= mix(0.84, 1.05, landShadow);
    waterCol = applyExploredTwilight(waterCol, fogMasks.y);
    waterCol = applyAtmosphericHaze(waterCol, vViewPos, vWorldPos.y);
    waterCol = mix(fogCloudCol, waterCol, fogMasks.x);

    float waterPulse = (0.84 + 0.16 * sin(uTime * 2.2 + noiseA.r * 6.283)) * (1.0 + acidSurge * 0.25);
    vec3 riverGlow = isSolarpunk
      ? vec3(0.282, 0.749, 0.706) * (0.14 + uWeatherNight * 0.42) * (0.55 + crestMask * 0.45)
      : mix(seepBase * 0.38, seepMint * 0.65, crestMask * 0.5 + shoreFoam * 0.5);
    riverGlow *= waterPulse * fogMasks.x * mix(0.35, 1.0, fogMasks.y);

    finalTerrain = mix(litLand, waterCol, waterMask);
    finalEmissive = mix(landGlow + bakedGlow, riverGlow, waterMask) + cloudEmissive * (1.0 - fogMasks.x);
  }

  // Unified GPU base influence frontier (single crisp union contour at inf == 0.5, zero internal overlaps)
  if (uShowInfluence > 0.01) {
    float inf = infSample.r;
    float borderDist = abs(inf - 0.5);
    float outerLine = 1.0 - smoothstep(0.018, 0.048, borderDist);
    float outerHalo = (1.0 - smoothstep(0.04, 0.14, borderDist)) * 0.30;
    float insideMask = smoothstep(0.47, 0.53, inf);
    float outsideMask = 1.0 - insideMask;
    float placeWeight = smoothstep(0.45, 0.85, uShowInfluence);

    // Subtle dimming outside buildable territory while placing a structure
    finalTerrain *= mix(1.0, 0.80, outsideMask * placeWeight * 0.78 * fogMasks.x);

    vec3 frontierCol = mix(uInfluenceColor, vec3(0.24, 0.96, 1.0), 0.42);
    float frontierPulse = 0.88 + 0.12 * sin(uTime * 3.8 + (vWorldPos.x + vWorldPos.z) * 0.22);

    // Faint tactical grid inside buildable territory during placement
    vec2 infGridUv = fract(vWorldPos.xz * 0.5);
    vec2 infGridEdge = min(infGridUv, 1.0 - infGridUv);
    float infGrid = (1.0 - smoothstep(0.016, 0.040, min(infGridEdge.x, infGridEdge.y))) * insideMask * placeWeight;

    finalTerrain = mix(finalTerrain, frontierCol, insideMask * placeWeight * 0.06 * fogMasks.x);
    finalTerrain = mix(finalTerrain, frontierCol, infGrid * 0.14 * fogMasks.x);
    finalTerrain = mix(
      finalTerrain,
      frontierCol * 1.15,
      clamp((outerLine * 0.88 + outerHalo) * uShowInfluence * frontierPulse, 0.0, 0.92) * fogMasks.x
    );
    finalEmissive += frontierCol * (outerLine * 0.54 + outerHalo * 0.24) * uShowInfluence * frontierPulse * fogMasks.x;
  }

  // Holographic cyan grid rendered ONLY when placing a structure
  if (uShowPlacementGrid > 0.5) {
    float distToPlace = length(vWorldPos.xz - uPlacementCenter);
    float gridFade = smoothstep(20.0, 5.0, distToPlace);
    vec2 gridUv = fract(vWorldPos.xz / 2.0);
    vec2 gridDist = min(gridUv, 1.0 - gridUv);
    float gLine = 1.0 - smoothstep(0.025, 0.055, min(gridDist.x, gridDist.y));
    finalTerrain = mix(finalTerrain, vec3(0.18, 0.92, 1.0), gLine * gridFade * 0.55);
  }

  float ssrEnabled = 1.0 - clamp(uDisableWetCurbSsr, 0.0, 1.0);
  float gutterReflect = gutterMask * (0.34 + uWeatherNight * 0.34 + uWeatherWetness * 0.28);
  float bankReflect = shoreWetMask * (1.0 - waterMask) * (0.20 + uWeatherNight * 0.18 + uWeatherWetness * 0.26);
  float puddleReflect = puddleMask * (0.58 + uWeatherNight * 0.20 + uWeatherWetness * 0.22);
  float curbReflect = curbLip * (0.12 + uWeatherNight * 0.14 + uWeatherWetness * 0.20);
  float apronReflect = decalWetPad * (0.18 + uWeatherNight * 0.20 + uWeatherWetness * 0.42);
  float wetSurfaceReflect = max(max(puddleReflect, gutterReflect), max(max(bankReflect, curbReflect), apronReflect)) * (1.0 - snowFinal) * ssrEnabled;
  float terrainReflectMask = clamp(max(wetSurfaceReflect, waterMask * 0.32), 0.0, 0.90) * fogMasks.x;
  outColor = vec4(clamp(finalTerrain, 0.0, 1.0), 1.0);
  // objectId = 0.0 strictly for terrain so flat ground has zero Sobel zebra noise
  outNormalDepthId = vec4(viewN.xy * 0.5 + 0.5, linDepth, 0.0);
  outEmissive = vec4(finalEmissive, terrainReflectMask);
}

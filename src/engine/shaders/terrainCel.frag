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
// @include ./terrainMaterial.glsl

layout(location = 0) out vec4 outNormalDepthId;
layout(location = 1) out vec4 outColor;
layout(location = 2) out vec4 outEmissive;

// Night weight of the baked light map. At 1.0 the worst night review shots ran 1.79x master's mean
// luminance; at 0.5 every shot stays under the 1.6x bound while roads and districts still read as light.
const float BAKED_NIGHT_GAIN = 0.5;

// Decal frame (#95). With +X east and +Z south, a decal facing yaw has forward (sin yaw, cos yaw) and
// right (-cos yaw, sin yaw). Atlas u runs along the right and atlas v from the far (forward) edge to the
// near edge, so a word reads left to right, top to bottom, for a viewer facing the decal's yaw, and an
// arrow drawn pointing up the tile points forward. The frame is a rotation, never a reflection.
// Only localized material traces (decal 3) glow; painted road words and arrows (10..15) stay matte.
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
  // build their gradients from these (avoiding undefined derivatives in divergent branches, which also
  // triggers a fatal AGXCompilerCore crash on Apple M5 / Metal 4).
  vec3 worldPosDx = dFdx(vWorldPos);
  vec3 worldPosDy = dFdy(vWorldPos);
  vec2 worldDx = worldPosDx.xz;
  vec2 worldDy = worldPosDy.xz;
  // World units under one pixel. Ink fades and widens with it, so fine lines never alias.
  float inkPixel = 0.5 * (length(worldPosDx) + length(worldPosDy));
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
    // Allow tall raised rock cliff crests (vFlags.x == 2.0, y > 2.6) to preserve subtle ridge
    // normal/depth so misty craggy cliff silhouettes loom through the 3D volumetric smoke.
    bool isTallCliff = vFlags.x > 1.5 && vFlags.x < 2.5 && vWorldPos.y > 2.6;
    float cliffPeek = isTallCliff ? smoothstep(2.6, 5.2, vWorldPos.y) * 0.72 : 0.0;
    outColor = vec4(clamp(fogCloudCol, 0.0, 1.0), 1.0);
    outNormalDepthId = fogMaskedNormalDepth(viewN, linDepth, vWorldPos, 0.0, cliffPeek);
    outEmissive = vec4(cloudEmissive, 0.0);
    return;
  }

  if (vFlags.x > 1.5) {
    bool foliage = vFlags.x == 3.0;
    vec3 rock = vFlags.x > 2.5 ? mix(vColor, vec3(.66,.76,.90),uWeatherSnow*.77)
                        : rockSurface(vWorldPos,vWorldNormal,vColor,vUv.y,worldPosDx,worldPosDy,inkPixel);
    if (foliage) {
      float edge = smoothstep(0.60, 0.68, vUv.y);
      rock *= (0.82 + edge * 0.27) * (1.0 - 0.11 * uWeatherWetness);
    }
    float shade;
    // The caps of a plateau are lit as one level sheet, or single cells would flip between two cel bands.
    float level = foliage || vUv.x < 0.5 ? 0.0 : 0.9 * smoothstep(0.50, 0.64, vWorldNormal.y);
    vec3 face = safeNormalize(mix(vWorldNormal, vec3(0.0, 1.0, 0.0), level));
    vec3 lit = computeComicLighting(rock,vWorldPos,face,vViewPos,vFlags.y,fogMasks,shade);
    // Open sky fills the shaded side in one flat step, so its beds and hatching stay readable.
    float unlit = 1.0 - smoothstep(0.08, 0.14, dot(vWorldNormal, uSunDir) * shade);
    lit += rock * uSkyAmbient * (0.42 * unlit * (1.0 - 0.6 * uWeatherNight) * mix(0.48, 1.0, fogMasks.y));
    // Low, warm bounce from the scree under a shadowed overhang.
    lit += rock * (0.15 * (1.0 - smoothstep(0.12,0.69,vWorldNormal.y))
              * (1.0 - 0.74*uWeatherNight) * mix(0.48,1.0,fogMasks.y));
    vec3 cloud = vec3(0.0);
    if(fogMasks.x < 0.999) {
      vec3 fog = sampleFogCloud(vWorldPos,cloud);
      lit = mix(fog,lit,fogMasks.x);
    }
    outColor = vec4(clamp(lit,0.0,1.0),1.0);
    // Lean the stored normal toward the sky, so the outline pass draws ledges and silhouettes while the
    // painted strokes above describe the smaller facets.
    vec3 skyN = (uView * vec4(0.0, 1.0, 0.0, 0.0)).xyz;
    vec3 ledgeN = foliage ? viewN : safeNormalize(mix(viewN, skyN, vWorldNormal.y > 0.62 ? 0.62 : 0.24));
    outNormalDepthId = fogMaskedNormalDepth(ledgeN, linDepth, vWorldPos, 0.0, fogMasks.x);
    outEmissive = vec4(cloud*(1.0-fogMasks.x),0.0);
    return;
  }

  vec4 noiseA = texture(uNoiseTex, vWorldPos.xz * 0.042);
  vec4 noiseB = texture(uNoiseTex, vWorldPos.xz * 0.145);
  // Two region maps in one lookup, turned against the grid and nudged so the tiling never lines up.
  vec2 regionUv = (mat2(0.92, 0.39, -0.39, 0.92) * vWorldPos.xz) / REGION_SPAN + (noiseA.rg - 0.5) * 0.010;
  vec4 region = texture(uTerrainDetail, vec3(regionUv, INK_REGIONS));
  float hollow = (region.r - 0.5) * REGION_REACH;
  float deposit = (region.g - 0.5) * REGION_REACH;
  vec4 rootSample = texture(uRootTex, mapUv);
  vec4 infSample = texture(uInfluenceTex, mapUv);

  // Domain-warped organic splat lookup for natural water/marsh shorelines
  vec2 organicWarp = (vec2(noiseA.r, noiseA.g) - 0.5) * 0.022 + (vec2(noiseB.r, noiseB.g) - 0.5) * 0.009;
  vec4 splatOrg = texture(uBiomeTex, clamp(mapUv + organicWarp, 0.002, 0.998));
  vec4 splatSoft = texture(uBiomeTex, clamp(mapUv + organicWarp * 0.45, 0.002, 0.998));

  float acidSurge = clamp(uAcidLevelOffset, 0.0, 2.0);
  float floodElev = -0.35 + acidSurge * 0.68;
  float elevFloodMask = acidSurge > 0.001
    ? (1.0 - smoothstep(floodElev - 0.16, floodElev + 0.14, vWorldPos.y + (noiseA.r - 0.5) * 0.14))
      * smoothstep(0.02, 0.28, splatOrg.r + splatOrg.g * 0.6 + acidSurge * 0.25)
    : 0.0;
  float seepMask = mix(splatSoft.r, splatOrg.r, 0.33);
  float waterMask = max(smoothstep(0.43, 0.55, seepMask), elevFloodMask);
  float shoreWetMask = smoothstep(0.14, 0.46, max(seepMask, elevFloodMask * 0.75));
  float marshMask = smoothstep(0.18, 0.72, splatOrg.g + (noiseA.b - 0.5) * 0.24);


  // Crisp pre-baked world-space road SDF & corridor mask (1 world unit per texel, zero diagonal smearing)
  vec4 roadS = texture(uRoadTex, mapUv);
  float roadSdf = (roadS.r - 0.5) * 12.0;
  float roadPixel = max(inkPixel * 0.6, 0.03);
  float asphaltMask = smoothstep(-roadPixel, roadPixel, roadSdf) * (1.0 - waterMask);
  float curbLip = smoothstep(-roadPixel, roadPixel, roadSdf + 0.36)
    * (1.0 - smoothstep(-roadPixel, roadPixel, roadSdf - 0.05)) * (1.0 - waterMask);
  // Pen lines on both sides of the curb stone. The outer one swells where the ground is worn.
  float curbInk = max(1.0 - smoothstep(0.03, 0.03 + roadPixel * 1.6, abs(roadSdf - 0.08)),
    0.8 * (1.0 - smoothstep(0.05 * region.a, 0.05 * region.a + roadPixel * 1.6, abs(roadSdf + 0.39)))) * (1.0 - waterMask);

  // Detect urban pavement & real-time crater depth directly from crater/influence map + vertex data
  // Craters come one value per tile. Blur the grid out of them, chew splashes into the border, and
  // settle the depth on three flat steps with an ink line around each.
  vec2 tileHalf = vec2(1.0, -1.0) / max(uMapWorldSize, 1.0);
  float burn = 0.25 * (textureLod(uInfluenceTex, mapUv + tileHalf.xx, 0.0).g + textureLod(uInfluenceTex, mapUv + tileHalf.xy, 0.0).g
    + textureLod(uInfluenceTex, mapUv + tileHalf.yx, 0.0).g + textureLod(uInfluenceTex, mapUv + tileHalf.yy, 0.0).g);
  burn += ((noiseB.r - 0.5) * 0.34 + (noiseA.g - 0.5) * 0.24 + (noiseB.g - 0.5) * 0.16) * smoothstep(0.0, 0.16, burn);
  float burnPixel = inkPixel * 0.16 + 0.008;
  vec3 burnStep = smoothstep(vec3(0.09, 0.27, 0.52) - burnPixel, vec3(0.09, 0.27, 0.52) + burnPixel, vec3(burn));
  float cDepth = dot(burnStep, vec3(0.13, 0.25, 0.44));
  vec3 burnRim = 1.0 - smoothstep(vec3(0.010, 0.016, 0.022) * (0.4 + region.a), vec3(0.010, 0.016, 0.022) * (0.4 + region.a) + burnPixel * 1.5,
    abs(burn - vec3(0.09, 0.27, 0.52)));
  float burnInk = max(burnRim.x * 0.45, max(burnRim.y, burnRim.z)) * step(0.02, burn);
  float cHeat = infSample.b;
  float vLum = dot(vColor, vec3(0.2126, 0.7152, 0.0722));
  // Fire also darkens the mesh colours, in a soft halo that the flat steps replace.
  float craterDarken = min(mix(clamp(vLum / 0.24, 0.34, 1.0), 1.0, step(0.004, vFlags.z)), 1.0 - smoothstep(0.08, 0.72, cDepth) * 0.72);
  // Broken borders: a chewed line with long bites, never a soft gradient.
  float edgeErosion = (noiseB.r - 0.5) * 0.15 + (region.a - 0.5) * 0.05;
  // A slab beside a road runs right up to its curb, with no strip of soil between them.
  float padEdge = splatSoft.b + edgeErosion - 0.46 + 0.34 * smoothstep(-2.6, -0.5, roadSdf) * step(0.10, splatSoft.b);
  float padPixel = inkPixel * 0.16 + 0.012;
  float concreteMask = smoothstep(-padPixel, padPixel, padEdge);
  float urbanSurfaceMask = max(asphaltMask, concreteMask);
  float isNatural = 1.0 - urbanSurfaceMask * 0.85;

  float brushNoise = noiseA.r * 0.65 + noiseB.r * 0.35;
  float brushHigh = smoothstep(0.50, 0.70, brushNoise);

  bool isSolarpunk = uSolarpunkMode > 0.5;
  float sol = float(isSolarpunk);
  vec3 marshCol = isSolarpunk ? vec3(0.275, 0.447, 0.333) : vec3(0.225, 0.385, 0.290);
  vec3 mossTint = isSolarpunk ? vec3(0.369, 0.541, 0.361) : vec3(0.345, 0.530, 0.255);
  float scorch = mix(0.42, 1.0, craterDarken);
  vec3 concreteCol = (isSolarpunk ? vec3(0.680, 0.565, 0.470) : vec3(0.382, 0.406, 0.446)) * scorch;
  vec3 asphaltCol = (isSolarpunk ? vec3(0.615, 0.565, 0.450) : vec3(0.178, 0.191, 0.220)) * scorch;

  vec3 landAlbedo = gradeGround(vColor, sol);
  landAlbedo = mix(landAlbedo, marshCol * mix(0.45, 1.0, craterDarken), marshMask * 0.78);
  landAlbedo = mix(landAlbedo, mossTint * mix(0.45, 1.0, craterDarken), marshMask * brushHigh * 0.34);

  // Regular ground encodes 3 + cover in UV.x and toxicity in flags.x.
  // Unplanned meshes keep their original 0..1 UV and their native palette.
  bool planned = vUv.x > 1.5;
  float cover = planned ? vUv.x - 3.0 : -1.0;
  float decay = planned ? max(vFlags.x, smoothstep(0.01, 0.44, seepMask)) : 0.0;
  float growth = cover + max(deposit, 0.0) * 0.16 - max(hollow, 0.0) * 0.05 + (region.a - 0.5) * 0.30
               + (noiseB.r - 0.5) * 0.42 + marshMask * 0.55 + (uGroundCover.w < 1.5 || uGroundCover.w == 5.0 ? -0.22 : 0.34);
  float growthPixel = inkPixel * 0.10 + 0.015;
  float turf = smoothstep(-growthPixel, growthPixel, growth) * smoothstep(0.80, 0.90, vWorldNormal.y);

  // One close-up plate per pixel. The layer changes only where a hard border hides the seam.
  bool paved = urbanSurfaceMask > 0.5;
  bool grown = !paved && turf > 0.5;
  float artLayer = paved ? INK_PAVEMENT : grown ? INK_TURF : INK_SOIL;
  float artSpan = paved ? PAVEMENT_SPAN : grown ? TURF_SPAN : SOIL_SPAN;
  vec4 art = textureGrad(uTerrainDetail, vec3(vWorldPos.xz / artSpan, artLayer), worldDx / artSpan, worldDy / artSpan);
  float strokeAa = max(0.02, inkPixel * STROKE_SLOPE / artSpan * 0.55);
  // The same drawing, carved: cracks sink, stones and tufts stand up.
  vec4 cut = textureGrad(uTerrainDetail, vec3(vWorldPos.xz / artSpan, paved ? RELIEF_STONE : RELIEF_GROUND), worldDx / artSpan, worldDy / artSpan) * 2.0 - 1.0;
  vec2 slope = grown ? cut.ba : cut.rg;

  vec3 natural;
  if (grown) {
    natural = inkTurf(landAlbedo, region, art, hollow, deposit, smoothstep(0.16, 0.72, cover), decay, inkPixel, strokeAa);
  } else {
    natural = inkSoil(landAlbedo, region, art, hollow, deposit, inkPixel, strokeAa, max(marshMask, rootSample.b));
  }
  // The turf ends in a drawn fringe.
  float fringe = 1.0 - smoothstep(growthPixel * 0.6, growthPixel * 1.2 + 0.045 * region.a, abs(growth));
  natural = mix(natural, natural * 0.45, fringe * 0.55 * float(planned));
  landAlbedo = mix(landAlbedo, natural, craterDarken * (paved ? 0.0 : 1.0));

  // Positive alpha holds the littoral shelf, negative holds worn switchbacks.
  // Both fade across the road edge so neither can cut into an asphalt lane.
  float shelf = splatSoft.a * 2.0 - 1.0;
  float shoreLine = shelf + edgeErosion - 0.30;
  float shore = smoothstep(-0.03, 0.03, shoreLine);
  vec3 sand = mix(vec3(0.62, 0.545, 0.405), vec3(0.75, 0.66, 0.47), sol);
  vec3 bank = sand * (1.0 + (art.a - 0.5) * 0.8);
  bank = mix(bank, bank * 0.72, smoothstep(0.0, 0.03, shoreLine - 0.22));
  bank = paintRelief(bank, art.b, bank * 1.3);
  bank = mix(bank, bank * 0.42, 1.0 - smoothstep(0.012, 0.040, abs(shoreLine)));
  landAlbedo = mix(landAlbedo, bank, shore * craterDarken);
  float pass = smoothstep(0.30, 0.36, -shelf + edgeErosion);
  vec3 worn = mix(landAlbedo, uGroundCover.rgb, 0.41) * vec3(1.20, 1.14, 1.04);
  float grooves = fract(vWorldPos.y * 5.2 + 0.4 * region.a);
  float rut = (1.0 - smoothstep(0.03, 0.24, grooves)) * smoothstep(0.016, 0.1, 1.0 - vWorldNormal.y);
  landAlbedo = mix(landAlbedo, worn * (1.0 - 0.34 * rut), pass * craterDarken);

  // Fault scarps use the same tilted block field that lifts the mesh.
  // A broken inked lip, a mineral vein and coarse beds on the low side.
  float rise = smoothstep(0.058, 0.202, length(vWorldNormal.xz));
  float faultDistance = vUv.y + (region.a - 0.5) * 0.9 + (noiseB.r - 0.5) * 1.1;
  float exposed = smoothstep(0.35, 0.55, (1.0 - smoothstep(1.45, 3.35, abs(faultDistance))) * rise)
     * (1.0 - max(urbanSurfaceMask, max(shore, pass))) * craterDarken;
  if (exposed > 0.005) {
    float layer = fract(vWorldPos.y * 1.9 + faultDistance * 0.32 + region.a * 0.5);
    float split = 1.0 - smoothstep(0.05, 0.05 + inkPixel + 0.10 * region.a, abs(faultDistance));
    float edge = smoothstep(0.12, 0.16, faultDistance) * (1.0 - smoothstep(0.34, 0.40, faultDistance));
    vec3 rock = mix(landAlbedo, vec3(0.42, 0.375, 0.36), 0.42) * (0.90 + 0.18 * step(0.55, layer));
    rock = mix(rock, rock * 0.42, 1.0 - smoothstep(0.05, 0.09 + inkPixel, layer));
    rock = mix(rock, uInkColor * 1.23, split * 0.82);
    rock += mix(vec3(0.242, 0.176, 0.091), vec3(0.66, 0.185, 0.042), float(uGroundCover.w == 1.0)) * edge;
    landAlbedo = mix(landAlbedo, rock, exposed);
  }

  // Subtle cliff strata on steeper rocky faces
  if (vWorldNormal.y < 0.84) {
    float ledgeMask = smoothstep(0.62, 0.84, vWorldNormal.y);
    vec3 sandstone = (isSolarpunk ? vec3(0.769, 0.678, 0.529) : vec3(0.75, 0.56, 0.40)) * mix(0.45, 1.0, craterDarken);
    landAlbedo = mix(landAlbedo, sandstone, ledgeMask * 0.42);
    float cliffWeight = smoothstep(0.84, 0.62, vWorldNormal.y);
    float contourFrac = fract(vWorldPos.y * 1.25 + region.a * 0.45);
    float contourLine = 1.0 - smoothstep(0.04, 0.12, min(contourFrac, 1.0 - contourFrac));
    landAlbedo = mix(landAlbedo, uInkColor * 1.32, contourLine * cliffWeight * 0.54);
  }

  if (concreteMask > 0.001) {
    vec3 pad = inkPavement(concreteCol, region, art, 1.0, strokeAa, sol);
    // Broad worn hollows in a second flat tone, with a soft pen line where they start.
    pad *= mix(vec3(1.0), vec3(0.90, 0.915, 0.95), smoothstep(-inkPixel, inkPixel, hollow) * (1.0 - sol * 0.6));
    landAlbedo = mix(landAlbedo, pad, concreteMask);
  }
  // The slab stands proud of the soil: ink where they meet, then a bright broken arris.
  float padInk = 1.0 - smoothstep(padPixel * 0.6, padPixel * 1.4 + 0.022 * region.a, abs(padEdge + 0.008));
  float padLip = smoothstep(0.035, 0.05, padEdge) * (1.0 - smoothstep(0.085, 0.10, padEdge));
  landAlbedo *= 1.0 + (padLip * 0.14 - padInk * 0.62) * craterDarken * (1.0 - asphaltMask) * (1.0 - curbLip);

  // Clean architectural asphalt avenues with to-scale markings driven by exact SDF & single-axis corridors
  float gutterMask = 0.0;
  vec3 roadGlow = vec3(0.0);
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
      // Limestone promenade with light stone inlay
      float curbJoint = 1.0 - smoothstep(0.02, 0.06, abs(fract(roadLong * 0.5) - 0.5));
      float curbCrown = smoothstep(-0.22, -0.08, roadSdf) * (1.0 - smoothstep(0.00, 0.07, roadSdf));
      vec3 curbStone = mix(vec3(0.66, 0.62, 0.52), vec3(0.80, 0.76, 0.66), curbCrown * 0.72)
        * (1.0 - curbJoint * 0.14)
        * scorch;

      vec3 centerInlay = vec3(0.86, 0.82, 0.72) * mix(0.45, 1.0, craterDarken);
      float centerStrip = smoothstep(0.14, 0.04, centerDist) * corridorMask * 0.42;
      float shoulderTrim = smoothstep(0.09, 0.02, abs(roadSdf - 0.28)) * asphaltMask * 0.38;

      vec3 promenadeCol = inkPavement(asphaltCol, region, art, 1.0, strokeAa, 1.0);
      promenadeCol = mix(promenadeCol, centerInlay, clamp(centerStrip + shoulderTrim, 0.0, 0.55) * craterDarken);


      landAlbedo = mix(landAlbedo, promenadeCol, asphaltMask * 0.96);
      landAlbedo = mix(landAlbedo, curbStone, curbLip);
      landAlbedo = mix(landAlbedo, landAlbedo * 0.62, curbInk * 0.7);
      gutterMask = 0.0;
      roadGlow = vec3(0.0);
    } else {
      // Subtle darker tire-wear tracks centered in each lane (~0.95u from centerline)
      float tireTrack = (1.0 - smoothstep(0.10, 0.34, abs(centerDist - 0.95))) * corridorMask;
      // Wet-gutter channel along inner curb edge (~0.0..0.48u inside asphalt boundary)
      gutterMask = (1.0 - smoothstep(-roadPixel, roadPixel, roadSdf - 0.40 - 0.10 * region.a)) * asphaltMask;

      // Crisp, to-scale lane markings proportioned to street vehicles (~0.6u-0.75u car width)
      float dashPhase = fract(roadLong * 0.42);
      float centerDash = smoothstep(0.068, 0.020, centerDist)
        * smoothstep(0.18, 0.24, dashPhase)
        * (1.0 - smoothstep(0.62, 0.68, dashPhase))
        * corridorMask;

      // Constant-width outer shoulder edge line inset cleanly inside curb (works around turns & intersections)
      float shoulderLine = (1.0 - smoothstep(0.035, 0.035 + roadPixel * 1.4, abs(roadSdf - 0.62))) * asphaltMask;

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
      vec3 curbConcrete = mix(vec3(0.34, 0.36, 0.39), vec3(0.50, 0.52, 0.55), curbCrown)
        * (1.0 - curbJoint * 0.40)
        * scorch;

      // Tar runs along the long contour strokes. Paint is chipped by the same cracks as the road.
      float tar = penLine(region.b, 0.02, max(0.02, inkPixel * 0.21)) * craterDarken;
      vec3 roadPainted = inkPavement(asphaltCol, region, art, 0.0, strokeAa, 0.0);
      roadPainted *= 1.0 - tireTrack * 0.15 - gutterMask * 0.18;
      roadPainted *= mix(1.0, 1.13, smoothstep(-inkPixel, inkPixel, deposit));
      roadPainted = mix(roadPainted, asphaltCol * 0.52, tar * 0.85);
      float paintWear = (0.74 + 0.26 * smoothstep(0.42, 0.50, noiseB.a * 0.6 + region.a * 0.4))
        * (1.0 - 0.8 * penLine(art.r, 0.0, strokeAa));
      roadPainted = mix(roadPainted, roadAmber, centerDash * 0.76 * paintWear * craterDarken);
      roadPainted = mix(
        roadPainted,
        roadWhite,
        clamp(shoulderLine * 0.42 + stopBar * 0.54 + crosswalk * 0.68, 0.0, 0.72) * paintWear * craterDarken
      );

      landAlbedo = mix(landAlbedo, roadPainted, asphaltMask * 0.97);
      landAlbedo = mix(landAlbedo, curbConcrete, curbLip);
      landAlbedo = mix(landAlbedo, uInkColor * 1.1, curbInk * 0.78);

      // Subtle recessed avenue cat's-eye & sidewalk vent glow (zero intersection contour blobs)
      vec3 studGlowCol = mix(vec3(0.22, 0.86, 1.0), vec3(1.0, 0.68, 0.22), step(0.5, fract(roadLong * 0.05)));
      roadGlow = studGlowCol * (catEye * (0.14 + uWeatherNight * 0.42));
    }
  }

  // Damp muddy-moss bank collar before river water (warm limestone pebble shore on Solarpunk maps)
  vec3 shoreCol = isSolarpunk ? vec3(0.58, 0.59, 0.49) : vec3(0.18, 0.27, 0.20);
  landAlbedo = mix(landAlbedo, shoreCol, shoreWetMask * (isSolarpunk ? 0.38 : 0.52));
  landAlbedo = calmGround(clamp(landAlbedo, 0.0, 1.0), isSolarpunk ? 0.52 : 0.46);

  // Map-space baked ground decals: parking bays, helipad H, hazard traces, stains, track ballast & wet apron hooks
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
      bool stencil = decalId == 10 && decalHueId > 0 && decalHueId < 7;
      int tile = stencil ? 9 + decalHueId : decalId;
      if (decalId >= 10) {
        float scale = decalId >= 12 ? 1.52 : 1.89;
        vec2 stretch = vec2(scale);
        if (decalId == 10 && decalHueId == 7) {
          stretch.x *= -1.0;
          tile = 11;
        }
        sampleLocal = (sampleLocal - 0.5) * stretch + 0.5;
        sampleDx *= stretch;
        sampleDy *= stretch;
      }
      vec2 tileOrigin = vec2(mod(float(tile), 4.0), floor(float(tile) / 4.0)) * 0.25;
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

      if (decalId >= 10) {
        vec2 edge = abs(sampleLocal - 0.5);
        float wear = smoothstep(0.36, 0.50, noiseB.a * 0.55 + region.a * 0.45);
        float coat = dryMask * smoothstep(0.34,0.75,roadSdf) * (0.32+0.43*wear)
                   * (1.0-smoothstep(0.445,0.475,max(edge.x,edge.y)));
        vec3 chalk = isSolarpunk ? vec3(0.38,0.40,0.34) : vec3(0.82,0.80,0.69);
        vec3 ochre = isSolarpunk ? vec3(0.125,0.48,0.42) : vec3(0.89,0.63,0.24);
        vec2 paint = stencil ? atlasSample.bg : vec2(atlasSample.r,0.0);
        if (!stencil && decalHueId == 5) paint = paint.yx;
        landAlbedo = mix(landAlbedo, chalk, paint.x*coat);
        landAlbedo = mix(landAlbedo, ochre, paint.y*coat);
      } else if (hasCoverOutline) {
        // Broken metal ribs at a cover site catch a little sky light.
        float coverInkW = atlasSample.g * dryMask * 0.48;
        float coverPaintW = atlasSample.r * dryMask * 0.39;
        landAlbedo = mix(landAlbedo, uInkColor * 0.62, coverInkW);
        landAlbedo = mix(landAlbedo, vec3(0.42,0.53,0.54), coverPaintW);
        decalGlow += decalTint * coverPaintW * (0.03 + uWeatherNight * 0.16);
      } else if (decalId == 3) {
        // The materials are packed together but a site uses just one.
        bool freeze = decalHueId == 2;
        bool hot = decalHueId == 3 || decalHueId == 1;
        float trace = (hot ? atlasSample.r : freeze ? atlasSample.b : atlasSample.g) * dryMask;
        vec3 substrate = freeze ? vec3(0.085,0.18,0.23) : hot ? vec3(0.15,0.105,0.09) : vec3(0.085,0.096,0.126);
        landAlbedo = mix(landAlbedo,substrate,dryMask * atlasSample.a * 0.59);
        vec3 patina = mix(vec3(0.48,0.50,0.51),decalTint,hot?0.65:0.24);
        landAlbedo = mix(landAlbedo,patina,trace * 0.59);
        decalGlow += decalTint * decalGlowWeight(decalId,trace * (hot?0.67:0.22),uWeatherNight);
      } else {
        float paintW = atlasSample.r * dryMask * 0.86;
        float inkW = atlasSample.g * dryMask * 0.52;
        landAlbedo = mix(landAlbedo, decalTint, paintW);
        landAlbedo = mix(landAlbedo, uInkColor * 1.25, inkW);
      }
    }
  }

  // Snow lies in drifts with a torn, inked edge. It fills the hollows first and stays thin on traffic lanes
  // and hot ground. `drift` is about the distance in from the edge, in world units.
  float snowFinal = 0.0;
  if (uWeatherSnow > 0.005) {
    float snowTrack = texture(uSnowTrackTex, mapUv).r;
    float lanes = asphaltMask * smoothstep(0.25, 1.3, roadSdf);
    float drift = mix(-5.5, 2.9, sqrt(clamp(uWeatherSnow, 0.0, 1.0))) + (noiseA.r - 0.5) * 9.0
      + 0.8 * clamp(hollow, -1.5, 1.5) + (noiseB.r - 0.5) * 1.6 - 2.4 * lanes - 5.0 * cHeat;
    float snowPixel = max(inkPixel * 0.7, 0.03);
    float level = smoothstep(0.45, 0.70, vWorldNormal.y) * (1.0 - waterMask);
    float snowCover = smoothstep(-snowPixel, snowPixel, drift) * level;
    snowFinal = snowCover * (1.0 - snowTrack * 0.78);
    // Three flat tones: the thin edge, open snow, and the blue shade in the drawn hollows.
    vec3 snowCol = mix(vec3(0.61, 0.70, 0.84), vec3(0.47, 0.59, 0.81), smoothstep(-inkPixel, inkPixel, hollow));
    snowCol = mix(vec3(0.42, 0.54, 0.76), snowCol, smoothstep(-snowPixel, snowPixel, drift - 0.16 - 0.22 * region.a));
    landAlbedo = mix(landAlbedo, vec3(0.34, 0.42, 0.56), snowCover * snowTrack * 0.72);
    landAlbedo = mix(landAlbedo, snowCol, snowFinal);
    float nib = 0.03 + 0.06 * region.a;
    float driftInk = 1.0 - smoothstep(nib, nib + snowPixel * 1.4, abs(drift + nib));
    landAlbedo = mix(landAlbedo, uInkColor, driftInk * level * (1.0 - snowTrack) * 0.5);
  }

  // Standing water on pavement: separate flat pools with an inked bank. They form where the broad noise
  // peaks, a little sooner in the drawn hollows and along a curb. `pool` is about a distance in world units.
  float curbSide = (1.0 - smoothstep(0.15, 1.7, roadSdf)) * asphaltMask;
  float pool = (noiseA.r - 0.74) * 11.0 + 0.55 * smoothstep(-0.5, 1.5, hollow) + 1.05 * curbSide;
  float flatUrban = max(urbanSurfaceMask, decalWetPad)
    * smoothstep(0.92, 0.98, vWorldNormal.y)
    * (1.0 - snowFinal) * (1.0 - waterMask) * (1.0 - smoothstep(0.18, 0.85, cDepth));
  // Rain raises every pool. A dry night leaves only a few beside the curbs, and a dry day leaves none.
  float nightPools = isSolarpunk ? 0.0 : smoothstep(0.35, 0.9, uWeatherNight) * step(0.05, curbSide);
  float poolLevel = max(mix(-6.0, 0.30, smoothstep(0.0, 0.6, uWeatherWetness)), mix(-6.0, 0.0, nightPools));
  float bankDistance = pool + poolLevel;
  float poolPixel = max(inkPixel * 0.7, 0.03);
  float puddleMask = smoothstep(-poolPixel, poolPixel, bankDistance) * flatUrban;
  if (uWeatherWetness > 0.005) {
    float wetFactor = uWeatherWetness * (1.0 - snowFinal) * (1.0 - waterMask);
    landAlbedo *= mix(1.0, 0.87, wetFactor);
  }
  float poolGlint = 0.0;
  if (bankDistance > -0.4 && flatUrban > 0.01) {
    // Under the water the paving is dark and a little blue. The sky on top of it is added with the light.
    landAlbedo = mix(landAlbedo, landAlbedo * vec3(0.34, 0.42, 0.50) + vec3(0.010, 0.022, 0.032), puddleMask);
    float bankInk = 1.0 - smoothstep(0.05 + 0.07 * region.a, 0.05 + 0.07 * region.a + poolPixel * 1.5, abs(bankDistance));
    landAlbedo = mix(landAlbedo, uInkColor * 0.8, bankInk * flatUrban * 0.85);
    // The sky shows as a broken inner lip and as two or three slanted bars, all in one flat tone.
    float lip = smoothstep(0.17, 0.17 + poolPixel, bankDistance)
      * (1.0 - smoothstep(0.17 + 0.20 * region.a, 0.17 + 0.20 * region.a + poolPixel, bankDistance));
    float bar = abs(fract((vWorldPos.x - vWorldPos.z) * 0.135 + noiseB.r * 0.10) - 0.5) * 7.4;
    float width = 0.42 * region.a + 0.10;
    bar = (1.0 - smoothstep(width, width + poolPixel, bar)) * smoothstep(0.42, 0.42 + poolPixel, bankDistance);
    poolGlint = max(lip * 0.55, bar * 0.70) * mix(1.0, 0.45, uWeatherNight) * puddleMask;
  }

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
    float fracture = max(radialCrack, burnInk);

    vec3 scorchedRim = mix(vec3(0.24, 0.17, 0.14), vec3(0.17, 0.16, 0.18), urbanSurfaceMask);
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

  // Water, snow and soot fill the relief in. Worn paving is smoother than earth, and rain polishes both.
  float bare = 1.0 - max(puddleMask, max(waterMask, 0.72 * snowFinal));
  gRelief = vec3(slope.x, 0.0, slope.y) * (bare * mix(0.80, 0.55, asphaltMask));
  float wetSkin = uWeatherWetness * (1.0 - snowFinal);
  gRough = mix(mix(0.96, 0.74 - 0.5 * (art.a - 0.5), urbanSurfaceMask), 0.34, wetSkin * mix(0.55, 1.0, urbanSurfaceMask));
  gRough = mix(gRough, 0.96, puddleMask); // the pool gets its own mirror below
  gThin = max(0.30 * snowFinal, grown ? 0.16 : 0.0);

  float landShadow;
  vec3 litLand = computeComicLighting(landAlbedo, vWorldPos, vWorldNormal, vViewPos, vFlags.y, fogMasks, landShadow);

  vec2 poolLean = vec2(0.0);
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
        poolLean = rpFrac * (rippleHighlight * sin((length(rpFrac) - rpT * 0.44) * 70.0) * 1.1);
      }
      // A breath of wind keeps the mirror from standing still.
      poolLean += vec2(sin(vWorldPos.z * 3.1 + uTime * 1.3), sin(vWorldPos.x * 2.7 - uTime * 1.1)) * 0.012;
      vec3 poolN = safeNormalize(vec3(poolLean.x, 1.0, poolLean.y));
      float poolFresnel = mix(0.20, 0.92, pow(1.0 - clamp(dot(poolN, wv), 0.0, 1.0), 1.6));
      vec3 poolSky = skyMirror(reflect(-wv, poolN), 0.06) * mix(1.06, 0.42, uWeatherNight);
      litLand = mix(litLand, poolSky, poolFresnel * puddleMask * fogMasks.x * mix(0.55, 1.0, fogMasks.y));
      // One flat sky tone in the glints, plus the colour of the nearest signs after dark.
      vec3 neon = textureLod(uCityGlowTex, mapUv, 0.0).rgb;
      neon = neon / (vec3(1.0) + neon * 0.65);
      float seen = fogMasks.x * mix(0.48, 1.0, fogMasks.y);
      litLand += (uSkyAmbient * mix(0.30, 0.16, uWeatherNight) + neon * mix(0.10, 0.70, uWeatherNight)) * (poolGlint * seen);
      litLand += neon * (0.20 * uWeatherNight * puddleMask * seen);
      litLand += (uSunColor * 0.55 + vec3(0.32, 0.42, 0.54)) * (rippleHighlight * 0.13);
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

  float glowFade = fogMasks.x * mix(0.48, 1.0, fogMasks.y);
  vec3 bakedPool = bakedLight * bakedNight * (1.0 - waterMask * 0.65) * introWave;
  vec3 bakedGlow = bakedPool * 0.07 * glowFade;
  vec3 landGlow = (rootGlow * introWave + slagGlow + decalGlow * introWave) * glowFade;
  float veinBlend = clamp(max(max(virMask, volMask), starMask) * 0.48, 0.0, 0.58) * fogMasks.x;
  litLand = mix(litLand, landGlow * 1.1, veinBlend);
  litLand += landGlow * 0.42 + bakedPool * (landAlbedo * 0.6 + 0.02) * mix(0.50, 1.0, fogMasks.y);
  litLand = mix(fogCloudCol, litLand, fogMasks.x);

  // Animated organic luminous acid-green river water seamlessly blended along curved shorelines
  vec3 finalTerrain = litLand;
  vec3 finalEmissive = landGlow + bakedGlow + cloudEmissive * (1.0 - fogMasks.x);
  if (waterMask > 0.001) {
    float bankFoam = 1.0 - smoothstep(0.49, 0.76, max(seepMask, elevFloodMask));
    vec3 riverGlow;
    vec3 waterCol = seepSurface(vWorldPos.xz, worldDx, worldDy, bankFoam, acidSurge, isSolarpunk, riverGlow);
    waterCol *= mix(0.80, 1.03, landShadow);
    waterCol = applyExploredTwilight(waterCol, fogMasks.y);
    waterCol = applyAtmosphericHaze(waterCol, vViewPos, vWorldPos.y);
    waterCol = mix(fogCloudCol, waterCol, fogMasks.x);
    riverGlow *= glowFade;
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

    finalTerrain = mix(finalTerrain, frontierCol, insideMask * placeWeight * 0.06 * fogMasks.x);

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
    float gridFade = 1.0 - smoothstep(6.0, 13.0, distToPlace);
    vec2 uv = vWorldPos.xz * 0.5;
    vec2 d = abs(fract(uv - 0.5) - 0.5) / max((abs(worldDx) + abs(worldDy)) * 0.5, vec2(0.0001));
    float lines = 1.0-smoothstep(0.28,1.05,min(d.x,d.y));
    float nodes = 1.0-smoothstep(1.0,2.2,max(d.x,d.y));
    float hint = (lines*.46+nodes*.38)*gridFade*fogMasks.x;
    finalTerrain = mix(finalTerrain,vec3(0.39,0.93,1.0),hint);
  }

  float ssrEnabled = 1.0 - clamp(uDisableWetCurbSsr, 0.0, 1.0);
  // Rain leaves a film on all paving. Without rain only standing water mirrors, or a dry gutter would show
  // a sharp piece of a building and the street beside it nothing.
  float filmReflect = urbanSurfaceMask * smoothstep(0.25, 0.9, uWeatherWetness) * (0.20 + 0.20 * asphaltMask + 0.12 * uWeatherNight);
  float gutterReflect = max(filmReflect, gutterMask * uWeatherWetness * (0.40 + uWeatherNight * 0.22));
  float bankReflect = shoreWetMask * (1.0 - waterMask) * uWeatherWetness * (0.26 + uWeatherNight * 0.18);
  float puddleReflect = puddleMask * (0.62 + uWeatherNight * 0.22);
  float curbReflect = curbLip * uWeatherWetness * (0.22 + uWeatherNight * 0.14);
  float apronReflect = decalWetPad * uWeatherWetness * (0.42 + uWeatherNight * 0.20);
  float wetSurfaceReflect = max(max(puddleReflect, gutterReflect), max(max(bankReflect, curbReflect), apronReflect)) * (1.0 - snowFinal) * ssrEnabled;
  float terrainReflectMask = clamp(max(wetSurfaceReflect, waterMask * 0.32), 0.0, 0.90) * fogMasks.x;
  outColor = vec4(clamp(finalTerrain, 0.0, 1.0), 1.0);
  // objectId = 0.0 strictly for terrain so flat ground has zero Sobel zebra noise
  vec3 mirrorN = safeNormalize(viewN + mat3(uView) * vec3(poolLean.x, 0.0, poolLean.y) * puddleMask);
  outNormalDepthId = fogMaskedNormalDepth(mirrorN, linDepth, vWorldPos, 0.0, fogMasks.x);
  outEmissive = vec4(finalEmissive, terrainReflectMask);
}

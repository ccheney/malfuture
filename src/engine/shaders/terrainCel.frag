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
uniform vec3 uHomeworldStone;
uniform vec2 uPentadLift;

#define GROUND_RECEIVER
// @include ./commonLighting.glsl
// @include ./terrainMaterial.glsl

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

// @include ./worldRim.glsl

void main() {
  // Screen derivatives of the continuous world position, taken in uniform control flow. Decal atlas lookups
  // and flat homeworld facets build their gradients from these (avoiding undefined derivatives in divergent
  // branches, which also triggers a fatal AGXCompilerCore crash on Apple M5 / Metal 4).
  vec3 worldPosDx = dFdx(vWorldPos);
  vec3 worldPosDy = dFdy(vWorldPos);
  vec2 worldDx = worldPosDx.xz;
  vec2 worldDy = worldPosDy.xz;
  vec3 viewN = safeNormalize(vViewNormal);
  float linDepth = clamp(length(vViewPos) / 160.0, 0.0, 1.0);
  if(vFlags.x<=-7.0){
    shadeHomeworld(viewN, worldPosDx, worldPosDy);
    return;
  }
  if(vFlags.x == -5.0){
    // Fictional derelict districts tumble together around a common pivot.
    // No light or map samples from the match reach these detached islands.
    vec3 n=safeNormalize(vWorldNormal);
    float light=dot(n,vec3(-.31,.68,.62));
    float rim=1.0-abs(dot(viewN,safeNormalize(-vViewPos)));
    vec3 glow=vColor*vUv.x*(.83+.15*sin(uTime*1.31+vFlags.y));
    vec3 color=vColor*(.48+.24*step(-.11,light)+.35*step(.54,light))
              +vec3(.024,.055,.115)*(.56+1.43*rim)+glow*.74;
    outColor=vec4(clamp(color,0.,1.),1.);
    outNormalDepthId=vec4(viewN.xy*.5+.5,linDepth,.0);
    outEmissive=vec4(glow*.51,.0);
    return;
  }
  if (vFlags.x < -0.5) {
    shadeWorldRim(viewN, linDepth);
    return;
  }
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
    vec3 rock = vFlags.x > 2.5 ? mix(vColor, vec3(.76,.82,.83),uWeatherSnow*.77)
                        : rockSurface(vWorldPos,vWorldNormal,vColor);
    if (foliage) {
      float edge = smoothstep(0.60, 0.68, vUv.y);
      rock *= (0.82 + edge * 0.27) * (1.0 - 0.11 * uWeatherWetness);
    }
    float shade;
    vec3 lit = computeComicLighting(rock,vWorldPos,vWorldNormal,vViewPos,vFlags.y,fogMasks,shade);
    // Low, warm bounce from the scree under a shadowed overhang.
    lit += rock * (0.15 * (1.0 - smoothstep(0.12,0.69,vWorldNormal.y))
              * (1.0 - 0.74*uWeatherNight) * mix(0.48,1.0,fogMasks.y));
    vec3 cloud = vec3(0.0);
    if(fogMasks.x < 0.999) {
      vec3 fog = sampleFogCloud(vWorldPos,cloud);
      lit = mix(fog,lit,fogMasks.x);
    }
    outColor = vec4(clamp(lit,0.0,1.0),1.0);
    outNormalDepthId = fogMaskedNormalDepth(viewN, linDepth, vWorldPos, 0.0, fogMasks.x);
    outEmissive = vec4(cloud*(1.0-fogMasks.x),0.0);
    return;
  }

  vec4 noiseA = texture(uNoiseTex, vWorldPos.xz * 0.042);
  vec4 noiseB = texture(uNoiseTex, vWorldPos.xz * 0.145);
  vec4 noiseC = texture(uNoiseTex, vWorldPos.xz * 0.52);
  vec2 washUv = mat2(0.92,0.39,-0.39,0.92)*vWorldPos.xz;
  vec2 detailUv = mat2(0.79,-0.61,0.61,0.79)*vWorldPos.xz;
  vec4 wash = texture(uTerrainDetail, washUv*0.014 + (noiseA.rb-0.5)*0.016);
  vec4 scatter = texture(uTerrainDetail,detailUv*0.043);
  vec4 grit = texture(uTerrainDetail, washUv*0.119);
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
  float asphaltMask = smoothstep(-0.08, 0.08, roadSdf) * (1.0 - waterMask);
  float curbLip = smoothstep(-0.26, -0.04, roadSdf) * (1.0 - smoothstep(0.02, 0.14, roadSdf)) * (1.0 - waterMask);

  // Detect urban pavement & real-time crater depth directly from crater/influence map + vertex data
  float cDepth = clamp(max(infSample.g, vFlags.z), 0.0, 1.0);
  float cHeat = infSample.b;
  float vLum = dot(vColor, vec3(0.2126, 0.7152, 0.0722));
  float craterDarken = min(clamp(vLum / 0.24, 0.34, 1.0), 1.0 - smoothstep(0.08, 0.72, cDepth) * 0.72);
  float edgeErosion = (scatter.r-0.5)*0.18 + (scatter.b-0.5)*0.13;
  float concreteMask = smoothstep(0.16,0.79,splatSoft.b + edgeErosion);
  float urbanSurfaceMask = max(asphaltMask, concreteMask);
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

  landAlbedo = paintGround(landAlbedo,wash,scatter,grit,rootSample.b,marshMask,isNatural,craterDarken);
  // Regular ground encodes 3 + cover in UV.x and toxicity in flags.x.
  // Unplanned meshes keep their original 0..1 UV and their native palette.
  if (vUv.x > 1.5 && urbanSurfaceMask < 0.99) {
    float decay = max(vFlags.x, smoothstep(0.01, 0.44, seepMask));
    float soilMask = smoothstep(0.77, 0.95, vWorldNormal.y) * (1.0 - urbanSurfaceMask);
    vec3 growth = paintUnderstory(landAlbedo, wash, scatter, grit, vUv.x - 3.0, decay, marshMask);
    landAlbedo = mix(landAlbedo, growth, soilMask * craterDarken * (1.0 - waterMask));
  }

  // Positive alpha holds the littoral shelf, negative holds worn switchbacks.
  // Both fade across the road edge so neither can cut into an asphalt lane.
  float shelf = splatSoft.a * 2.0 - 1.0;
  float shore = smoothstep(0.05,0.53,shelf+edgeErosion);
  vec3 sand = mix(vec3(.48,.411,.303),vec3(.75,.66,.47),float(isSolarpunk));
  vec3 bank = mix(landAlbedo,sand,0.55+0.21*wash.r);
  bank *= (1.08+1.25*(scatter.b-.5)+0.75*(grit.b-.5))*(1.0-smoothstep(.29,.42,shelf+edgeErosion)*.46);
  landAlbedo = mix(landAlbedo,bank,shore*craterDarken);
  float pass = smoothstep(.10,.82,-shelf+edgeErosion);
  vec3 worn = mix(landAlbedo,uGroundCover.rgb,.41) * vec3(1.32,1.24,1.1);
  float grooves = fract(vWorldPos.y*5.2+0.4*wash.r);
  float rut = (1.0-smoothstep(.03,.24,grooves))*smoothstep(.016,.1,1.0-vWorldNormal.y);
  landAlbedo = mix(landAlbedo,worn*(1.0-.23*rut+.45*(grit.b-.5)),pass*craterDarken);

  // Fault scarps use the same tilted block field that lifts the mesh.
  // An uneven broken lip, a mineral vein and coarse scree on the low side.
  float rise = smoothstep(.058,.202,length(vWorldNormal.xz));
  float faultDistance = vUv.y + (wash.r-.5)*.89 + (scatter.r-.5)*.58 + (grit.b-.5)*.31;
  float exposed = (1.0 - smoothstep(1.45,3.35,abs(faultDistance))) * rise
     * (1.0 - max(urbanSurfaceMask, max(shore,pass))) * craterDarken;
  if(exposed>.005) {
    float layer = fract(vWorldPos.y*2.45+faultDistance*.32+wash.r*.41+grit.r*.21);
    float split = (1.0-smoothstep(.035,.16,abs(faultDistance)));
    float edge = smoothstep(.09,.15,faultDistance)*(1.0-smoothstep(.16,.39,faultDistance));
    vec3 rock = mix(landAlbedo,vec3(.31,.277,.276),.47);
    float fracture = 1.0 - smoothstep(.024,.153,layer);
    rock *= .89+.14*step(.55,layer)-.28*fracture+.67*(scatter.g-.5);
    rock *= 1.0 + (scatter.b-.5)*1.29*(1.0-smoothstep(-1.42,.13,faultDistance));
    rock = mix(rock,uInkColor*1.23,split*.76);
    rock += mix(vec3(.242,.176,.091),vec3(.66,.185,.042),float(uGroundCover.w==1.0)) * edge;
    landAlbedo = mix(landAlbedo,rock,exposed);
  }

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

  if (concreteMask > 0.001) {
    vec3 pad = weatherPavement(concreteCol,wash,scatter,grit,float(isSolarpunk));
    float seam = smoothstep(0.31,0.45,concreteMask)*(1.0-smoothstep(0.48,0.59,concreteMask));
    float lip = smoothstep(0.47,0.61,concreteMask)*(1.0-smoothstep(0.63,0.72,concreteMask));
    landAlbedo = mix(landAlbedo,pad,concreteMask*0.94);
    landAlbedo *= 1.0+(lip*0.15-seam*0.25)*craterDarken;
  }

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
      vec3 curbStone = mix(vec3(0.76, 0.72, 0.62), vec3(0.89, 0.86, 0.77), curbCrown * 0.72)
        * (1.0 - curbJoint * 0.14)
        * mix(0.45, 1.0, craterDarken);

      vec3 centerInlay = vec3(0.86, 0.82, 0.72) * mix(0.45, 1.0, craterDarken);
      float centerStrip = smoothstep(0.14, 0.04, centerDist) * corridorMask * 0.42;
      float shoulderTrim = smoothstep(0.09, 0.02, abs(roadSdf - 0.28)) * asphaltMask * 0.38;

      vec3 promenadeCol = weatherPavement(asphaltCol,scatter,wash,grit,1.0);
      promenadeCol = mix(promenadeCol, centerInlay, clamp(centerStrip + shoulderTrim, 0.0, 0.55) * craterDarken);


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

      float tarSeam = smoothstep(.07,.35,.5-wash.g)*asphaltMask*craterDarken;
      float paintWear = (.58+scatter.r*.41) * (0.7+grit.b*.48);
      vec3 roadPainted = asphaltCol * (0.93 + (wash.r-.5)*.20 + (grit.b-.5)*.32 + (scatter.b-.5)*.31
        - tireTrack * 0.17 - tarSeam * 0.41 - gutterMask * 0.18);
      roadPainted += vec3(.025,.021,.018)*smoothstep(.56,.61,scatter.r);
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
      roadGlow = studGlowCol * (catEye * (0.14 + uWeatherNight * 0.42));
    }
  }

  // Damp muddy-moss bank collar before river water (warm limestone pebble shore on Solarpunk maps)
  vec3 shoreCol = isSolarpunk ? vec3(0.58, 0.59, 0.49) : vec3(0.18, 0.27, 0.20);
  landAlbedo = mix(landAlbedo, shoreCol, shoreWetMask * (isSolarpunk ? 0.38 : 0.52));
  landAlbedo = clamp(landAlbedo * (1.0 + (brushHigh - brushLow) * 0.045), 0.0, 1.0);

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
        float wear = smoothstep(0.10, 0.54, scatter.r*0.6+grit.b*0.4+grit.g*0.25-0.16);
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
  float gutterReflect = gutterMask * (0.34 + uWeatherNight * 0.34 + uWeatherWetness * 0.28);
  float bankReflect = shoreWetMask * (1.0 - waterMask) * (0.20 + uWeatherNight * 0.18 + uWeatherWetness * 0.26);
  float puddleReflect = puddleMask * (0.58 + uWeatherNight * 0.20 + uWeatherWetness * 0.22);
  float curbReflect = curbLip * (0.12 + uWeatherNight * 0.14 + uWeatherWetness * 0.20);
  float apronReflect = decalWetPad * (0.18 + uWeatherNight * 0.20 + uWeatherWetness * 0.42);
  float wetSurfaceReflect = max(max(puddleReflect, gutterReflect), max(max(bankReflect, curbReflect), apronReflect)) * (1.0 - snowFinal) * ssrEnabled;
  float terrainReflectMask = clamp(max(wetSurfaceReflect, waterMask * 0.32), 0.0, 0.90) * fogMasks.x;
  outColor = vec4(clamp(finalTerrain, 0.0, 1.0), 1.0);
  // objectId = 0.0 strictly for terrain so flat ground has zero Sobel zebra noise
  outNormalDepthId = fogMaskedNormalDepth(viewN, linDepth, vWorldPos, 0.0, fogMasks.x);
  outEmissive = vec4(finalEmissive, terrainReflectMask);
}

/**
 * GLSL ES 3.00 shader sources for POSTFLESH's Moebius / Ligne-Claire MRT pipeline:
 *  - Shadow depth (static/dynamic + instanced props)
 *  - Terrain cel shader with subterranean Vitrix root veins, animated acid river & Fog of War
 *  - Mesh cel shader with triplanar panel-ink seams, faction masking, cross-hatching & hit flash
 *  - Instanced environment prop shader (trees, bushes, megacity towers, neon signs, pipes, rocks)
 *  - Instanced crystal spire shader with faceted cel highlights & selective RT2 bloom
 *  - Separable Gaussian bloom blur
 *  - Responsive Sobel ink + bloom + warm comic paper composite
 *  - Transparent FX overlay (projectiles, orbital catalyst beam, hover shadows, waypoints, placement)
 */

const COMMON_LIGHTING_GLSL = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyAmbient;
uniform vec3 uShadowTint;
uniform vec3 uInkColor;
uniform vec3 uFogExploredTint;
uniform vec3 uHazeColor;
uniform vec3 uCameraPos;
uniform mat4 uLightViewProj;
uniform sampler2D uShadowMap;
uniform sampler2D uHatchTex;
uniform sampler2D uFogTex;
uniform sampler2D uPanelInkTex;
uniform sampler2D uCityGlowTex;
uniform float uMapWorldSize;
uniform float uIgnoreFog;
uniform float uTime;
uniform float uShadowEnabled;
uniform float uWeatherSnow;
uniform float uWeatherWetness;
uniform float uWeatherNight;
uniform float uWeatherLightning;
uniform float uDisasterReentry;
uniform float uIonStorm;
uniform float uAcidLevelOffset;

uniform int uPointLightCount;
uniform vec4 uPointLightPosRad[24];
uniform vec4 uPointLightColor[24];

float sampleShadowPCF(vec3 worldPos, vec3 worldNormal) {
  if (uShadowEnabled < 0.5) return 1.0;
  float ndotl = max(dot(worldNormal, normalize(uSunDir)), 0.0);
  vec3 offsetPos = worldPos + worldNormal * (0.045 + 0.075 * (1.0 - ndotl));
  vec4 lightClip = uLightViewProj * vec4(offsetPos, 1.0);
  vec3 proj = lightClip.xyz / max(lightClip.w, 0.0001);
  vec3 uvDepth = proj * 0.5 + 0.5;

  if (uvDepth.x <= 0.002 || uvDepth.x >= 0.998 ||
      uvDepth.y <= 0.002 || uvDepth.y >= 0.998 ||
      uvDepth.z >= 0.999) {
    return 1.0;
  }

  vec2 texel = 1.0 / vec2(textureSize(uShadowMap, 0));
  float bias = 0.0014 + 0.0028 * (1.0 - ndotl);
  float shadow = 0.0;

  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      float closest = texture(uShadowMap, uvDepth.xy + vec2(float(x), float(y)) * texel).r;
      shadow += (uvDepth.z - bias <= closest) ? 1.0 : 0.0;
    }
  }
  return shadow / 9.0;
}

vec2 sampleFogMasks(vec3 worldPos) {
  if (uIgnoreFog > 0.5) {
    return vec2(1.0, 1.0);
  }
  vec2 uv = clamp(worldPos.xz / uMapWorldSize, 0.001, 0.999);
  float f = texture(uFogTex, uv).r;
  float explored = smoothstep(0.12, 0.36, f);
  float visible = smoothstep(0.62, 0.86, f);
  return vec2(explored, visible);
}

vec3 applyExploredTwilight(vec3 color, float visibleMask) {
  float lum = dot(color, vec3(0.299, 0.587, 0.114));
  vec3 twilight = mix(vec3(lum) * uFogExploredTint * 2.4, uFogExploredTint * 1.15 + color * 0.24, 0.45);
  return mix(twilight, color, visibleMask);
}

vec3 applyAtmosphericHaze(vec3 color, vec3 viewPos) {
  float dist = length(viewPos);
  float mist = smoothstep(52.0, 126.0, dist) * 0.42;
  vec3 hazeCol = uHazeColor;
  if (uDisasterReentry > 0.001) {
    hazeCol = mix(hazeCol, vec3(0.95, 0.34, 0.14), clamp(uDisasterReentry * 0.65, 0.0, 0.85));
  }
  if (uIonStorm > 0.001) {
    hazeCol = mix(hazeCol, vec3(0.32, 0.18, 0.56), clamp(uIonStorm * 0.65, 0.0, 0.85));
  }
  return mix(color, hazeCol, mist);
}

vec3 sampleFogCloud(vec3 worldPos, out vec3 cloudEmissive) {
  vec3 rayDir = worldPos - uCameraPos;
  vec2 cloudXZ = rayDir.y < -0.001
    ? (uCameraPos.xz + rayDir.xz * ((3.0 - uCameraPos.y) / rayDir.y))
    : worldPos.xz;

  // 3 drifting cloud octaves from uPanelInkTex.b (seamless periodic noise)
  float c1 = texture(uPanelInkTex, cloudXZ * 0.011 + vec2(uTime * 0.007, uTime * 0.003)).b;
  float c2 = texture(uPanelInkTex, cloudXZ * 0.023 + vec2(-uTime * 0.005, uTime * 0.009)).b;
  float c3 = texture(uPanelInkTex, cloudXZ * 0.049 + vec2(uTime * 0.011, -uTime * 0.006)).b;
  float cloudDensity = clamp(c1 * 0.52 + c2 * 0.32 + c3 * 0.16, 0.0, 1.0);
  float thinPocket = smoothstep(0.76, 0.24, cloudDensity);
  float billow = smoothstep(0.28, 0.78, cloudDensity);

  // Subtly refract cloudXZ before sampling diffused city neon glow
  vec2 refractOffset = vec2(c2 - 0.5, c3 - 0.5) * 4.2;
  vec2 glowUv = (cloudXZ + refractOffset) / max(uMapWorldSize, 1.0);
  float edgeFade = smoothstep(0.0, 0.06, glowUv.x) * smoothstep(1.0, 0.94, glowUv.x)
                 * smoothstep(0.0, 0.06, glowUv.y) * smoothstep(1.0, 0.94, glowUv.y);
  vec3 cityNeon = texture(uCityGlowTex, clamp(glowUv, 0.002, 0.998)).rgb * edgeFade;

  float nightScale = mix(0.76, 1.18, uWeatherNight);
  vec3 slateDeep = mix(vec3(0.075, 0.095, 0.135), vec3(0.045, 0.058, 0.092), uWeatherNight);
  vec3 slateHigh = mix(vec3(0.145, 0.175, 0.230), vec3(0.088, 0.108, 0.155), uWeatherNight);
  vec3 cloudCol = mix(slateDeep, slateHigh, billow);

  float transmit = mix(0.24, 0.78, thinPocket) * nightScale;
  vec3 neonUnder = cityNeon * transmit;
  cloudCol += neonUnder * 0.52;

  if (uWeatherLightning > 0.01) {
    cloudCol += vec3(0.45, 0.55, 0.75) * (uWeatherLightning * 0.26 * (0.4 + 0.6 * billow));
  }

  cloudEmissive = neonUnder * 0.30;
  return cloudCol;
}

float sampleTriplanarPanelInk(vec3 localPos, vec3 localNormal, out float brushVar) {
  vec3 nAbs = abs(normalize(localNormal));
  vec3 wTri = pow(nAbs, vec3(4.0));
  wTri /= max(wTri.x + wTri.y + wTri.z, 0.0001);

  float scale = 0.36;
  vec4 sX = texture(uPanelInkTex, localPos.zy * scale);
  vec4 sY = texture(uPanelInkTex, localPos.xz * scale);
  vec4 sZ = texture(uPanelInkTex, localPos.xy * scale);

  brushVar = sX.a * wTri.x + sY.a * wTri.y + sZ.a * wTri.z;
  return sX.r * wTri.x + sY.r * wTri.y + sZ.r * wTri.z;
}

vec3 computeComicLighting(
  vec3 albedo,
  vec3 worldPos,
  vec3 worldNormal,
  vec3 viewPos,
  float specHatch,
  out vec2 fogMasks
) {
  vec3 N = normalize(worldNormal);
  vec3 L = normalize(uSunDir);
  vec3 V = normalize(uCameraPos - worldPos);

  float ndotl = dot(N, L);
  float shadow = sampleShadowPCF(worldPos, N);
  float lit = ndotl * mix(0.28, 1.0, shadow);

  // 3-step comic cel bands with tight anti-aliased transitions
  float midBand = smoothstep(0.08, 0.14, lit);
  float highBand = smoothstep(0.50, 0.56, lit);

  vec3 darkTone = albedo * uShadowTint * 1.45;
  vec3 midTone = albedo * (uSkyAmbient * 0.88 + uSunColor * 0.44);
  vec3 highTone = albedo * (uSunColor * 1.04 + uSkyAmbient * 0.24);

  vec3 color = mix(darkTone, midTone, midBand);
  color = mix(color, highTone, highBand);

  // Dramatic comic ground & cast shadows using cool shadow tint
  float inShadow = 1.0 - shadow;
  color = mix(color, darkTone * 1.08, inShadow * 0.72);

  // World-projected comic cross-hatching in shadowed bands (prevents camera-pan swim)
  vec2 hatchUv = worldPos.xz * 0.16 + vec2(worldPos.y * 0.16, -worldPos.y * 0.16);
  vec4 hatch = texture(uHatchTex, hatchUv);

  float shadowWeight = clamp((1.0 - midBand) * clamp(0.45 + specHatch * 0.55, 0.35, 1.0) + inShadow * 0.55, 0.0, 1.0);
  float deepShadowWeight = (1.0 - smoothstep(-0.22, -0.06, lit)) * clamp(0.35 + specHatch * 0.5, 0.3, 0.9);
  float inkMask = mix(1.0, hatch.r, shadowWeight * 0.65);
  inkMask = min(inkMask, mix(1.0, hatch.g, deepShadowWeight * 0.72));
  color = mix(uInkColor * 1.15, color, inkMask);

  // Stepped metallic/comic specular highlight
  if (specHatch > 0.15) {
    vec3 H = normalize(L + V);
    float specStep = smoothstep(0.84, 0.88, max(dot(N, H), 0.0)) * shadow * specHatch;
    color += uSunColor * specStep * 0.38;
  }

  // Up to 24 dynamic point lights (crystals, explosions, buildings, street lamps, neon plazas)
  vec3 pointAccum = vec3(0.0);
  for (int i = 0; i < 24; i++) {
    if (i >= uPointLightCount) break;
    vec4 posRad = uPointLightPosRad[i];
    vec4 colInt = uPointLightColor[i];
    vec3 toLight = posRad.xyz - worldPos;
    float d = length(toLight);
    float rad = max(posRad.w, 0.01);
    if (d < rad) {
      float att = 1.0 - (d / rad);
      att = att * att;
      vec3 pDir = toLight / max(d, 0.001);
      float pNdotL = clamp(dot(N, pDir) * 0.7 + 0.3, 0.12, 1.0);
      float celLight = smoothstep(0.15, 0.45, pNdotL) * 0.55 + 0.45;
      pointAccum += colInt.rgb * (colInt.w * att * celLight);
    }
  }
  pointAccum = pointAccum / (vec3(1.0) + pointAccum * 0.85);
  color += albedo * pointAccum * 0.48 + pointAccum * 0.14;

  // Optional expansion atmospheric disaster rim-light & sky tint (off by default at 0.0)
  if (uDisasterReentry > 0.001) {
    float reentryRim = pow(clamp(1.0 - max(dot(N, V), 0.0), 0.0, 1.0), 2.2);
    vec3 reentryCol = vec3(1.0, 0.38, 0.14);
    color = mix(color, color * vec3(1.12, 0.86, 0.72), clamp(uDisasterReentry * 0.38, 0.0, 0.55));
    color += reentryCol * (reentryRim * clamp(uDisasterReentry, 0.0, 1.5) * 0.48);
  }
  if (uIonStorm > 0.001) {
    float ionRim = pow(clamp(1.0 - max(dot(N, V), 0.0), 0.0, 1.0), 2.4);
    vec3 ionCol = vec3(0.56, 0.34, 1.0);
    color = mix(color, color * vec3(0.84, 0.86, 1.14), clamp(uIonStorm * 0.36, 0.0, 0.55));
    color += ionCol * (ionRim * clamp(uIonStorm, 0.0, 1.5) * 0.42);
  }

  // Apply Fog of War twilight + subtle far sunlit-mint atmospheric haze (cloud blend happens per-shader)
  fogMasks = sampleFogMasks(worldPos);
  color = applyExploredTwilight(color, fogMasks.y);
  color = applyAtmosphericHaze(color, viewPos);

  return color;
}
`;

export const SHADOW_DEPTH_VS = /* glsl */ `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;

uniform mat4 uLightViewProj;
uniform mat4 uModel;

void main() {
  gl_Position = uLightViewProj * uModel * vec4(aPos, 1.0);
}
`;

export const SHADOW_DEPTH_FS = /* glsl */ `#version 300 es
precision highp float;
void main() {}
`;

export const SHADOW_INSTANCED_VS = /* glsl */ `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 5) in vec4 iPosScale;
layout(location = 6) in vec4 iRotPhaseType;

uniform mat4 uLightViewProj;
uniform float uPropHeightScale;

void main() {
  float c = cos(iRotPhaseType.x);
  float s = sin(iRotPhaseType.x);
  float hScale = uPropHeightScale > 0.01 ? uPropHeightScale : 1.0;
  vec3 p = vec3(aPos.x, aPos.y * hScale, aPos.z) * iPosScale.w;
  vec3 rotPos = vec3(p.x * c + p.z * s, p.y, -p.x * s + p.z * c);
  vec3 worldPos = rotPos + iPosScale.xyz;
  gl_Position = uLightViewProj * vec4(worldPos, 1.0);
}
`;

export const TERRAIN_CEL_VS = /* glsl */ `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec3 aColor;
layout(location = 4) in vec3 aFlags;

uniform mat4 uViewProj;
uniform mat4 uView;

out vec3 vWorldPos;
out vec3 vWorldNormal;
out vec3 vViewPos;
out vec3 vViewNormal;
out vec2 vUv;
out vec3 vColor;
out vec3 vFlags;

void main() {
  vec4 worldPos = vec4(aPos, 1.0);
  vec4 viewPos = uView * worldPos;
  vWorldPos = worldPos.xyz;
  vWorldNormal = normalize(aNormal);
  vViewPos = viewPos.xyz;
  vViewNormal = normalize(mat3(uView) * aNormal);
  vUv = aUv;
  vColor = aColor;
  vFlags = aFlags;
  gl_Position = uViewProj * worldPos;
}
`;

export const TERRAIN_CEL_FS = /* glsl */ `#version 300 es
precision highp float;

in vec3 vWorldPos;
in vec3 vWorldNormal;
in vec3 vViewPos;
in vec3 vViewNormal;
in vec2 vUv;
in vec3 vColor;
in vec3 vFlags;

uniform mat4 uView;
uniform sampler2D uNoiseTex;
uniform sampler2D uRootTex;
uniform sampler2D uBiomeTex;
uniform sampler2D uInfluenceTex;
uniform sampler2D uSnowTrackTex;
uniform sampler2D uRoadTex;
uniform float uShowPlacementGrid;
uniform vec2 uPlacementCenter;
uniform float uShowInfluence;
uniform vec3 uInfluenceColor;

${COMMON_LIGHTING_GLSL}

layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outNormalDepthId;
layout(location = 2) out vec4 outEmissive;

void main() {
  vec3 viewN = normalize(vViewNormal);
  float linDepth = clamp(length(vViewPos) / 160.0, 0.0, 1.0);
  vec2 mapUv = clamp(vWorldPos.xz / uMapWorldSize, 0.001, 0.999);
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
  float vLum = dot(vColor, vec3(0.299, 0.587, 0.114));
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

  vec3 marshCol = vec3(0.185, 0.335, 0.255);
  vec3 mossTint = vec3(0.275, 0.455, 0.215);
  vec3 concreteCol = mix(vec3(0.325, 0.362, 0.405), vec3(0.395, 0.435, 0.480), noiseA.b * 0.6 + noiseB.b * 0.4) * mix(0.42, 1.0, craterDarken);
  vec3 asphaltCol = mix(vec3(0.145, 0.158, 0.180), vec3(0.195, 0.210, 0.236), noiseB.g * 0.55 + noiseC.r * 0.45) * mix(0.42, 1.0, craterDarken);

  // Preserve vertex-baked cyberpunk urban pavement, natural terracotta dirt, and charred crater soot
  vec3 landAlbedo = vColor * (0.94 + brushNoise * 0.12 + (noiseC.r - 0.5) * 0.10 * isNatural);
  landAlbedo = mix(landAlbedo, marshCol * mix(0.45, 1.0, craterDarken), marshMask * 0.78);
  landAlbedo = mix(landAlbedo, mossTint * mix(0.45, 1.0, craterDarken), marshMask * brushHigh * 0.34);

  // Subtle cliff strata on steeper rocky faces
  if (vWorldNormal.y < 0.84) {
    float ledgeMask = smoothstep(0.62, 0.84, vWorldNormal.y);
    vec3 sandstone = vec3(0.75, 0.56, 0.40) * mix(0.45, 1.0, craterDarken);
    landAlbedo = mix(landAlbedo, sandstone, ledgeMask * 0.42);
    float cliffWeight = smoothstep(0.84, 0.62, vWorldNormal.y);
    float contourFrac = fract(vWorldPos.y * 1.25 + noiseA.r * 0.45);
    float contourLine = 1.0 - smoothstep(0.04, 0.12, min(contourFrac, 1.0 - contourFrac));
    landAlbedo = mix(landAlbedo, uInkColor * 1.32, contourLine * cliffWeight * 0.54);
  }

  // Weathered industrial concrete base pads, district plaza tones, sidewalk subway grates & slab seams
  vec2 blockCell = floor(vWorldPos.xz / 44.0);
  float blockTone = fract(sin(dot(blockCell, vec2(41.3, 97.7))) * 43758.5453);
  concreteCol = mix(concreteCol, concreteCol * vec3(0.84, 0.90, 1.06), blockTone * 0.45);
  landAlbedo = mix(landAlbedo, concreteCol, concreteMask * 0.86);
  float urbanPaveMask = clamp(max(concreteMask, isUrbanPavement) * (1.0 - asphaltMask) * (1.0 - waterMask) * (1.0 - marshMask), 0.0, 1.0);
  vec3 grateGlow = vec3(0.0);
  if (urbanPaveMask > 0.02) {
    vec2 slabCell = floor(vWorldPos.xz * 0.25);
    float slabHash = fract(sin(dot(slabCell, vec2(127.1, 311.7))) * 43758.5453);
    vec2 slabUv = fract(vWorldPos.xz * 0.25);
    vec2 slabEdge = min(slabUv, 1.0 - slabUv);
    float slabSeam = 1.0 - smoothstep(0.012, 0.036, min(slabEdge.x, slabEdge.y));
    vec2 subUv = fract(vWorldPos.xz * 0.5);
    vec2 subEdge = min(subUv, 1.0 - subUv);
    float subSeam = (1.0 - smoothstep(0.008, 0.024, min(subEdge.x, subEdge.y))) * 0.42;
    float paveSeam = clamp(max(slabSeam, subSeam), 0.0, 1.0) * urbanPaveMask * craterDarken;
    landAlbedo *= mix(1.0, 0.92 + slabHash * 0.14 + (noiseC.g - 0.5) * 0.08, urbanPaveMask * 0.80);
    landAlbedo = mix(landAlbedo, uInkColor * 1.45, paveSeam * 0.40);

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

  // Clean architectural asphalt avenues with to-scale markings driven by exact SDF & single-axis corridors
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

  // Subtle darker tire-wear tracks centered in each lane (~0.95u from centerline)
  float tireTrack = (1.0 - smoothstep(0.10, 0.34, abs(centerDist - 0.95))) * corridorMask;

  // Crisp, to-scale lane markings proportioned to street vehicles (~0.6u-0.75u car width)
  float dashPhase = fract(roadLong * 0.42);
  float centerDash = smoothstep(0.068, 0.022, centerDist)
    * smoothstep(0.18, 0.24, dashPhase)
    * (1.0 - smoothstep(0.62, 0.68, dashPhase))
    * corridorMask;

  // Constant-width outer shoulder edge line inset cleanly inside curb (works around turns & intersections)
  float shoulderLine = smoothstep(0.060, 0.018, abs(roadSdf - 0.30)) * asphaltMask;

  // Subtle stop-bar right where corridors meet intersections
  float stopZone = smoothstep(0.16, 0.28, corridorRaw) * (1.0 - smoothstep(0.36, 0.50, corridorRaw)) * asphaltMask;
  float stopBar = stopZone * step(0.14, centerDist) * smoothstep(0.32, 0.46, roadSdf);

  // Subtle recessed road edge cat's-eye reflectors every ~4 world units
  float studCycle = fract(roadLong * 0.25);
  float catEye = smoothstep(0.055, 0.015, abs(studCycle - 0.5))
    * smoothstep(0.065, 0.020, abs(roadSdf - 0.26))
    * corridorMask * craterDarken;

  vec3 roadAmber = vec3(0.76, 0.58, 0.20);
  vec3 roadWhite = vec3(0.74, 0.78, 0.82);
  vec3 curbConcrete = vec3(0.24, 0.27, 0.31) * mix(0.45, 1.0, craterDarken);

  float tarSeam = smoothstep(0.86, 0.95, noiseB.b) * asphaltMask * craterDarken;
  vec3 roadPainted = asphaltCol * (1.0 - tireTrack * 0.16 - tarSeam * 0.22);
  roadPainted = mix(roadPainted, roadAmber, centerDash * 0.72 * craterDarken);
  roadPainted = mix(roadPainted, roadWhite, clamp(shoulderLine * 0.34 + stopBar * 0.42, 0.0, 0.48) * craterDarken);

  landAlbedo = mix(landAlbedo, roadPainted, asphaltMask * 0.97);
  landAlbedo = mix(landAlbedo, curbConcrete, curbLip * 0.82);

  // Subtle recessed avenue cat's-eye & sidewalk vent glow (zero intersection contour blobs)
  vec3 studGlowCol = mix(vec3(0.22, 0.86, 1.0), vec3(1.0, 0.68, 0.22), step(0.5, fract(roadLong * 0.05)));
  vec3 roadGlow = studGlowCol * (catEye * (0.14 + uWeatherNight * 0.42)) + grateGlow;

  // Damp muddy-moss bank collar before river water
  landAlbedo = mix(landAlbedo, vec3(0.18, 0.27, 0.20), shoreWetMask * 0.52);
  landAlbedo = clamp(landAlbedo * (1.0 + (brushHigh - brushLow) * 0.045), 0.0, 1.0);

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

  // Organic world-space rain puddles on flat urban pavement/asphalt (no uniform ice/glass coat)
  float puddleMask = 0.0;
  if (uWeatherWetness > 0.005) {
    float pField = noiseA.b * 0.56 + noiseB.r * 0.44;
    puddleMask = smoothstep(0.56, 0.69, pField)
      * (0.50 + 0.50 * asphaltMask)
      * urbanSurfaceMask
      * smoothstep(0.92, 0.98, vWorldNormal.y)
      * (1.0 - snowFinal) * (1.0 - waterMask) * (1.0 - smoothstep(0.18, 0.85, cDepth))
      * smoothstep(0.08, 0.68, uWeatherWetness);
    float wetFactor = uWeatherWetness * (1.0 - snowFinal) * (1.0 - waterMask);
    landAlbedo *= mix(1.0, 0.87, wetFactor);
    landAlbedo *= mix(1.0, 0.76, puddleMask);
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
  float virMask = smoothstep(0.16, 0.54, virSolo) * vein * isNatural;
  float volMask = smoothstep(0.16, 0.54, volSolo) * vein * isNatural;
  float starMask = smoothstep(0.14, 0.50, starfireRoot) * vein * isNatural;

  float pulse = 0.78 + 0.22 * sin(uTime * 2.2 + vWorldPos.x * 0.4 + vWorldPos.z * 0.4);
  float starPulse = 0.82 + 0.18 * sin(uTime * 3.6 + vWorldPos.x * 0.55 - vWorldPos.z * 0.45);
  float virIntensity = min(virMask * 0.22 * pulse, 0.24);
  float volIntensity = min(volMask * 0.34 * pulse, 0.36);
  float starIntensity = min(starMask * 0.52 * starPulse, 0.56);
  vec3 virGlow = vec3(0.68, 0.46, 0.20) * virIntensity;
  vec3 volGlow = vec3(0.62, 0.28, 0.74) * volIntensity;
  vec3 starVeinCol = mix(vec3(1.00, 0.22, 0.68), vec3(1.00, 0.84, 0.32), 0.5 + 0.5 * sin(uTime * 2.8 + noiseA.r * 6.283));
  vec3 starGlow = starVeinCol * starIntensity;
  vec3 rootGlow = min(min(virGlow + volGlow + roadGlow, vec3(0.44)) + starGlow, vec3(0.68));

  vec2 fogMasks;
  vec3 litLand = computeComicLighting(landAlbedo, vWorldPos, vWorldNormal, vViewPos, vFlags.y, fogMasks);

  // Localized rain puddle specular & raindrop ripples + faint matte damp sheen on asphalt
  if (uWeatherWetness > 0.01) {
    vec3 wn = normalize(vWorldNormal);
    vec3 wv = normalize(uCameraPos - vWorldPos);
    vec3 wh = normalize(normalize(uSunDir) + wv);
    if (puddleMask > 0.02) {
      vec2 rpCell = floor(vWorldPos.xz * 1.15);
      vec2 rpFrac = fract(vWorldPos.xz * 1.15) - 0.5;
      float rpHash = fract(sin(dot(rpCell, vec2(127.1, 311.7))) * 43758.5453);
      float rpT = fract(uTime * 0.85 + rpHash);
      float rpRing = 1.0 - smoothstep(0.02, 0.07, abs(length(rpFrac) - rpT * 0.44));
      float rippleHighlight = rpRing * (1.0 - rpT) * puddleMask * uWeatherWetness * fogMasks.x;
      float puddleSpec = smoothstep(0.78, 0.92, max(dot(wn, wh), 0.0)) * puddleMask * fogMasks.x;
      litLand += (uSunColor * 0.55 + vec3(0.32, 0.40, 0.50)) * (puddleSpec * 0.24 + rippleHighlight * 0.16);
    } else {
      float dampGlint = smoothstep(0.84, 0.94, max(dot(wn, wh), 0.0)) * asphaltMask * (1.0 - snowFinal) * (1.0 - waterMask) * fogMasks.x;
      litLand += vec3(0.55, 0.64, 0.76) * (dampGlint * uWeatherWetness * 0.05);
    }
  }
  if (uWeatherLightning > 0.01) {
    litLand += vec3(0.75, 0.85, 1.0) * (uWeatherLightning * 0.22 * fogMasks.x);
  }

  // Strong dark cavity ambient occlusion inside deep blasted crater bowls
  if (pitAO > 0.01) {
    float rimCatch = smoothstep(0.15, 0.65, dot(normalize(vWorldNormal), normalize(uSunDir)));
    litLand *= mix(1.0, mix(0.44, 0.82, rimCatch), pitAO);
  }

  vec3 cloudEmissive = vec3(0.0);
  vec3 fogCloudCol = fogMasks.x < 0.999 ? sampleFogCloud(vWorldPos, cloudEmissive) : vec3(0.0);

  vec3 landGlow = (rootGlow + slagGlow) * fogMasks.x * mix(0.35, 1.0, fogMasks.y);
  float veinBlend = clamp(max(max(virMask, volMask), starMask) * 0.48, 0.0, 0.58) * fogMasks.x;
  litLand = mix(litLand, landGlow * 1.1, veinBlend);
  litLand += landGlow * 0.42;
  litLand = mix(fogCloudCol, litLand, fogMasks.x);

  // Animated organic luminous acid-green river water seamlessly blended along curved shorelines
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

  vec3 seepBase = mix(vec3(0.525, 0.859, 0.388), vec3(0.60, 0.96, 0.34), clamp(acidSurge * 0.65, 0.0, 1.0));
  vec3 seepMint = mix(vec3(0.682, 0.949, 0.533), vec3(0.84, 1.00, 0.52), clamp(acidSurge * 0.65, 0.0, 1.0));
  vec3 oliveInk = vec3(0.14, 0.31, 0.14);

  vec3 waterCol = mix(seepBase, seepMint, crestMask * 0.62 + shoreFoam * 0.78);
  waterCol = mix(waterCol, oliveInk, rippleLine * 0.50 * (1.0 - shoreFoam * 0.7));
  float wShadow = sampleShadowPCF(vWorldPos, vWorldNormal);
  waterCol *= mix(0.84, 1.05, wShadow);
  waterCol = applyExploredTwilight(waterCol, fogMasks.y);
  waterCol = applyAtmosphericHaze(waterCol, vViewPos);
  waterCol = mix(fogCloudCol, waterCol, fogMasks.x);

  float waterPulse = (0.84 + 0.16 * sin(uTime * 2.2 + noiseA.r * 6.283)) * (1.0 + acidSurge * 0.25);
  vec3 riverGlow = mix(seepBase * 0.38, seepMint * 0.65, crestMask * 0.5 + shoreFoam * 0.5);
  riverGlow *= waterPulse * fogMasks.x * mix(0.35, 1.0, fogMasks.y);

  vec3 finalTerrain = mix(litLand, waterCol, waterMask);
  vec3 finalEmissive = mix(landGlow, riverGlow, waterMask) + cloudEmissive * (1.0 - fogMasks.x);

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

  float terrainReflectMask = clamp(puddleMask * 0.78 + waterMask * 0.30, 0.0, 0.85) * fogMasks.x;
  outColor = vec4(clamp(finalTerrain, 0.0, 1.0), 1.0);
  // objectId = 0.0 strictly for terrain so flat ground has zero Sobel zebra noise
  outNormalDepthId = vec4(viewN.xy * 0.5 + 0.5, linDepth, 0.0);
  outEmissive = vec4(finalEmissive, terrainReflectMask);
}
`;

export const MESH_CEL_VS = /* glsl */ `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec3 aColor;
layout(location = 4) in vec3 aFlags;

uniform mat4 uViewProj;
uniform mat4 uView;
uniform mat4 uModel;
uniform mat3 uNormalMat;

out vec3 vWorldPos;
out vec3 vLocalPos;
out vec3 vLocalNormal;
out vec3 vWorldNormal;
out vec3 vViewPos;
out vec3 vViewNormal;
out vec2 vUv;
out vec3 vColor;
out vec3 vFlags;

void main() {
  vec4 worldPos = uModel * vec4(aPos, 1.0);
  vec3 worldN = normalize(uNormalMat * aNormal);
  vec4 viewPos = uView * worldPos;

  vLocalPos = aPos;
  vLocalNormal = normalize(aNormal);
  vWorldPos = worldPos.xyz;
  vWorldNormal = worldN;
  vViewPos = viewPos.xyz;
  vViewNormal = normalize(mat3(uView) * worldN);
  vUv = aUv;
  vColor = aColor;
  vFlags = aFlags;

  gl_Position = uViewProj * worldPos;
}
`;

export const MESH_CEL_FS = /* glsl */ `#version 300 es
precision highp float;

in vec3 vWorldPos;
in vec3 vLocalPos;
in vec3 vLocalNormal;
in vec3 vWorldNormal;
in vec3 vViewPos;
in vec3 vViewNormal;
in vec2 vUv;
in vec3 vColor;
in vec3 vFlags;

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

${COMMON_LIGHTING_GLSL}

layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outNormalDepthId;
layout(location = 2) out vec4 outEmissive;

void main() {
  float fMask = vFlags.z;
  vec3 baseColor = vColor;
  if (fMask > 0.01) {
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
    float seamMask = 1.0 - panelInk;
    baseColor = mix(baseColor, uInkColor, seamMask * 0.68);
  }

  // Upward-facing snow accumulation & rain wetness on buildings and units
  if (vFlags.x < 0.2) {
    if (uEntitySnow > 0.005) {
      float upSnow = smoothstep(0.35, 0.78, vWorldNormal.y) * clamp(uEntitySnow * 0.88, 0.0, 0.88);
      baseColor = mix(baseColor, vec3(0.88, 0.93, 0.98), upSnow);
    }
    if (uWeatherWetness > 0.005) {
      baseColor *= mix(1.0, 0.84, uWeatherWetness * (1.0 - clamp(uEntitySnow, 0.0, 1.0)));
    }
  }

  vec2 fogMasks;
  vec3 litColor = computeComicLighting(baseColor, vWorldPos, vWorldNormal, vViewPos, vFlags.y, fogMasks);

  if (uWeatherWetness > 0.01 && vFlags.x < 0.2) {
    vec3 wv = normalize(uCameraPos - vWorldPos);
    vec3 wh = normalize(normalize(uSunDir) + wv);
    float wetRim = smoothstep(0.74, 0.88, max(dot(normalize(vWorldNormal), wh), 0.0)) * fogMasks.x;
    litColor += vec3(0.74, 0.88, 1.0) * (wetRim * uWeatherWetness * 0.24);
  }
  if (uWeatherLightning > 0.01) {
    litColor += vec3(0.75, 0.85, 1.0) * (uWeatherLightning * 0.18 * fogMasks.x);
  }

  // Emissive lights, neon signage, visors, obelisk charge flare (dims cleanly when poweredOff, pops at night)
  float nightBoost = 1.0 + uWeatherNight * 0.95;
  float emissiveAmt = vFlags.x * uEmissiveBoost * nightBoost;
  vec3 emissiveColor = vec3(0.0);
  if (vFlags.x > 0.1) {
    if (uEmissiveBoost < 0.25) {
      litColor = mix(litColor, baseColor * 0.24, 0.65);
      emissiveColor = baseColor * emissiveAmt * 0.35;
    } else {
      vec3 satEmissive = baseColor * clamp(emissiveAmt, 0.65, 1.35);
      litColor = mix(litColor, satEmissive, clamp(emissiveAmt * 0.52, 0.0, 0.82));
      emissiveColor = baseColor * min(emissiveAmt, 1.45);
    }
  }

  // Construction blueprint scanline effect when uBuildProgress < 0.99
  if (uBuildProgress < 0.99) {
    float scan = step(0.5, fract(vWorldPos.y * 2.5 - uTime * 2.0));
    vec3 wireTint = mix(vec3(0.18, 0.85, 1.0), uFactionSecondary, scan);
    litColor = mix(litColor * 0.65, wireTint * 0.95, 0.35);
    emissiveColor += wireTint * (0.25 * (1.0 - uBuildProgress));
  }

  // Damage hit flash
  if (uHitFlash > 0.01) {
    vec3 flashCol = vec3(1.0, 0.94, 0.72);
    litColor = mix(litColor, flashCol, uHitFlash * 0.75);
    emissiveColor += flashCol * (uHitFlash * 0.85);
  }

  // Respect Fog of War on emissives, hit flashes, and construction scanlines
  float fogVis = fogMasks.x * mix(0.25, 1.0, fogMasks.y);
  vec3 outGlow = emissiveColor * fogVis;
  if (uVetRank >= 0.5 && fMask > 1.05) {
    vec3 vetGlowCol = uVetRank >= 1.5 ? vec3(0.86, 0.95, 1.0) : vec3(1.0, 0.82, 0.28);
    outGlow += vetGlowCol * (0.28 * fogVis);
  }
  litColor = mix(litColor, outGlow, clamp(vFlags.x * 0.35 * min(uEmissiveBoost, 1.0), 0.0, 0.45) * fogVis);

  // Wave 2: Stealth Bio-Park / Sleeper concealed unit silhouette fade
  if (uStealthFade > 0.01) {
    vec3 stealthV = normalize(uCameraPos - vWorldPos);
    float stealthRim = pow(clamp(1.0 - abs(dot(normalize(vWorldNormal), stealthV)), 0.0, 1.0), 1.8);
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
  float maxGlow = max(1.0, max(outGlow.r, max(outGlow.g, outGlow.b)));
  outGlow /= maxGlow;

  vec3 viewN = normalize(vViewNormal);
  float linDepth = clamp(length(vViewPos) / 160.0, 0.0, 1.0);
  float fogIdFade = smoothstep(0.04, 0.25, fogMasks.x);

  outColor = vec4(litColor, 1.0);
  outNormalDepthId = vec4(viewN.xy * 0.5 + 0.5, linDepth, uObjectId * fogIdFade);
  outEmissive = vec4(outGlow, 0.0);
}
`;

export const PROP_INSTANCED_VS = /* glsl */ `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec3 aColor;
layout(location = 4) in vec3 aFlags;
layout(location = 5) in vec4 iPosScale;     // wx, wy, wz, scale
layout(location = 6) in vec4 iRotPhaseType; // yaw, seed, 0, objectId

uniform mat4 uViewProj;
uniform mat4 uView;
uniform float uPropHeightScale;

out vec3 vWorldPos;
out vec3 vLocalPos;
out vec3 vLocalNormal;
out vec3 vWorldNormal;
out vec3 vViewPos;
out vec3 vViewNormal;
out vec3 vColor;
out vec3 vFlags;
out float vSeed;
out float vStyleIdx;
out float vObjectId;

void main() {
  float yaw = iRotPhaseType.x;
  float c = cos(yaw);
  float s = sin(yaw);
  float hScale = uPropHeightScale > 0.01 ? uPropHeightScale : 1.0;

  vec3 scaledPos = vec3(aPos.x, aPos.y * hScale, aPos.z) * iPosScale.w;
  vec3 rotPos = vec3(scaledPos.x * c + scaledPos.z * s, scaledPos.y, -scaledPos.x * s + scaledPos.z * c);
  vec3 worldPos = rotPos + iPosScale.xyz;

  vec3 adjN = normalize(vec3(aNormal.x, aNormal.y / hScale, aNormal.z));
  vec3 rotN = vec3(adjN.x * c + adjN.z * s, adjN.y, -adjN.x * s + adjN.z * c);
  vec3 worldN = normalize(rotN);
  vec4 viewPos = uView * vec4(worldPos, 1.0);

  vLocalPos = scaledPos;
  vLocalNormal = adjN;
  vWorldPos = worldPos;
  vWorldNormal = worldN;
  vViewPos = viewPos.xyz;
  vViewNormal = normalize(mat3(uView) * worldN);
  vColor = aColor;
  vFlags = aFlags;
  vSeed = iRotPhaseType.y;
  vStyleIdx = iRotPhaseType.z;
  vObjectId = iRotPhaseType.w;

  gl_Position = uViewProj * vec4(worldPos, 1.0);
}
`;

export const PROP_INSTANCED_FS = /* glsl */ `#version 300 es
precision highp float;

in vec3 vWorldPos;
in vec3 vLocalPos;
in vec3 vLocalNormal;
in vec3 vWorldNormal;
in vec3 vViewPos;
in vec3 vViewNormal;
in vec3 vColor;
in vec3 vFlags;
in float vSeed;
in float vStyleIdx;
in float vObjectId;

${COMMON_LIGHTING_GLSL}

void resolveBuildingPalette(int idx, out vec3 hull, out vec3 trim, out vec3 neonA, out vec3 neonB) {
  if (idx == 0) {
    // Neo-Tokyo Magenta
    hull = vec3(0.24, 0.23, 0.31); trim = vec3(0.56, 0.58, 0.66);
    neonA = vec3(1.00, 0.18, 0.62); neonB = vec3(0.18, 0.94, 1.00);
  } else if (idx == 1) {
    // Brutalist Terracotta
    hull = vec3(0.56, 0.36, 0.28); trim = vec3(0.28, 0.26, 0.27);
    neonA = vec3(1.00, 0.66, 0.18); neonB = vec3(1.00, 0.92, 0.62);
  } else if (idx == 2) {
    // Bio-Corp Ceramic
    hull = vec3(0.76, 0.78, 0.74); trim = vec3(0.22, 0.28, 0.30);
    neonA = vec3(0.20, 0.96, 0.56); neonB = vec3(0.10, 0.80, 0.78);
  } else if (idx == 3) {
    // Syndicate Crimson
    hull = vec3(0.18, 0.19, 0.23); trim = vec3(0.46, 0.20, 0.22);
    neonA = vec3(1.00, 0.22, 0.28); neonB = vec3(1.00, 0.52, 0.14);
  } else if (idx == 4) {
    // Arcology Cobalt
    hull = vec3(0.32, 0.40, 0.52); trim = vec3(0.68, 0.74, 0.82);
    neonA = vec3(0.22, 0.60, 1.00); neonB = vec3(0.82, 0.96, 1.00);
  } else if (idx == 5) {
    // Acid Ochre Yard
    hull = vec3(0.64, 0.52, 0.26); trim = vec3(0.25, 0.27, 0.31);
    neonA = vec3(0.76, 1.00, 0.22); neonB = vec3(1.00, 0.68, 0.14);
  } else if (idx == 6) {
    // Ultraviolet Market
    hull = vec3(0.24, 0.20, 0.36); trim = vec3(0.48, 0.38, 0.30);
    neonA = vec3(0.68, 0.32, 1.00); neonB = vec3(1.00, 0.36, 0.56);
  } else if (idx == 7) {
    // Chalk Solar-Tech
    hull = vec3(0.74, 0.71, 0.64); trim = vec3(0.34, 0.38, 0.44);
    neonA = vec3(1.00, 0.82, 0.28); neonB = vec3(0.28, 0.90, 0.88);
  } else if (idx == 8) {
    // Verdigris Foundry
    hull = vec3(0.25, 0.38, 0.36); trim = vec3(0.58, 0.34, 0.22);
    neonA = vec3(1.00, 0.42, 0.12); neonB = vec3(0.34, 0.95, 0.68);
  } else {
    // Stealth Blacknet
    hull = vec3(0.16, 0.18, 0.21); trim = vec3(0.30, 0.34, 0.39);
    neonA = vec3(0.95, 0.18, 0.24); neonB = vec3(0.34, 0.72, 1.00);
  }
}

layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outNormalDepthId;
layout(location = 2) out vec4 outEmissive;

void main() {
  vec2 earlyFog = sampleFogMasks(vWorldPos);
  if (earlyFog.x < 0.008) discard;

  float seedRand = fract(sin(vSeed * 12.9898) * 43758.5453);
  vec3 baseColor = vColor;

  vec3 pHull = baseColor;
  vec3 pTrim = baseColor;
  vec3 pNeonA = vec3(0.18, 0.94, 1.00);
  vec3 pNeonB = vec3(1.00, 0.66, 0.18);
  if (vStyleIdx >= -0.5 && vFlags.z > 0.5) {
    resolveBuildingPalette(int(floor(vStyleIdx + 0.5)), pHull, pTrim, pNeonA, pNeonB);
    if (vFlags.z < 1.5) baseColor = pHull * mix(0.90, 1.10, seedRand);
    else if (vFlags.z < 2.5) baseColor = pTrim * mix(0.90, 1.10, seedRand);
    else if (vFlags.z < 3.5) baseColor = pNeonA;
    else baseColor = pNeonB;
  }

  // Procedural multi-floor cyberpunk facade window grids (office blocks, ribbon towers, Kowloon habs, corporate slits)
  vec3 windowGlow = vec3(0.0);
  float windowMask = 0.0;
  vec3 absLN = abs(normalize(vLocalNormal));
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

      // Subtle slow room-switch toggle on only ~4% of occupied rooms (zero strobe)
      float isToggleRoom = step(0.955, fract(cellHash * 17.3));
      float switchWave = smoothstep(0.35, 0.58, sin(uTime * 0.22 + cellHash * 41.0));
      float isLit = cellHash < occThresh ? (1.0 - isToggleRoom * 0.85 * switchWave) : 0.0;

      // Realistic cyberpunk interior tones + ~22% district neon accent rooms
      vec3 warmGold = vec3(1.00, 0.76, 0.38);
      vec3 warmIvory = vec3(1.00, 0.91, 0.76);
      vec3 coolFluoro = vec3(0.74, 0.94, 1.00);
      vec3 roomCol = colorHash < 0.38
        ? warmGold
        : colorHash < 0.64
          ? warmIvory
          : colorHash < 0.80
            ? coolFluoro
            : (colorHash < 0.90 ? pNeonA : pNeonB);

      // Subtle top-down blind shade inside lit glass vs dark tinted unlit glass
      float paneGrad = mix(0.76, 1.08, fUv.y);
      vec3 darkGlass = uInkColor * 1.15 + vec3(0.04, 0.07, 0.11);
      baseColor = mix(darkGlass, roomCol * paneGrad, isLit);
      windowMask = isLit;
      float wInt = mix(0.45, 1.18, uWeatherNight) * (0.85 + 0.30 * fract(cellHash * 3.9));
      windowGlow = roomCol * paneGrad * (isLit * wInt);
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

  vec2 fogMasks;
  vec3 litColor = computeComicLighting(baseColor, vWorldPos, vWorldNormal, vViewPos, vFlags.y, fogMasks);
  if (uWeatherLightning > 0.01) {
    litColor += vec3(0.75, 0.85, 1.0) * (uWeatherLightning * 0.16 * fogMasks.x);
  }

  vec3 emissiveColor = windowGlow;
  if (windowMask > 0.1) {
    litColor = mix(litColor, min(windowGlow * 1.12, vec3(1.0)), 0.78);
  }
  if (vFlags.x > 0.1) {
    // Mostly rock-steady cyberpunk neon; ~8% of signs exhibit a subtle ballast dip every ~7-15s
    float signHash = fract(vSeed * 13.7 + floor(vLocalPos.y * 1.1 + 0.5) * 2.9);
    float steadyHum = 0.96 + 0.04 * sin(uTime * 1.6 + vSeed * 23.0);
    float dipWave = sin(uTime * 0.62 + signHash * 31.0);
    float ballastDip = signHash > 0.92
      ? mix(0.28, 1.0, smoothstep(-0.88, -0.74, dipWave))
      : 1.0;
    float emissiveAmt = vFlags.x * steadyHum * ballastDip * (1.0 + uWeatherNight * 1.15);
    vec3 satEmissive = baseColor * clamp(emissiveAmt, 0.85, 1.65);
    litColor = mix(litColor, satEmissive, clamp(emissiveAmt * 0.52, 0.0, 0.86));
    emissiveColor += baseColor * min(emissiveAmt, 1.85);
  }

  float fogVis = fogMasks.x * mix(0.25, 1.0, fogMasks.y);
  vec3 outGlow = emissiveColor * fogVis;
  litColor = mix(litColor, outGlow, clamp(vFlags.x * 0.35, 0.0, 0.45) * fogVis);
  vec3 cloudEmissive = vec3(0.0);
  vec3 fogCloudCol = fogMasks.x < 0.999 ? sampleFogCloud(vWorldPos, cloudEmissive) : vec3(0.0);
  litColor = mix(fogCloudCol, litColor, fogMasks.x);
  outGlow += cloudEmissive * (1.0 - fogMasks.x);

  float maxLit = max(1.0, max(litColor.r, max(litColor.g, litColor.b)));
  litColor /= maxLit;
  float maxGlow = max(1.0, max(outGlow.r, max(outGlow.g, outGlow.b)));
  outGlow /= maxGlow;

  vec3 viewN = normalize(vViewNormal);
  float linDepth = clamp(length(vViewPos) / 160.0, 0.0, 1.0);
  float fogIdFade = smoothstep(0.04, 0.25, fogMasks.x);

  outColor = vec4(litColor, 1.0);
  outNormalDepthId = vec4(viewN.xy * 0.5 + 0.5, linDepth, vObjectId * fogIdFade);
  outEmissive = vec4(outGlow, 0.0);
}
`;

export const CRYSTAL_INSTANCED_VS = /* glsl */ `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec3 aColor;
layout(location = 4) in vec3 aFlags;
layout(location = 5) in vec4 iPosScale;     // wx, wy, wz, scale
layout(location = 6) in vec4 iRotPhaseType; // yaw, phase, type (0=viridian, 1=voltaic, 2 or 3=starfire), objectId

uniform mat4 uViewProj;
uniform mat4 uView;
uniform float uTime;

out vec3 vWorldPos;
out vec3 vWorldNormal;
out vec3 vViewPos;
out vec3 vViewNormal;
out vec3 vColor;
out vec3 vFlags;
out float vPhase;
out float vType;
out float vObjectId;
out float vLocalY;

void main() {
  float yaw = iRotPhaseType.x;
  float c = cos(yaw);
  float s = sin(yaw);

  float isStarfire = step(1.5, iRotPhaseType.z);
  float starShimmer = 1.0 + isStarfire * (0.045 * sin(uTime * 4.4 + iRotPhaseType.y * 6.283 + aPos.y * 2.8));
  vec3 scaledPos = aPos * (iPosScale.w * starShimmer);
  vec3 rotPos = vec3(scaledPos.x * c - scaledPos.z * s, scaledPos.y, scaledPos.x * s + scaledPos.z * c);
  vec3 worldPos = rotPos + iPosScale.xyz;

  vec3 rotN = vec3(aNormal.x * c - aNormal.z * s, aNormal.y, aNormal.x * s + aNormal.z * c);
  vec3 worldN = normalize(rotN);
  vec4 viewPos = uView * vec4(worldPos, 1.0);

  vWorldPos = worldPos;
  vWorldNormal = worldN;
  vViewPos = viewPos.xyz;
  vViewNormal = normalize(mat3(uView) * worldN);
  vColor = aColor;
  vFlags = aFlags;
  vPhase = iRotPhaseType.y;
  vType = iRotPhaseType.z;
  vObjectId = iRotPhaseType.w;
  vLocalY = aPos.y;

  gl_Position = uViewProj * vec4(worldPos, 1.0);
}
`;

export const CRYSTAL_INSTANCED_FS = /* glsl */ `#version 300 es
precision highp float;

in vec3 vWorldPos;
in vec3 vWorldNormal;
in vec3 vViewPos;
in vec3 vViewNormal;
in vec3 vColor;
in vec3 vFlags;
in float vPhase;
in float vType;
in float vObjectId;
in float vLocalY;

${COMMON_LIGHTING_GLSL}

layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outNormalDepthId;
layout(location = 2) out vec4 outEmissive;

void main() {
  vec2 fogMasks = sampleFogMasks(vWorldPos);
  if (fogMasks.x < 0.008) discard;
  float fogIdFade = smoothstep(0.04, 0.25, fogMasks.x);

  vec3 N = normalize(vWorldNormal);
  vec3 L = normalize(uSunDir);
  vec3 V = normalize(-vViewPos);
  vec3 viewN = normalize(vViewNormal);
  float linDepth = clamp(length(vViewPos) / 160.0, 0.0, 1.0);

  // Host rock slabs (vFlags.x < 0.1): varied earthy geological strata, flush with ground (no pedestal coaster outline)
  if (vFlags.x < 0.1) {
    float toneSeed = fract(vPhase * 0.6180339);
    vec3 rockTint = mix(vec3(0.92, 0.88, 0.84), vec3(1.10, 1.02, 0.94), toneSeed);
    vec2 baseFog;
    vec3 baseLit = computeComicLighting(clamp(vColor * rockTint, 0.0, 1.0), vWorldPos, N, vViewPos, vFlags.y, baseFog);
    vec3 rockCloudEmissive = vec3(0.0);
    vec3 rockCloudCol = baseFog.x < 0.999 ? sampleFogCloud(vWorldPos, rockCloudEmissive) : vec3(0.0);
    baseLit = mix(rockCloudCol, baseLit, baseFog.x);
    float edgeId = (vLocalY > 0.36 ? vObjectId : 0.0) * fogIdFade;
    outColor = vec4(clamp(baseLit, 0.0, 1.0), 1.0);
    outNormalDepthId = vec4(viewN.xy * 0.5 + 0.5, linDepth, edgeId);
    outEmissive = vec4(rockCloudEmissive * (1.0 - baseFog.x), 0.0);
    return;
  }

  // Luminous Viridian, Voltaic & Starfire (variant == 3) Vitrix crystal spires (vFlags.x >= 0.1)
  float oreSeed = fract(vPhase * 0.754877 + vWorldPos.x * 0.03 + vWorldPos.z * 0.02);
  vec3 stdDeep = vec3(0.10, 0.62, 0.34);
  vec3 stdBright = vec3(0.26, 0.92, 0.44);
  vec3 stdChartreuse = vec3(0.56, 0.98, 0.30);
  vec3 stdMid = oreSeed < 0.5
    ? mix(stdDeep, stdBright, oreSeed * 2.0)
    : mix(stdBright, stdChartreuse, (oreSeed - 0.5) * 2.0);
  vec3 stdCore = vec3(0.74, 1.0, 0.42);

  vec3 volDeep = vec3(0.10, 0.76, 0.96);
  vec3 volBright = vec3(0.28, 0.96, 1.0);
  vec3 volMid = mix(volDeep, volBright, oreSeed);
  vec3 volCore = vec3(0.80, 1.0, 1.0);

  // Starfire Vitrix: radiant white-gold / neon-magenta faceted crystalline palette
  vec3 starMagenta = vec3(0.96, 0.18, 0.68);
  vec3 starGold = vec3(1.00, 0.84, 0.34);
  vec3 starMid = mix(starMagenta, starGold, oreSeed * 0.75 + 0.12);
  vec3 starCore = vec3(1.00, 0.97, 0.88);

  float isStarfire = step(1.5, vType);
  float isVoltaic = step(0.5, vType) * (1.0 - isStarfire);
  vec3 midCol  = mix(mix(stdMid,  volMid,  isVoltaic), starMid,  isStarfire);
  vec3 coreCol = mix(mix(stdCore, volCore, isVoltaic), starCore, isStarfire);

  float hGrad = clamp(vLocalY * 0.85, 0.0, 1.0);
  float ndotl = dot(N, L) * 0.5 + 0.5;
  float facetLight = ndotl * 0.65 + hGrad * 0.35;

  float stepMid  = smoothstep(0.34, 0.44, facetLight);
  float stepHigh = smoothstep(0.66, 0.76, facetLight);

  vec3 shardCol = mix(midCol * 0.56, midCol, stepMid);
  shardCol = mix(shardCol, coreCol, stepHigh * 0.72);

  float rim = pow(clamp(1.0 - abs(dot(viewN, V)), 0.0, 1.0), 2.4);
  shardCol = mix(shardCol, coreCol, rim * (0.28 + isStarfire * 0.22));

  float starShimmer = 0.5 + 0.5 * sin(uTime * 5.2 + vPhase * 6.283 + dot(N, vec3(3.1, 4.7, 2.3)));
  shardCol = mix(shardCol, starCore, isStarfire * starShimmer * 0.34);

  float pulse = mix(0.88 + 0.12 * sin(uTime * 2.0 + vPhase), 0.92 + 0.22 * sin(uTime * 4.2 + vPhase * 6.283), isStarfire);

  float fogFloor = mix(0.50, 1.0, fogMasks.y);
  vec3 mistShard = applyAtmosphericHaze(shardCol * fogFloor, vViewPos);
  vec3 cloudEmissive = vec3(0.0);
  vec3 fogCloudCol = fogMasks.x < 0.999 ? sampleFogCloud(vWorldPos, cloudEmissive) : vec3(0.0);
  vec3 litColor = mix(fogCloudCol, mistShard, fogMasks.x);

  float glowStrength = mix(mix(0.76, 1.08, isVoltaic), 1.38, isStarfire);
  vec3 glow = mix(midCol * 0.42, coreCol * 0.82, stepHigh * 0.6 + rim * 0.4) * glowStrength * pulse * fogMasks.x * fogFloor;
  glow += cloudEmissive * (1.0 - fogMasks.x);

  float maxLit = max(1.0, max(litColor.r, max(litColor.g, litColor.b)));
  litColor /= maxLit;
  float maxGlow = max(1.0, max(glow.r, max(glow.g, glow.b)));
  glow /= maxGlow;

  outColor = vec4(litColor, 1.0);
  outNormalDepthId = vec4(viewN.xy * 0.5 + 0.5, linDepth, vObjectId * fogIdFade);
  outEmissive = vec4(glow, 0.0);
}
`;

export const FULLSCREEN_VS = /* glsl */ `#version 300 es
precision highp float;

layout(location = 0) in vec2 aPos;
out vec2 vUv;

void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

export const BLOOM_BLUR_FS = /* glsl */ `#version 300 es
precision highp float;

in vec2 vUv;

uniform sampler2D uTex;
uniform vec2 uTexelSize;
uniform vec2 uDirection;

out vec4 outColor;

void main() {
  vec2 stepUv = uDirection * uTexelSize;
  vec3 sum = texture(uTex, vUv).rgb * 0.227027;
  sum += texture(uTex, vUv + stepUv * 1.384615).rgb * 0.316216;
  sum += texture(uTex, vUv - stepUv * 1.384615).rgb * 0.316216;
  sum += texture(uTex, vUv + stepUv * 3.230769).rgb * 0.070270;
  sum += texture(uTex, vUv - stepUv * 3.230769).rgb * 0.070270;
  outColor = vec4(sum, 1.0);
}
`;

export const RT_GI_FS = /* glsl */ `#version 300 es
precision highp float;

in vec2 vUv;

uniform sampler2D uColorTex;
uniform sampler2D uNormalDepthIdTex;
uniform sampler2D uEmissiveTex;
uniform vec2 uResolution;
uniform float uTime;
uniform float uWeatherNight;
uniform float uWeatherWetness;
uniform float uWeatherSnow;

out vec4 outColor;

vec3 decodeViewNormal(vec2 enc) {
  vec2 xy = enc * 2.0 - 1.0;
  float z = sqrt(max(0.0, 1.0 - dot(xy, xy)));
  return normalize(vec3(xy, z));
}

float ignHash(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}

void main() {
  vec4 centerG = texture(uNormalDepthIdTex, vUv);
  float centerD = centerG.z;
  float centerId = centerG.w;
  if (centerD > 0.985) {
    outColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }

  vec3 viewN = decodeViewNormal(centerG.xy);
  float isTerrain = 1.0 - step(0.002, centerId);
  float surfaceReflect = texture(uEmissiveTex, vUv).a;
  vec2 invRes = 1.0 / max(uResolution, vec2(1.0));
  float baseAngle = ignHash(floor(gl_FragCoord.xy)) * 6.2831853;

  // 8 golden-angle screen-space rays x 5 depth-aware steps -> localized indirect neon bounce GI
  vec3 giAccum = vec3(0.0);
  float weightSum = 0.0;
  float radiusPx = mix(52.0, 20.0, smoothstep(0.08, 0.62, centerD));

  for (int r = 0; r < 8; r++) {
    float ang = baseAngle + float(r) * 2.3999632;
    vec2 dir = vec2(cos(ang), sin(ang));
    for (int s = 1; s <= 5; s++) {
      float t = (float(s) - 0.35) / 5.0;
      float distPx = t * t * radiusPx + 4.0;
      vec2 sUv = vUv + dir * (distPx * invRes);
      if (sUv.x < 0.002 || sUv.x > 0.998 || sUv.y < 0.002 || sUv.y > 0.998) continue;

      vec4 sg = texture(uNormalDepthIdTex, sUv);
      float sDepth = sg.z;
      float dDelta = sDepth - centerD;
      // Depth-aware occlusion weighting: reject far background sky/chasm bleed
      float depthWeight = exp(-abs(dDelta) * 26.0);
      float elevBias = dDelta < 0.01 ? 1.15 : 0.72;
      float falloff = 1.0 / (1.0 + t * t * 3.8);

      vec3 sEmissive = texture(uEmissiveTex, sUv).rgb;
      vec3 sAlbedo = texture(uColorTex, sUv).rgb;
      vec3 bounce = sEmissive * 1.10 + sAlbedo * 0.025;

      float w = depthWeight * elevBias * falloff;
      giAccum += bounce * w;
      weightSum += w;
    }
  }

  vec3 indirectGI = giAccum / max(weightSum, 7.5);
  vec3 centerAlbedo = texture(uColorTex, vUv).rgb;
  indirectGI *= mix(vec3(0.30), centerAlbedo * 1.25, 0.62);

  // Localized emissive-only puddle shimmer (no solid mirror reflections on dry asphalt/concrete)
  vec3 ssrAccum = vec3(0.0);
  if (isTerrain > 0.5 && surfaceReflect > 0.04 && viewN.y > 0.25) {
    vec2 ssrDir = normalize(vec2(viewN.x * 0.42, 0.85));
    for (int k = 1; k <= 5; k++) {
      float kt = float(k) / 5.0;
      float jitter = (ignHash(floor(gl_FragCoord.xy) + vec2(float(k) * 7.3, float(k) * 13.7)) - 0.5) * 3.5;
      vec2 rUv = vUv + ssrDir * ((6.0 + kt * 26.0 + jitter) * invRes);
      if (rUv.x < 0.002 || rUv.x > 0.998 || rUv.y < 0.002 || rUv.y > 0.998) continue;
      vec4 rg = texture(uNormalDepthIdTex, rUv);
      if (rg.w > 0.002 && rg.z <= centerD + 0.045) {
        vec3 rEmit = texture(uEmissiveTex, rUv).rgb;
        float rw = (1.0 - kt * 0.72) * exp(-abs(rg.z - centerD) * 18.0);
        ssrAccum += rEmit * rw;
      }
    }
    ssrAccum = (ssrAccum / 3.8) * surfaceReflect * (0.28 + uWeatherNight * 0.26) * (1.0 - uWeatherSnow * 0.85);
  }

  vec3 totalRT = (indirectGI * mix(0.62, 1.12, uWeatherNight) + ssrAccum) * 0.5;
  outColor = vec4(clamp(totalRT, 0.0, 1.0), 1.0);
}
`;

export const RT_BLUR_FS = /* glsl */ `#version 300 es
precision highp float;

in vec2 vUv;

uniform sampler2D uTex;
uniform sampler2D uNormalDepthIdTex;
uniform vec2 uTexelSize;
uniform vec2 uDirection;

out vec4 outColor;

void main() {
  vec4 c0 = texture(uNormalDepthIdTex, vUv);
  float d0 = c0.z;
  float id0 = c0.w;
  float weights[3];
  weights[0] = 0.32;
  weights[1] = 0.24;
  weights[2] = 0.10;

  vec3 accum = texture(uTex, vUv).rgb * weights[0];
  float wSum = weights[0];
  vec2 stepUv = uTexelSize * uDirection * 1.5;

  for (int i = 1; i <= 2; i++) {
    float fi = float(i);
    for (int s = -1; s <= 1; s += 2) {
      vec2 suv = clamp(vUv + stepUv * (fi * float(s)), 0.002, 0.998);
      vec4 cs = texture(uNormalDepthIdTex, suv);
      float sameSurface = 1.0 - step(0.002, abs(cs.w - id0)) * 0.65;
      float depthProx = exp(-abs(cs.z - d0) * 38.0);
      float w = weights[i] * sameSurface * depthProx;
      accum += texture(uTex, suv).rgb * w;
      wSum += w;
    }
  }

  outColor = vec4(accum / max(wSum, 0.001), 1.0);
}
`;

export const COMPOSITE_FS = /* glsl */ `#version 300 es
precision highp float;

in vec2 vUv;

uniform sampler2D uColorTex;
uniform sampler2D uNormalDepthIdTex;
uniform sampler2D uBloomTex;
uniform sampler2D uEmissiveTex;
uniform sampler2D uRayTraceTex;
uniform vec2 uResolution;
uniform vec3 uInkColor;
uniform float uBloomStrength;
uniform float uOutlineStrength;
uniform float uWeatherLightning;
uniform float uRayTraceStrength;
uniform float uWeatherNight;
uniform float uDisasterReentry;
uniform float uIonStorm;

out vec4 outColor;

vec3 decodeNormal(vec2 enc) {
  vec2 xy = enc * 2.0 - 1.0;
  float z = sqrt(max(0.0, 1.0 - dot(xy, xy)));
  return vec3(xy, z);
}

void main() {
  vec3 baseColor = texture(uColorTex, vUv).rgb;
  vec4 center = texture(uNormalDepthIdTex, vUv);
  float centerDepth = center.z;
  float centerId = center.w;

  // Responsive 1.0-1.25px Sobel ink line thickness: crisp foreground silhouettes, clean distant detail
  float resScale = clamp(min(uResolution.x, uResolution.y) / 900.0, 1.0, 1.25);
  float depthThick = mix(1.22, 1.0, smoothstep(0.18, 0.58, centerDepth));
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

  // Terrain noise suppression: objectId == 0.0 keeps smooth ground & curved banks free of tile staircases
  float isTerrain = 1.0 - step(0.002, centerId);
  float depthThreshLow = mix(0.011, 0.042, isTerrain);
  float depthThreshHigh = mix(0.030, 0.095, isTerrain);
  float normalThreshLow = mix(0.38, 1.48, isTerrain);
  float normalThreshHigh = mix(0.88, 2.35, isTerrain);

  float relDepthEdge = smoothstep(depthThreshLow, depthThreshHigh, depthGrad / max(centerDepth, 0.05));
  float normalEdge = smoothstep(normalThreshLow, normalThreshHigh, normalGrad);

  float distFade = smoothstep(0.96, 0.48, centerDepth);
  float edge = max(idEdge, max(relDepthEdge, normalEdge) * distFade);
  edge = clamp(edge, 0.0, 0.94) * uOutlineStrength;

  vec3 inked = mix(baseColor, uInkColor, edge);

  // Selective bloom + Screen-Space Ray-Traced Neon GI & Reflections over inked cel scene
  vec3 bloom = texture(uBloomTex, vUv).rgb * uBloomStrength;
  vec3 sharpEmissive = texture(uEmissiveTex, vUv).rgb * 0.24;
  vec3 finalCol = inked + (bloom + sharpEmissive) * mix(1.0, 0.45, edge);
  if (uRayTraceStrength > 0.01) {
    vec3 rtSample = texture(uRayTraceTex, vUv).rgb * 2.0;
    float giBoost = uRayTraceStrength * mix(0.42, 0.76, uWeatherNight) * mix(1.0, 0.28, edge);
    finalCol += rtSample * giBoost;
    finalCol = finalCol / (vec3(1.0) + max(vec3(0.0), finalCol - vec3(0.85)) * 0.35);
  }
  if (uWeatherLightning > 0.01) {
    finalCol += vec3(0.75, 0.85, 1.0) * (uWeatherLightning * 0.14);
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
  finalCol *= mix(vec3(1.0), vec3(1.015, 1.004, 0.982), smoothstep(0.25, 0.85, dot(finalCol, vec3(0.333))));

  // Subtle comic vignette
  vec2 vigUv = vUv * 2.0 - 1.0;
  float vig = dot(vigUv * vec2(0.88, 1.0), vigUv * vec2(0.88, 1.0));
  float vigMask = smoothstep(0.55, 1.65, vig) * 0.20;
  finalCol = mix(finalCol, uInkColor, vigMask);

  outColor = vec4(clamp(finalCol, 0.0, 1.0), 1.0);
}
`;

export const FX_OVERLAY_VS = /* glsl */ `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec3 aColor;
layout(location = 4) in vec3 aFlags; // x: emissiveBoost, y: alpha, z: mode

uniform mat4 uViewProj;
uniform mat4 uView;

out vec2 vUv;
out vec3 vColor;
out vec3 vFlags;
out float vLinearDepth;
out float vSkipDepth;
out vec2 vRadarParam;

void main() {
  vec4 worldPos = vec4(aPos, 1.0);
  vec4 viewPos = uView * worldPos;
  vUv = aUv;
  vColor = aColor;
  vFlags = aFlags;
  vLinearDepth = clamp(length(viewPos.xyz) / 160.0, 0.0, 1.0);
  vSkipDepth = aNormal.x;
  vRadarParam = aNormal.yz;
  gl_Position = uViewProj * worldPos;
}
`;

export const FX_OVERLAY_FS = /* glsl */ `#version 300 es
precision highp float;

in vec2 vUv;
in vec3 vColor;
in vec3 vFlags;
in float vLinearDepth;
in float vSkipDepth;
in vec2 vRadarParam;

uniform sampler2D uDepthTex;
uniform vec2 uResolution;
uniform vec3 uInkColor;
uniform float uTime;

out vec4 outColor;

void main() {
  if (vSkipDepth < 0.5) {
    vec2 screenUv = gl_FragCoord.xy / uResolution;
    float sceneDepth = texture(uDepthTex, screenUv).z;
    if (vLinearDepth > sceneDepth + 0.0045) {
      discard;
    }
  }

  float emissive = vFlags.x;
  float alpha = vFlags.y;
  float mode = vFlags.z;
  vec3 col = vColor * (1.0 + emissive * 0.65);

  if (mode > 0.5 && mode < 1.5) {
    // Mode 1: soft radial glow / spark / blast core
    float d = length(vUv - vec2(0.5)) * 2.0;
    float mask = smoothstep(1.0, 0.15, d);
    alpha *= mask;
  } else if (mode >= 1.5 && mode < 2.5) {
    // Mode 2: inked comic smoke / spore puff
    float d = length(vUv - vec2(0.5)) * 2.0;
    if (d > 1.0) discard;
    float inkBorder = smoothstep(0.76, 0.90, d);
    col = mix(col, uInkColor, inkBorder);
    alpha *= smoothstep(1.0, 0.88, d);
  } else if (mode >= 2.5 && mode < 3.5) {
    // Mode 3: sharp ring / ripple / target reticle
    float d = length(vUv - vec2(0.5)) * 2.0;
    float ring = smoothstep(0.68, 0.78, d) * (1.0 - smoothstep(0.90, 1.0, d));
    alpha *= ring;
  } else if (mode >= 3.5 && mode < 4.5) {
    // Mode 4: placement footprint tile cell (border + diagonal hatch fill)
    vec2 edge = min(vUv, 1.0 - vUv);
    float border = 1.0 - smoothstep(0.05, 0.11, min(edge.x, edge.y));
    float stripe = step(0.5, fract((vUv.x + vUv.y) * 3.0));
    alpha *= mix(0.22 + stripe * 0.16, 0.92, border);
  } else if (mode >= 4.5 && mode < 5.5) {
    // Mode 5: crisp comic ground drop-shadow oval (hovering gunship)
    float d = length(vUv - vec2(0.5)) * 2.0;
    if (d > 1.0) discard;
    alpha *= smoothstep(1.0, 0.68, d);
  } else if (mode >= 5.5 && mode < 6.5) {
    // Mode 6: vertical orbital beam column (catalyst_beam)
    float horiz = 1.0 - smoothstep(0.05, 1.0, abs(vUv.x - 0.5) * 2.0);
    float vertFade = smoothstep(0.0, 0.08, vUv.y) * (1.0 - smoothstep(0.72, 1.0, vUv.y));
    alpha *= horiz * vertFade;
  } else if (mode >= 6.5 && mode < 7.5) {
    // Mode 7: military sci-fi tactical phosphor radar disc
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    if (r > 1.0) discard;

    float ang = atan(p.y, p.x); // 0=+X (East), +PI/2=+Z (South), increasing rotates clockwise
    float sweepSpeed = max(0.2, vRadarParam.x);
    float sweepAngle = uTime * sweepSpeed + vRadarParam.y;
    float delta = mod(sweepAngle - ang, 6.2831853);

    // Subtle phosphor disc scope tint + polar scanline shimmer
    float baseFill = (0.065 + 0.035 * (1.0 - r)) * (1.0 - smoothstep(0.95, 1.0, r));
    float scanline = 0.92 + 0.08 * sin(r * 92.0 - uTime * 3.2);

    // True single-radius rotating scan beam (0 -> R) + ~72 deg exponential phosphor afterglow wedge
    float beamWidth = mix(0.055, 0.017, clamp(r, 0.0, 1.0));
    float rayDist = min(delta, 6.2831853 - delta);
    float leadingRay = (1.0 - smoothstep(0.0, beamWidth, rayDist))
      * smoothstep(0.035, 0.075, r)
      * (1.0 - smoothstep(0.955, 0.985, r));
    float wedgeMask = exp(-delta * 3.15)
      * (1.0 - smoothstep(1.12, 1.30, delta))
      * smoothstep(0.035, 0.085, r)
      * (1.0 - smoothstep(0.952, 0.982, r));

    // Concentric range rings at r = 0.33, 0.66 (dashed) and 0.96 (solid outer perimeter)
    float outerRing = smoothstep(0.944, 0.955, r) * (1.0 - smoothstep(0.968, 0.982, r));
    float midDash = mix(0.28, 1.0, smoothstep(0.22, 0.32, fract(ang * 16.0 / 6.2831853)));
    float midRing = smoothstep(0.649, 0.656, r) * (1.0 - smoothstep(0.666, 0.674, r)) * midDash;
    float innerDash = mix(0.25, 1.0, smoothstep(0.24, 0.34, fract(ang * 8.0 / 6.2831853)));
    float innerRing = smoothstep(0.319, 0.326, r) * (1.0 - smoothstep(0.336, 0.344, r)) * innerDash;

    // Compass perimeter degree ticks (15 deg short ticks + 45 deg tall cardinal/intercardinal ticks)
    float tick15Phase = abs(fract(ang * 24.0 / 6.2831853 + 0.5) - 0.5);
    float tick15 = (1.0 - smoothstep(0.04, 0.085, tick15Phase))
      * smoothstep(0.912, 0.920, r) * (1.0 - smoothstep(0.958, 0.966, r));
    float tick45Phase = abs(fract(ang * 8.0 / 6.2831853 + 0.5) - 0.5);
    float tick45 = (1.0 - smoothstep(0.024, 0.052, tick45Phase))
      * smoothstep(0.865, 0.876, r) * (1.0 - smoothstep(0.962, 0.974, r));
    float ticks = max(tick15 * 0.65, tick45);

    // Ultra-thin tactical crosshair (+) with center aperture gap + center lock diamond & dot
    float crossX = (1.0 - smoothstep(0.0035, 0.010, abs(p.y)))
      * smoothstep(0.085, 0.11, abs(p.x)) * (1.0 - smoothstep(0.935, 0.96, r));
    float crossY = (1.0 - smoothstep(0.0035, 0.010, abs(p.x)))
      * smoothstep(0.085, 0.11, abs(p.y)) * (1.0 - smoothstep(0.935, 0.96, r));
    float crosshair = max(crossX, crossY) * 0.36;
    float manh = abs(p.x) + abs(p.y);
    float centerDiamond = (1.0 - smoothstep(0.044, 0.056, manh)) * smoothstep(0.025, 0.036, manh);
    float centerDot = 1.0 - smoothstep(0.012, 0.022, r);

    // Gentle expanding sonar ping wave
    float pingR = fract(uTime * 0.36 + vRadarParam.y * 0.15915);
    float pingRing = smoothstep(pingR - 0.026, pingR - 0.005, r)
      * (1.0 - smoothstep(pingR + 0.004, pingR + 0.022, r))
      * (1.0 - pingR) * 0.52;

    float lines = clamp(
      outerRing * 0.95 + midRing * 0.58 + innerRing * 0.52 + ticks * 0.88
      + crosshair + centerDiamond * 0.85 + centerDot + pingRing,
      0.0, 1.0
    );
    float phosphorBoost = 1.0 + wedgeMask * 0.68;
    float discAlpha = clamp(baseFill + wedgeMask * 0.48 + lines * 0.82 * phosphorBoost + leadingRay * 0.98, 0.0, 0.98);
    vec3 phosphorWhite = vec3(0.84, 0.99, 1.0);
    vec3 radarCol = mix(
      vColor * 0.88,
      phosphorWhite,
      clamp(leadingRay * 0.92 + centerDot * 0.85 + outerRing * 0.32 + wedgeMask * 0.34, 0.0, 1.0)
    );
    col = radarCol * scanline * (1.0 + emissive * 0.35 + leadingRay * 0.45);
    alpha *= discAlpha;
  } else if (mode >= 7.5 && mode < 8.5) {
    // Mode 8: Salvage Relay — 4 industrial corner capture brackets (L-chevrons, no circle)
    vec2 p = vUv * 2.0 - 1.0;
    vec2 q = abs(p);
    float prog = clamp(vRadarParam.x, 0.0, 1.0);
    float owned = vRadarParam.y;
    float pulse = sin(uTime * 3.2) * (owned > 0.5 ? 0.012 : 0.032);
    float inset = mix(0.84, 0.77, prog) + pulse;
    float armLen = 0.34;
    float thick = 0.048;

    float hSeg = (1.0 - smoothstep(thick - 0.015, thick + 0.015, abs(q.y - inset)))
      * smoothstep(inset - armLen - 0.02, inset - armLen + 0.02, q.x)
      * (1.0 - smoothstep(inset + thick * 0.7, inset + thick * 1.4, q.x));
    float vSeg = (1.0 - smoothstep(thick - 0.015, thick + 0.015, abs(q.x - inset)))
      * smoothstep(inset - armLen - 0.02, inset - armLen + 0.02, q.y)
      * (1.0 - smoothstep(inset + thick * 0.7, inset + thick * 1.4, q.y));
    float brackets = clamp(max(hSeg, vSeg), 0.0, 1.0);

    // Corner inner anchor studs
    float cornerDist = length(q - vec2(inset - 0.09, inset - 0.09));
    float cornerDots = 1.0 - smoothstep(0.032, 0.056, cornerDist);

    // Capture progress inner square perimeter bar (clockwise fill while contesting/capturing)
    float progBar = 0.0;
    if (prog > 0.005 && owned < 0.5) {
      float sq = max(q.x, q.y);
      float barBand = (1.0 - smoothstep(0.018, 0.036, abs(sq - 0.56)));
      float angFrac = fract((atan(p.y, p.x) + 3.14159265) / 6.2831853);
      float barSweep = step(angFrac, prog);
      progBar = barBand * barSweep * 0.85;
    }

    float padGlow = exp(-max(0.0, max(q.x, q.y) - (inset - 0.14)) * 9.0) * 0.12;
    float shape = clamp(brackets * 0.96 + cornerDots * 0.9 + progBar + padGlow, 0.0, 1.0);
    col = mix(col, vec3(1.0, 0.98, 0.86), clamp(cornerDots * 0.55 + progBar * 0.35, 0.0, 0.8));
    alpha *= shape;
  } else if (mode >= 8.5 && mode < 9.5) {
    // Mode 9: Singularity Relic — rotating diamond energy sigil & counter-rotating crystal frame
    vec2 p = vUv * 2.0 - 1.0;
    float carried = vRadarParam.x;
    float seed = vRadarParam.y;
    float rot1 = uTime * (carried > 0.5 ? 1.55 : 0.72) + seed;
    float c1 = cos(rot1), s1 = sin(rot1);
    vec2 p1 = vec2(p.x * c1 - p.y * s1, p.x * s1 + p.y * c1);
    float d1 = abs(p1.x) + abs(p1.y);
    float outerDiamond = (1.0 - smoothstep(0.022, 0.052, abs(d1 - 0.78))) * 0.95;

    // 4 crystal tip flares at diamond vertices
    float tipDist = min(
      min(length(p1 - vec2(0.78, 0.0)), length(p1 - vec2(-0.78, 0.0))),
      min(length(p1 - vec2(0.0, 0.78)), length(p1 - vec2(0.0, -0.78)))
    );
    float tips = 1.0 - smoothstep(0.035, 0.11, tipDist);

    // Counter-rotating inner crystal rhombus
    float rot2 = -uTime * 1.05 + 0.785398 + seed * 0.5;
    float c2 = cos(rot2), s2 = sin(rot2);
    vec2 p2 = vec2(p.x * c2 - p.y * s2, p.x * s2 + p.y * c2);
    float d2 = abs(p2.x) + abs(p2.y);
    float innerDiamond = (1.0 - smoothstep(0.018, 0.044, abs(d2 - 0.48))) * 0.82;

    float coreGlow = exp(-d1 * 3.8) * 0.24;
    float shape = clamp(outerDiamond + innerDiamond + tips * 0.92 + coreGlow, 0.0, 1.0);
    col = mix(col, vec3(0.86, 0.99, 1.0), clamp(tips * 0.65 + innerDiamond * 0.35, 0.0, 0.85));
    alpha *= shape;
  } else if (mode >= 9.5 && mode < 10.5) {
    // Mode 10: Supply Cache / Drop-Pod — 4 inward diagonal drop-zone chevrons
    vec2 p = vUv * 2.0 - 1.0;
    float falling = vRadarParam.x;
    float seed = vRadarParam.y;
    vec2 q = abs(p);
    vec2 d45 = vec2(q.x + q.y, abs(q.x - q.y)) * 0.70710678;
    float bob = sin(uTime * (falling > 0.5 ? 8.5 : 3.2) + seed) * 0.055;
    float apex = 0.78 - bob;
    float chev = (1.0 - smoothstep(0.025, 0.055, abs((d45.x + d45.y * 0.95) - apex)))
      * (1.0 - smoothstep(0.18, 0.24, d45.y));

    float crossH = (1.0 - smoothstep(0.018, 0.036, abs(p.y))) * (1.0 - smoothstep(0.12, 0.16, abs(p.x)));
    float crossV = (1.0 - smoothstep(0.018, 0.036, abs(p.x))) * (1.0 - smoothstep(0.12, 0.16, abs(p.y)));
    float centerCross = max(crossH, crossV) * 0.75;
    float pad = exp(-length(p) * 3.8) * 0.16;

    float shape = clamp(chev * 0.95 + centerCross + pad, 0.0, 1.0);
    col = mix(col, vec3(0.96, 1.0, 0.92), centerCross * 0.55);
    alpha *= shape;
  } else if (mode >= 10.5 && mode < 11.5) {
    // Mode 11: Guarded Corporate Vault — armored hexagonal security perimeter
    vec2 p = vUv * 2.0 - 1.0;
    float locked = vRadarParam.x;
    float seed = vRadarParam.y;
    float rot = uTime * (locked > 0.5 ? 0.22 : 0.48) + seed;
    float cr = cos(rot), sr = sin(rot);
    vec2 rp = vec2(p.x * cr - p.y * sr, p.x * sr + p.y * cr);
    vec2 q = abs(rp);
    float hexD = max(q.x * 0.8660254 + q.y * 0.5, q.y);

    float ang = atan(rp.y, rp.x);
    float sec6 = fract(ang * 3.0 / 3.14159265 + 0.5);
    float shape = 0.0;
    if (locked > 0.5) {
      float segMask = smoothstep(0.08, 0.14, abs(sec6 - 0.5));
      float outerWall = (1.0 - smoothstep(0.022, 0.052, abs(hexD - 0.79))) * segMask;
      float innerWall = (1.0 - smoothstep(0.015, 0.036, abs(hexD - 0.63))) * (0.45 + 0.55 * segMask);
      float scan = 0.5 + 0.5 * sin((rp.x + rp.y) * 18.0 - uTime * 4.5);
      float fill = (1.0 - smoothstep(0.62, 0.78, hexD)) * (0.08 + 0.10 * scan);
      shape = clamp(outerWall * 0.98 + innerWall * 0.72 + fill, 0.0, 1.0);
    } else {
      float openCorner = 1.0 - smoothstep(0.16, 0.22, abs(sec6 - 0.5));
      float hexEdges = (1.0 - smoothstep(0.022, 0.052, abs(hexD - 0.76))) * openCorner;
      float innerPulse = (1.0 - smoothstep(0.016, 0.038, abs(hexD - 0.52))) * (0.55 + 0.35 * sin(uTime * 4.0));
      shape = clamp(hexEdges + innerPulse * 0.68, 0.0, 1.0);
    }
    col = mix(col, vec3(1.0, 0.94, 0.82), clamp(shape * 0.25, 0.0, 0.4));
    alpha *= shape;
  } else if (mode >= 11.5 && mode < 12.5) {
    // Mode 12: Tech Landmark — rotating 3-node holographic triad
    vec2 p = vUv * 2.0 - 1.0;
    float owned = vRadarParam.x;
    float seed = vRadarParam.y;
    float rot = uTime * (owned > 0.5 ? 0.55 : 0.34) + seed;
    float cr = cos(rot), sr = sin(rot);
    vec2 rp = vec2(p.x * cr - p.y * sr, p.x * sr + p.y * cr);

    // Equilateral triangle SDF around origin (height = 1.247, circumradius = 0.831)
    const float k = 1.7320508;
    vec2 tp = rp;
    tp.x = abs(tp.x) - 0.72;
    tp.y = tp.y + 0.4157;
    if (tp.x + k * tp.y > 0.0) tp = vec2(tp.x - k * tp.y, -k * tp.x - tp.y) * 0.5;
    tp.x -= clamp(tp.x, -1.44, 0.0);
    float triDist = -length(tp) * sign(tp.y);
    float outerTri = 1.0 - smoothstep(0.020, 0.048, abs(triDist));

    // Inverted inner triad edge trace
    vec2 ip = -rp * 1.9;
    ip.x = abs(ip.x) - 0.72;
    ip.y = ip.y + 0.4157;
    if (ip.x + k * ip.y > 0.0) ip = vec2(ip.x - k * ip.y, -k * ip.x - ip.y) * 0.5;
    ip.x -= clamp(ip.x, -1.44, 0.0);
    float innerTriDist = (-length(ip) * sign(ip.y)) / 1.9;
    float innerTri = (1.0 - smoothstep(0.015, 0.036, abs(innerTriDist))) * 0.62;

    // 3 vertex node beacons
    float nodeD = min(
      length(rp - vec2(0.0, 0.831)),
      min(length(rp - vec2(0.72, -0.4157)), length(rp - vec2(-0.72, -0.4157)))
    );
    float nodes = 1.0 - smoothstep(0.042, 0.115, nodeD);
    float core = exp(-length(rp) * 4.2) * 0.16;

    float shape = clamp(outerTri * 0.94 + innerTri + nodes * 0.96 + core, 0.0, 1.0);
    col = mix(col, vec3(0.84, 0.99, 1.0), clamp(nodes * 0.62 + outerTri * 0.2, 0.0, 0.8));
    alpha *= shape;
  } else if (mode >= 12.5 && mode < 13.5) {
    // Mode 13: Sacred Resonator — 8-point celestial monolith star rune
    vec2 p = vUv * 2.0 - 1.0;
    float owned = vRadarParam.x;
    float seed = vRadarParam.y;
    float rot1 = uTime * (owned > 0.5 ? 0.48 : 0.25) + seed;
    float c1 = cos(rot1), s1 = sin(rot1);
    vec2 p1 = vec2(p.x * c1 - p.y * s1, p.x * s1 + p.y * c1);
    float star1 = pow(max(abs(p1.x), 0.0005), 0.68) + pow(max(abs(p1.y), 0.0005), 0.68);
    float rune1 = 1.0 - smoothstep(0.022, 0.056, abs(star1 - 0.84));

    float rot2 = -uTime * 0.34 + 0.785398 + seed;
    float c2 = cos(rot2), s2 = sin(rot2);
    vec2 p2 = vec2(p.x * c2 - p.y * s2, p.x * s2 + p.y * c2);
    float star2 = pow(max(abs(p2.x), 0.0005), 0.68) + pow(max(abs(p2.y), 0.0005), 0.68);
    float rune2 = (1.0 - smoothstep(0.018, 0.046, abs(star2 - 0.64))) * 0.78;

    float coreGlow = exp(-length(p) * 3.4) * 0.26;
    float shape = clamp(rune1 * 0.96 + rune2 + coreGlow, 0.0, 1.0);
    col = mix(col, vec3(1.0, 0.98, 0.90), clamp(coreGlow * 1.4 + rune1 * 0.3, 0.0, 0.8));
    alpha *= shape;
  } else if (mode >= 13.5) {
    // Mode 14: Architectural / Industrial Corner Ticks (Scrap Fields & Tiered Yards)
    vec2 p = vUv * 2.0 - 1.0;
    vec2 q = abs(p);
    float style = vRadarParam.x;
    float detail = vRadarParam.y;
    float inset = style >= 0.5 ? 0.88 : 0.82;
    float armLen = style >= 0.5 ? 0.24 : 0.26;
    float thick = style >= 0.5 ? 0.034 : 0.040;

    float hSeg = (1.0 - smoothstep(thick - 0.012, thick + 0.012, abs(q.y - inset)))
      * smoothstep(inset - armLen - 0.015, inset - armLen + 0.015, q.x)
      * (1.0 - smoothstep(inset + thick * 0.6, inset + thick * 1.2, q.x));
    float vSeg = (1.0 - smoothstep(thick - 0.012, thick + 0.012, abs(q.x - inset)))
      * smoothstep(inset - armLen - 0.015, inset - armLen + 0.015, q.y)
      * (1.0 - smoothstep(inset + thick * 0.6, inset + thick * 1.2, q.y));
    float outerBrackets = max(hSeg, vSeg);

    float innerBrackets = 0.0;
    if (style >= 0.5 && detail >= 0.65) {
      float ins2 = 0.74;
      float arm2 = 0.16;
      float h2 = (1.0 - smoothstep(0.014, 0.032, abs(q.y - ins2)))
        * smoothstep(ins2 - arm2, ins2 - arm2 + 0.02, q.x)
        * (1.0 - smoothstep(ins2 + 0.02, ins2 + 0.04, q.x));
      float v2 = (1.0 - smoothstep(0.014, 0.032, abs(q.x - ins2)))
        * smoothstep(ins2 - arm2, ins2 - arm2 + 0.02, q.y)
        * (1.0 - smoothstep(ins2 + 0.02, ins2 + 0.04, q.y));
      innerBrackets = max(h2, v2) * 0.72;
    } else if (style < 0.5) {
      float coreDot = (1.0 - smoothstep(0.05, 0.14, abs(p.x) + abs(p.y))) * 0.55;
      innerBrackets = coreDot;
    }

    float shape = clamp(outerBrackets + innerBrackets, 0.0, 1.0);
    alpha *= shape;
  }

  if (alpha < 0.01) discard;
  outColor = vec4(col, clamp(alpha, 0.0, 1.0));
}
`;

// ============================================================================
// Wave 2 Overhaul Shaders: Moebius Water/Ford, Aegis Hex Domes, Extended FX
// ============================================================================

export const WAVE2_WATER_VS = /* glsl */ `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec3 aColor; // r: isFord, g: shoreProx, b: depth
layout(location = 4) in vec3 aFlags;

uniform mat4 uViewProj;
uniform mat4 uView;
uniform float uTime;

out vec3 vWorldPos;
out vec3 vWorldNormal;
out vec3 vViewPos;
out vec3 vViewNormal;
out vec2 vUv;
out vec3 vColor;
out vec3 vFlags;

void main() {
  float shoreDamp = 1.0 - clamp(aColor.g, 0.0, 1.0) * 0.72;
  float waveAmp = mix(0.032, 0.016, clamp(aColor.r, 0.0, 1.0)) * shoreDamp;
  float wDisp = sin(aPos.x * 0.72 + uTime * 2.15) * cos(aPos.z * 0.64 - uTime * 1.75) * waveAmp;
  vec3 pos = aPos + vec3(0.0, wDisp, 0.0);

  float dx = cos(aPos.x * 0.72 + uTime * 2.15) * 0.72 * cos(aPos.z * 0.64 - uTime * 1.75) * waveAmp;
  float dz = -sin(aPos.x * 0.72 + uTime * 2.15) * sin(aPos.z * 0.64 - uTime * 1.75) * 0.64 * waveAmp;
  vec3 worldN = normalize(vec3(-dx, 1.0, -dz));

  vec4 worldPos = vec4(pos, 1.0);
  vec4 viewPos = uView * worldPos;
  vWorldPos = worldPos.xyz;
  vWorldNormal = worldN;
  vViewPos = viewPos.xyz;
  vViewNormal = normalize(mat3(uView) * worldN);
  vUv = aUv;
  vColor = aColor;
  vFlags = aFlags;
  gl_Position = uViewProj * worldPos;
}
`;

export const WAVE2_WATER_FS = /* glsl */ `#version 300 es
precision highp float;

in vec3 vWorldPos;
in vec3 vWorldNormal;
in vec3 vViewPos;
in vec3 vViewNormal;
in vec2 vUv;
in vec3 vColor;
in vec3 vFlags;

uniform int uWakeCount;
uniform vec4 uWakePoints[24]; // x: wx, y: wz, z: radius, w: intensity

${COMMON_LIGHTING_GLSL}

layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outNormalDepthId;
layout(location = 2) out vec4 outEmissive;

void main() {
  float isFord = clamp(vColor.r, 0.0, 1.0);
  float shoreProx = clamp(vColor.g, 0.0, 1.0);
  float waterDepth = clamp(vColor.b, 0.0, 1.5);

  vec2 uv1 = vWorldPos.xz * 0.058 + vec2(uTime * 0.042, uTime * 0.021);
  vec2 uv2 = vWorldPos.xz * 0.105 + vec2(-uTime * 0.031, uTime * 0.048);
  float n1 = texture(uPanelInkTex, uv1).b;
  float n2 = texture(uPanelInkTex, uv2).b;
  float trigWave = 0.5 + 0.5 * sin(vWorldPos.x * 0.85 + vWorldPos.z * 0.62 - uTime * 2.2 + n1 * 2.8);
  float waveField = n1 * 0.45 + n2 * 0.35 + trigWave * 0.20;

  // Stepped Moebius cel water bands & Ligne-Claire ink contour lines
  float bandMid = smoothstep(0.42, 0.52, waveField);
  float bandCrest = smoothstep(0.72, 0.82, waveField);
  float contourPhase = abs(fract(waveField * 3.4) - 0.5) * 2.0;
  float inkContour = (1.0 - smoothstep(0.035, 0.11, contourPhase)) * (1.0 - shoreProx * 0.65);

  // Deep teal-blue water vs translucent shallow ford crossing
  vec3 deepTeal = vec3(0.055, 0.275, 0.400);
  vec3 midTeal = vec3(0.105, 0.495, 0.615);
  vec3 crestTeal = vec3(0.320, 0.785, 0.840);

  vec3 fordShallow = vec3(0.165, 0.505, 0.485);
  vec3 fordBright = vec3(0.375, 0.745, 0.665);
  vec3 fordPebble = vec3(0.420, 0.460, 0.420);

  vec3 baseWater = mix(deepTeal, midTeal, bandMid);
  baseWater = mix(baseWater, crestTeal, bandCrest * 0.82);

  // Subtle submerged riverstone texture visible through shallow fords
  float pebbleCell = fract(sin(dot(floor(vWorldPos.xz * 2.5), vec2(127.1, 311.7))) * 43758.5453);
  vec3 fordCol = mix(fordShallow, fordBright, bandMid * 0.65 + bandCrest * 0.35);
  fordCol = mix(fordCol, fordPebble, pebbleCell * 0.24 * (1.0 - bandCrest));
  vec3 waterCol = mix(baseWater, fordCol, isFord);

  // Animated shoreline wave-foam + ford edge ripples
  float lapWave = 0.5 + 0.5 * sin(shoreProx * 14.0 - uTime * 3.1 + n2 * 4.5);
  float shoreFoam = smoothstep(0.46, 0.86, shoreProx + (n1 - 0.5) * 0.24) * smoothstep(0.28, 0.78, lapWave + shoreProx * 0.65);
  float fordRipples = isFord * smoothstep(0.62, 0.84, fract(vWorldPos.x * 0.35 + vWorldPos.z * 0.35 - uTime * 0.8 + n1 * 0.6)) * 0.32;

  // Dynamic unit ripple wakes (shallow-ford ground units & hovering skimmers)
  float wakeFoam = 0.0;
  for (int i = 0; i < 24; i++) {
    if (i >= uWakeCount) break;
    vec4 wk = uWakePoints[i];
    float d = length(vWorldPos.xz - wk.xy);
    float maxR = max(wk.z, 0.4) * 2.5;
    if (d < maxR) {
      float normD = d / maxR;
      float ringWave = 0.5 + 0.5 * sin(d * 6.5 - uTime * 7.2);
      float ringMask = smoothstep(0.56, 0.88, ringWave) * (1.0 - smoothstep(0.35, 1.0, normD));
      wakeFoam = max(wakeFoam, ringMask * wk.w);
    }
  }

  vec3 foamCol = vec3(0.86, 0.98, 0.96);
  float totalFoam = clamp(shoreFoam * 0.92 + fordRipples + wakeFoam * 0.95, 0.0, 1.0);
  waterCol = mix(waterCol, uInkColor * 1.15, inkContour * 0.42 * (1.0 - totalFoam));
  waterCol = mix(waterCol, foamCol, totalFoam * 0.88);

  // Comic shadow & specular glint
  vec3 N = normalize(vWorldNormal);
  vec3 L = normalize(uSunDir);
  vec3 V = normalize(uCameraPos - vWorldPos);
  vec3 H = normalize(L + V);
  float wShadow = sampleShadowPCF(vWorldPos, N);
  float specStep = smoothstep(0.86, 0.91, max(dot(N, H), 0.0)) * wShadow;
  waterCol *= mix(0.68, 1.04, wShadow);
  waterCol += uSunColor * (specStep * 0.42);

  // Subtle depth darkening in deep channels
  waterCol *= mix(1.06, 0.86, smoothstep(0.15, 1.1, waterDepth) * (1.0 - isFord));

  vec2 fogMasks = sampleFogMasks(vWorldPos);
  waterCol = applyExploredTwilight(waterCol, fogMasks.y);
  waterCol = applyAtmosphericHaze(waterCol, vViewPos);
  vec3 cloudEmissive = vec3(0.0);
  vec3 fogCloudCol = fogMasks.x < 0.999 ? sampleFogCloud(vWorldPos, cloudEmissive) : vec3(0.0);
  waterCol = mix(fogCloudCol, waterCol, fogMasks.x);

  vec3 waterGlow = (crestTeal * bandCrest * 0.20 + foamCol * wakeFoam * 0.24) * fogMasks.x * mix(0.35, 1.0, fogMasks.y);
  waterGlow += cloudEmissive * (1.0 - fogMasks.x);
  vec3 viewN = normalize(vViewNormal);
  float linDepth = clamp(length(vViewPos) / 160.0, 0.0, 1.0);

  outColor = vec4(clamp(waterCol, 0.0, 1.0), 1.0);
  outNormalDepthId = vec4(viewN.xy * 0.5 + 0.5, linDepth, 0.0);
  outEmissive = vec4(waterGlow, 0.58 * fogMasks.x);
}
`;

export const WAVE2_HEX_DOME_VS = /* glsl */ `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec3 aColor;
layout(location = 4) in vec3 aFlags;

uniform mat4 uViewProj;
uniform mat4 uView;
uniform mat4 uModel;
uniform mat3 uNormalMat;

out vec3 vLocalPos;
out vec3 vWorldPos;
out vec3 vWorldNormal;
out float vLinearDepth;

void main() {
  vec4 worldPos = uModel * vec4(aPos, 1.0);
  vec4 viewPos = uView * worldPos;
  vLocalPos = aPos;
  vWorldPos = worldPos.xyz;
  vWorldNormal = normalize(uNormalMat * aNormal);
  vLinearDepth = clamp(length(viewPos.xyz) / 160.0, 0.0, 1.0);
  gl_Position = uViewProj * worldPos;
}
`;

export const WAVE2_HEX_DOME_FS = /* glsl */ `#version 300 es
precision highp float;

in vec3 vLocalPos;
in vec3 vWorldPos;
in vec3 vWorldNormal;
in float vLinearDepth;

uniform sampler2D uDepthTex;
uniform vec2 uResolution;
uniform vec3 uCameraPos;
uniform vec3 uColor;
uniform float uShieldRatio;
uniform float uHitPulse;
uniform float uTime;
uniform float uSkipDepthTest;

out vec4 outColor;

float hexEdgeDist(vec2 p) {
  p *= 1.1547005;
  p.x += mod(floor(p.y), 2.0) * 0.5;
  vec2 f = fract(p) - 0.5;
  return max(abs(f.x), abs(f.x) * 0.5 + abs(f.y) * 0.8660254);
}

void main() {
  vec2 screenUv = gl_FragCoord.xy / max(uResolution, vec2(1.0));
  float sceneDepth = texture(uDepthTex, screenUv).z;
  if (uSkipDepthTest < 0.5 && vLinearDepth > sceneDepth + 0.004) {
    discard;
  }

  vec3 N = normalize(vWorldNormal);
  vec3 V = normalize(uCameraPos - vWorldPos);
  float fresnel = pow(clamp(1.0 - abs(dot(N, V)), 0.0, 1.0), 2.1);

  // Spherical UV for seamless geodesic-like hex lattice across dome
  vec3 dir = normalize(vLocalPos + vec3(0.0001));
  float az = atan(dir.z, dir.x) * 2.546479;
  float el = asin(clamp(dir.y, -1.0, 1.0)) * 3.819718;
  float h = hexEdgeDist(vec2(az, el));
  float hexLine = smoothstep(0.41, 0.47, h);

  // Vertical energy pulse & ground intersection glow
  float sweep = smoothstep(0.65, 0.98, sin(dir.y * 8.0 - uTime * 3.4));
  float depthEdge = 1.0 - smoothstep(0.0, 0.014, abs(sceneDepth - vLinearDepth));
  float baseRim = 1.0 - smoothstep(0.02, 0.16, dir.y);
  float lowFlicker = uShieldRatio < 0.25 ? (0.55 + 0.45 * sin(uTime * 22.0)) : 1.0;

  float pattern = clamp(hexLine * (0.62 + sweep * 0.38) + fresnel * 0.72 + baseRim * 0.75 + depthEdge * 0.85, 0.0, 1.25);
  float alpha = clamp((0.08 + pattern * 0.42 + uHitPulse * 0.35) * lowFlicker, 0.0, 0.88);
  vec3 col = mix(uColor, vec3(0.84, 0.99, 1.0), clamp(hexLine * 0.45 + fresnel * 0.45 + uHitPulse * 0.65, 0.0, 1.0));
  col *= (1.15 + sweep * 0.45 + uHitPulse * 0.8);

  if (alpha < 0.01) discard;
  outColor = vec4(col, alpha);
}
`;

export const WAVE2_FX_VS = FX_OVERLAY_VS;

export const WAVE2_FX_FS = /* glsl */ `#version 300 es
precision highp float;

in vec2 vUv;
in vec3 vColor;
in vec3 vFlags;
in float vLinearDepth;
in float vSkipDepth;
in vec2 vRadarParam;

uniform sampler2D uDepthTex;
uniform vec2 uResolution;
uniform vec3 uInkColor;
uniform float uTime;
uniform float uSkipDepthTest;

out vec4 outColor;

void main() {
  if (uSkipDepthTest < 0.5 && vSkipDepth < 0.5) {
    vec2 screenUv = gl_FragCoord.xy / max(uResolution, vec2(1.0));
    float sceneDepth = texture(uDepthTex, screenUv).z;
    if (vLinearDepth > sceneDepth + 0.0045) {
      discard;
    }
  }

  float emissive = vFlags.x;
  float alpha = vFlags.y;
  float mode = vFlags.z;
  vec3 col = vColor * (1.0 + emissive * 0.65);

  if (mode > 0.5 && mode < 1.5) {
    // Mode 1: soft radial glow / spark core
    float d = length(vUv - vec2(0.5)) * 2.0;
    alpha *= smoothstep(1.0, 0.15, d);
  } else if (mode >= 1.5 && mode < 2.5) {
    // Mode 2: inked comic smoke / steam puff
    float d = length(vUv - vec2(0.5)) * 2.0;
    if (d > 1.0) discard;
    float inkBorder = smoothstep(0.76, 0.90, d);
    col = mix(col, uInkColor, inkBorder);
    alpha *= smoothstep(1.0, 0.88, d);
  } else if (mode >= 2.5 && mode < 3.5) {
    // Mode 3: sharp ring / wake ripple / pulse
    float d = length(vUv - vec2(0.5)) * 2.0;
    float ring = smoothstep(0.68, 0.78, d) * (1.0 - smoothstep(0.90, 1.0, d));
    alpha *= ring;
  } else if (mode >= 3.5 && mode < 4.5) {
    // Mode 4: subtle organic bioluminescent illumination field
    vec2 p = vUv * 2.0 - 1.0;
    float d = length(p);
    if (d > 1.0) discard;
    float ang = atan(p.y, p.x);
    float wave1 = 0.5 + 0.5 * sin(ang * 5.0 - d * 7.5 + uTime * 1.15);
    float wave2 = 0.5 + 0.5 * cos(ang * 3.0 + d * 6.0 - uTime * 0.82);
    float caustic = pow(wave1 * wave2, 1.35);
    float slowPulse = 0.88 + 0.12 * sin(uTime * 1.9 - d * 3.8);
    float bodyGlow = pow(clamp(1.0 - d, 0.0, 1.0), 1.85) * (0.68 + caustic * 0.45);
    float midVeil = smoothstep(0.18, 0.52, d) * (1.0 - smoothstep(0.55, 0.99, d)) * (0.20 + caustic * 0.48);
    float wispEdge = smoothstep(0.86, 0.955, d) * (1.0 - smoothstep(0.955, 1.0, d)) * (0.36 + 0.28 * wave1);
    vec3 outerCol = mix(vColor, vec3(0.16, 0.46, 0.96), 0.42);
    vec3 coreCol = mix(vColor, vec3(0.55, 1.0, 0.95), 0.45);
    col = mix(outerCol, coreCol, clamp(bodyGlow * 0.65 + caustic * 0.35, 0.0, 1.0)) * (1.0 + emissive * 0.55);
    alpha *= clamp((bodyGlow * 0.72 + midVeil * 0.46 + wispEdge * 0.42) * slowPulse, 0.0, 1.0);
  } else if (mode >= 7.5 && mode < 8.5) {
    // Mode 8: persistent vehicle tire / tread track decal
    float edgeFade = smoothstep(0.0, 0.18, vUv.y) * (1.0 - smoothstep(0.82, 1.0, vUv.y));
    float sideFade = smoothstep(0.04, 0.22, vUv.x) * (1.0 - smoothstep(0.78, 0.96, vUv.x));
    float lug = 0.55 + 0.45 * step(0.42, fract(vUv.y * 5.0));
    alpha *= edgeFade * sideFade * lug;
  } else if (mode >= 8.5 && mode < 9.5) {
    // Mode 9: directional volumetric sunbeam shaft
    float crossFade = 1.0 - smoothstep(0.05, 1.0, abs(vUv.x - 0.5) * 2.0);
    crossFade = crossFade * crossFade;
    float lengthFade = smoothstep(0.0, 0.22, vUv.y) * (1.0 - smoothstep(0.55, 1.0, vUv.y));
    float mote = 0.88 + 0.12 * sin(vUv.y * 18.0 - uTime * 1.4 + vUv.x * 9.0);
    alpha *= crossFade * lengthFade * mote;
  } else if (mode >= 9.5 && mode < 10.5) {
    // Mode 10: cryo-coolant slick cyan frost shimmer
    vec2 p = vUv * 2.0 - 1.0;
    float d = length(p);
    if (d > 1.0) discard;
    float ang = atan(p.y, p.x);
    float wobble = 0.86 + 0.10 * sin(ang * 5.0 + 1.2) + 0.05 * cos(ang * 3.0);
    float pool = 1.0 - smoothstep(wobble - 0.14, wobble, d);
    float rim = smoothstep(wobble - 0.20, wobble - 0.08, d) * pool;
    float crystalGrid = smoothstep(0.72, 0.92, abs(sin(p.x * 11.0 + uTime * 0.6) * cos(p.y * 11.0 - uTime * 0.5)));
    col = mix(col, vec3(0.82, 0.99, 1.0), clamp(rim * 0.72 + crystalGrid * 0.45, 0.0, 1.0));
    alpha *= pool * (0.62 + rim * 0.35);
  } else if (mode >= 10.5 && mode < 11.5) {
    // Mode 11: stealth bio-park mist canopy / flash-boil steam dome
    vec2 p = vUv * 2.0 - 1.0;
    float d = length(p);
    if (d > 1.0) discard;
    float swirl = 0.5 + 0.5 * sin(p.x * 4.5 + uTime * 0.85) * cos(p.y * 4.5 - uTime * 0.72);
    float edgeMask = 1.0 - smoothstep(0.38, 0.98, d);
    float rim = smoothstep(0.68, 0.86, d) * (1.0 - smoothstep(0.88, 1.0, d));
    col = mix(col, col * 1.32 + vec3(0.08, 0.16, 0.14), swirl * 0.48 + rim * 0.35);
    alpha *= clamp(edgeMask * (0.48 + swirl * 0.42) + rim * 0.35, 0.0, 0.92);
  } else if (mode >= 11.5) {
    // Mode 12: high-voltage electrical spark / arc
    float center = 1.0 - smoothstep(0.0, 0.45, abs(vUv.y - 0.5) * 2.0);
    float taper = smoothstep(0.0, 0.15, vUv.x) * (1.0 - smoothstep(0.85, 1.0, vUv.x));
    float flicker = 0.7 + 0.3 * sin(uTime * 42.0 + vUv.x * 18.0);
    col = mix(col, vec3(0.92, 0.99, 1.0), center * 0.65);
    alpha *= center * taper * flicker;
  } else if (mode >= 5.5 && mode < 6.5) {
    // Mode 6: vertical column / geyser / wonder beacon
    float horiz = 1.0 - smoothstep(0.05, 1.0, abs(vUv.x - 0.5) * 2.0);
    float vertFade = smoothstep(0.0, 0.08, vUv.y) * (1.0 - smoothstep(0.72, 1.0, vUv.y));
    alpha *= horiz * vertFade;
  }

  if (alpha < 0.01) discard;
  outColor = vec4(col, clamp(alpha, 0.0, 1.0));
}
`;

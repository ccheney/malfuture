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
uniform float uMapWorldSize;
uniform float uIgnoreFog;
uniform float uTime;
uniform float uShadowEnabled;

uniform int uPointLightCount;
uniform vec4 uPointLightPosRad[8];
uniform vec4 uPointLightColor[8];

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
  return mix(color, uHazeColor, mist);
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

  // Up to 8 dynamic point lights (crystals, explosions, prism beams, catalyst strike)
  vec3 pointAccum = vec3(0.0);
  for (int i = 0; i < 8; i++) {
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

  // Apply Fog of War + subtle far sunlit-mint atmospheric haze
  fogMasks = sampleFogMasks(worldPos);
  color = applyExploredTwilight(color, fogMasks.y);
  color = applyAtmosphericHaze(color, viewPos);
  color = mix(uInkColor, color, fogMasks.x);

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

void main() {
  float c = cos(iRotPhaseType.x);
  float s = sin(iRotPhaseType.x);
  vec3 p = aPos * iPosScale.w;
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
uniform float uShowPlacementGrid;
uniform vec2 uPlacementCenter;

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
  vec4 rootSample = texture(uRootTex, mapUv);

  // Domain-warped organic splat lookup (completely removes 2m square grid staircases)
  vec2 organicWarp = (vec2(noiseA.r, noiseA.g) - 0.5) * 0.022 + (vec2(noiseB.r, noiseB.g) - 0.5) * 0.009;
  vec4 splatOrg = texture(uBiomeTex, clamp(mapUv + organicWarp, 0.002, 0.998));
  vec4 splatSoft = texture(uBiomeTex, clamp(mapUv + organicWarp * 0.45, 0.002, 0.998));

  float waterMask = smoothstep(0.42, 0.58, splatOrg.r);
  float shoreWetMask = smoothstep(0.14, 0.46, splatOrg.r);
  float marshMask = smoothstep(0.18, 0.72, splatOrg.g + (noiseA.b - 0.5) * 0.24);
  float concreteMask = smoothstep(0.26, 0.74, splatSoft.b + (noiseB.r - 0.5) * 0.22);
  float asphaltMask = smoothstep(0.28, 0.74, splatSoft.a + (noiseB.g - 0.5) * 0.16);
  float urbanSurfaceMask = clamp(max(concreteMask, asphaltMask), 0.0, 1.0);
  float isNatural = 1.0 - urbanSurfaceMask * 0.85;

  // Natural soil + sandstone strata + marsh moss + weathered concrete + asphalt blends
  float brushNoise = noiseA.r * 0.65 + noiseB.r * 0.35;
  float brushHigh = smoothstep(0.50, 0.70, brushNoise);
  float brushLow = smoothstep(0.50, 0.70, 1.0 - brushNoise);

  vec3 dirtWarm = vec3(0.616, 0.380, 0.275);
  vec3 dirtDeep = vec3(0.455, 0.271, 0.200);
  vec3 marshCol = vec3(0.185, 0.335, 0.255);
  vec3 mossTint = vec3(0.275, 0.455, 0.215);
  vec3 concreteCol = mix(vec3(0.305, 0.342, 0.385), vec3(0.375, 0.415, 0.460), noiseA.b * 0.6 + noiseB.b * 0.4);
  vec3 asphaltCol = mix(vec3(0.195, 0.225, 0.268), vec3(0.245, 0.275, 0.320), noiseB.g * 0.5);

  vec3 landAlbedo = mix(dirtDeep, dirtWarm, clamp(brushNoise * 0.9 + 0.1, 0.0, 1.0));
  landAlbedo = mix(landAlbedo, vColor, 0.28);
  landAlbedo = mix(landAlbedo, marshCol, marshMask * 0.86);
  landAlbedo = mix(landAlbedo, mossTint, marshMask * brushHigh * 0.36);

  // Subtle cliff strata on steeper rocky faces
  if (vWorldNormal.y < 0.84) {
    float ledgeMask = smoothstep(0.62, 0.84, vWorldNormal.y);
    vec3 sandstone = vec3(0.75, 0.56, 0.40);
    landAlbedo = mix(landAlbedo, sandstone, ledgeMask * 0.46);
    float cliffWeight = smoothstep(0.84, 0.62, vWorldNormal.y);
    float contourFrac = fract(vWorldPos.y * 1.25 + noiseA.r * 0.45);
    float contourLine = 1.0 - smoothstep(0.04, 0.12, min(contourFrac, 1.0 - contourFrac));
    landAlbedo = mix(landAlbedo, uInkColor * 1.32, contourLine * cliffWeight * 0.56);
  }

  // Organic concrete plaza & worn asphalt highways (zero rectangular checkerboard seams)
  landAlbedo = mix(landAlbedo, concreteCol, concreteMask * 0.92);
  float centerLine = 1.0 - smoothstep(0.06, 0.14, abs(fract((vWorldPos.x + vWorldPos.z) * 0.0625) - 0.5));
  float diagDash = step(0.55, fract((vWorldPos.x - vWorldPos.z) * 0.25)) * centerLine * asphaltMask;
  vec3 roadPainted = mix(asphaltCol, vec3(0.72, 0.66, 0.46), diagDash * 0.22);
  landAlbedo = mix(landAlbedo, roadPainted, asphaltMask * 0.95);

  // Damp muddy-moss bank collar before river water
  landAlbedo = mix(landAlbedo, vec3(0.18, 0.27, 0.20), shoreWetMask * 0.52);
  landAlbedo = clamp(landAlbedo * (1.0 + (brushHigh - brushLow) * 0.045), 0.0, 1.0);

  // Subterranean Vitrix bio-mineral soil staining & capillary veins (R=std, G=volatile, B=moisture)
  float viridianRoot = rootSample.r;
  float voltaicRoot = rootSample.g;
  float moisture = rootSample.b;

  float stainVir = smoothstep(0.06, 0.52, viridianRoot) * isNatural;
  float stainVol = smoothstep(0.06, 0.52, voltaicRoot) * isNatural;
  vec3 virSoil = vec3(0.24, 0.21, 0.16);
  vec3 volSoil = vec3(0.16, 0.15, 0.22);
  landAlbedo = mix(landAlbedo, virSoil, stainVir * 0.50);
  landAlbedo = mix(landAlbedo, volSoil, stainVol * 0.55);
  landAlbedo = mix(landAlbedo, landAlbedo * vec3(0.84, 0.88, 0.82), moisture * 0.35 * isNatural);

  float vein = smoothstep(0.68, 0.92, max(noiseA.g * 0.85, noiseB.b * 0.92));
  float virMask = smoothstep(0.16, 0.54, viridianRoot) * vein * isNatural;
  float volMask = smoothstep(0.16, 0.54, voltaicRoot) * vein * isNatural;

  float pulse = 0.78 + 0.22 * sin(uTime * 2.2 + vWorldPos.x * 0.4 + vWorldPos.z * 0.4);
  float virIntensity = min(virMask * 0.22 * pulse, 0.24);
  float volIntensity = min(volMask * 0.34 * pulse, 0.36);
  vec3 virGlow = vec3(0.68, 0.46, 0.20) * virIntensity;
  vec3 volGlow = vec3(0.62, 0.28, 0.74) * volIntensity;
  vec3 rootGlow = min(virGlow + volGlow, vec3(0.40));

  vec2 fogMasks;
  vec3 litLand = computeComicLighting(landAlbedo, vWorldPos, vWorldNormal, vViewPos, vFlags.y, fogMasks);

  vec3 landGlow = rootGlow * fogMasks.x * mix(0.35, 1.0, fogMasks.y);
  float veinBlend = clamp(max(virMask, volMask) * 0.48, 0.0, 0.58) * fogMasks.x;
  litLand = mix(litLand, landGlow * 1.1, veinBlend);
  litLand += landGlow * 0.38;

  // Animated organic luminous acid-green river water seamlessly blended along curved shorelines
  vec2 wUv1 = vWorldPos.xz * 0.065 + vec2(uTime * 0.045, uTime * 0.020);
  vec2 wUv2 = vWorldPos.xz * 0.115 + vec2(-uTime * 0.028, uTime * 0.046);
  float w1 = texture(uPanelInkTex, wUv1).b;
  float w2 = texture(uPanelInkTex, wUv2).b;
  float waveField = w1 * 0.56 + w2 * 0.44;
  float rippleBand = abs(fract(waveField * 3.1) - 0.5) * 2.0;
  float rippleLine = 1.0 - smoothstep(0.04, 0.14, rippleBand);
  float crestMask = smoothstep(0.60, 0.82, waveField);
  float shoreFoam = smoothstep(0.74, 0.44, splatOrg.r + (noiseB.r - 0.5) * 0.18) * waterMask;

  vec3 seepBase = vec3(0.525, 0.859, 0.388);
  vec3 seepMint = vec3(0.682, 0.949, 0.533);
  vec3 oliveInk = vec3(0.14, 0.31, 0.14);

  vec3 waterCol = mix(seepBase, seepMint, crestMask * 0.62 + shoreFoam * 0.78);
  waterCol = mix(waterCol, oliveInk, rippleLine * 0.50 * (1.0 - shoreFoam * 0.7));
  float wShadow = sampleShadowPCF(vWorldPos, vWorldNormal);
  waterCol *= mix(0.84, 1.05, wShadow);
  waterCol = applyExploredTwilight(waterCol, fogMasks.y);
  waterCol = applyAtmosphericHaze(waterCol, vViewPos);
  waterCol = mix(uInkColor, waterCol, fogMasks.x);

  float waterPulse = 0.84 + 0.16 * sin(uTime * 2.2 + noiseA.r * 6.283);
  vec3 riverGlow = mix(seepBase * 0.38, seepMint * 0.65, crestMask * 0.5 + shoreFoam * 0.5);
  riverGlow *= waterPulse * fogMasks.x * mix(0.35, 1.0, fogMasks.y);

  vec3 finalTerrain = mix(litLand, waterCol, waterMask);
  vec3 finalEmissive = mix(landGlow, riverGlow, waterMask);

  // Holographic cyan grid rendered ONLY when placing a structure
  if (uShowPlacementGrid > 0.5) {
    float distToPlace = length(vWorldPos.xz - uPlacementCenter);
    float gridFade = smoothstep(20.0, 5.0, distToPlace);
    vec2 gridUv = fract(vWorldPos.xz / 2.0);
    vec2 gridDist = min(gridUv, 1.0 - gridUv);
    float gLine = 1.0 - smoothstep(0.025, 0.055, min(gridDist.x, gridDist.y));
    finalTerrain = mix(finalTerrain, vec3(0.18, 0.92, 1.0), gLine * gridFade * 0.55);
  }

  outColor = vec4(clamp(finalTerrain, 0.0, 1.0), 1.0);
  // objectId = 0.0 strictly for terrain so flat ground has zero Sobel zebra noise
  outNormalDepthId = vec4(viewN.xy * 0.5 + 0.5, linDepth, 0.0);
  outEmissive = vec4(finalEmissive, 1.0);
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

  // Triplanar Moebius panel seams, recessed sub-panels, louvers & rivets on industrial meshes
  if (vFlags.y > 0.15 && vFlags.x < 0.15) {
    float brushVar;
    float panelInk = sampleTriplanarPanelInk(vLocalPos, vLocalNormal, brushVar);
    baseColor *= mix(0.93, 1.05, brushVar);
    float seamMask = 1.0 - panelInk;
    baseColor = mix(baseColor, uInkColor, seamMask * 0.68);
  }

  vec2 fogMasks;
  vec3 litColor = computeComicLighting(baseColor, vWorldPos, vWorldNormal, vViewPos, vFlags.y, fogMasks);

  // Emissive lights, neon signage, visors, obelisk charge flare (dims cleanly when poweredOff)
  float emissiveAmt = vFlags.x * uEmissiveBoost;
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
  litColor = mix(litColor, outGlow, clamp(vFlags.x * 0.35 * min(uEmissiveBoost, 1.0), 0.0, 0.45) * fogVis);
  litColor = mix(uInkColor, litColor, fogMasks.x);

  // Hue-preserving normalization so bright greens never clip independently in RGBA8
  float maxLit = max(1.0, max(litColor.r, max(litColor.g, litColor.b)));
  litColor /= maxLit;
  float maxGlow = max(1.0, max(outGlow.r, max(outGlow.g, outGlow.b)));
  outGlow /= maxGlow;

  vec3 viewN = normalize(vViewNormal);
  float linDepth = clamp(length(vViewPos) / 160.0, 0.0, 1.0);

  outColor = vec4(litColor, 1.0);
  outNormalDepthId = vec4(viewN.xy * 0.5 + 0.5, linDepth, uObjectId);
  outEmissive = vec4(outGlow, 1.0);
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

out vec3 vWorldPos;
out vec3 vLocalPos;
out vec3 vLocalNormal;
out vec3 vWorldNormal;
out vec3 vViewPos;
out vec3 vViewNormal;
out vec3 vColor;
out vec3 vFlags;
out float vSeed;
out float vObjectId;

void main() {
  float yaw = iRotPhaseType.x;
  float c = cos(yaw);
  float s = sin(yaw);

  vec3 scaledPos = aPos * iPosScale.w;
  vec3 rotPos = vec3(scaledPos.x * c + scaledPos.z * s, scaledPos.y, -scaledPos.x * s + scaledPos.z * c);
  vec3 worldPos = rotPos + iPosScale.xyz;

  vec3 rotN = vec3(aNormal.x * c + aNormal.z * s, aNormal.y, -aNormal.x * s + aNormal.z * c);
  vec3 worldN = normalize(rotN);
  vec4 viewPos = uView * vec4(worldPos, 1.0);

  vLocalPos = scaledPos;
  vLocalNormal = normalize(aNormal);
  vWorldPos = worldPos;
  vWorldNormal = worldN;
  vViewPos = viewPos.xyz;
  vViewNormal = normalize(mat3(uView) * worldN);
  vColor = aColor;
  vFlags = aFlags;
  vSeed = iRotPhaseType.y;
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
in float vObjectId;

${COMMON_LIGHTING_GLSL}

layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outNormalDepthId;
layout(location = 2) out vec4 outEmissive;

void main() {
  float seedRand = fract(sin(vSeed * 12.9898) * 43758.5453);
  vec3 baseColor = vColor;

  if (vFlags.y > 0.15 && vFlags.x < 0.15) {
    float brushVar;
    float panelInk = sampleTriplanarPanelInk(vLocalPos, vLocalNormal, brushVar);
    baseColor *= mix(0.93, 1.05, brushVar);
    baseColor = mix(baseColor, uInkColor, (1.0 - panelInk) * 0.68);
  } else if (vFlags.x < 0.15) {
    // Natural foliage & rock tonal variety across 400+ instanced trees/bushes/rocks
    baseColor *= mix(0.89, 1.11, seedRand);
  }

  vec2 fogMasks;
  vec3 litColor = computeComicLighting(baseColor, vWorldPos, vWorldNormal, vViewPos, vFlags.y, fogMasks);

  vec3 emissiveColor = vec3(0.0);
  if (vFlags.x > 0.1) {
    float flicker = 0.90 + 0.10 * sin(uTime * 3.5 + vSeed * 6.283);
    float emissiveAmt = vFlags.x * flicker;
    vec3 satEmissive = baseColor * clamp(emissiveAmt, 0.85, 1.35);
    litColor = mix(litColor, satEmissive, clamp(emissiveAmt * 0.52, 0.0, 0.82));
    emissiveColor = baseColor * min(emissiveAmt, 1.45);
  }

  float fogVis = fogMasks.x * mix(0.25, 1.0, fogMasks.y);
  vec3 outGlow = emissiveColor * fogVis;
  litColor = mix(litColor, outGlow, clamp(vFlags.x * 0.35, 0.0, 0.45) * fogVis);
  litColor = mix(uInkColor, litColor, fogMasks.x);

  float maxLit = max(1.0, max(litColor.r, max(litColor.g, litColor.b)));
  litColor /= maxLit;
  float maxGlow = max(1.0, max(outGlow.r, max(outGlow.g, outGlow.b)));
  outGlow /= maxGlow;

  vec3 viewN = normalize(vViewNormal);
  float linDepth = clamp(length(vViewPos) / 160.0, 0.0, 1.0);

  outColor = vec4(litColor, 1.0);
  outNormalDepthId = vec4(viewN.xy * 0.5 + 0.5, linDepth, vObjectId);
  outEmissive = vec4(outGlow, 1.0);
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
layout(location = 6) in vec4 iRotPhaseType; // yaw, phase, type (0=viridian, 1=voltaic), objectId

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

  vec3 scaledPos = aPos * iPosScale.w;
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
    float edgeId = vLocalY > 0.36 ? vObjectId : 0.0;
    outColor = vec4(baseLit, 1.0);
    outNormalDepthId = vec4(viewN.xy * 0.5 + 0.5, linDepth, edgeId);
    outEmissive = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }

  // Natural varied mineral ore seams (vFlags.x >= 0.1)
  float oreSeed = fract(vPhase * 0.754877 + vWorldPos.x * 0.03 + vWorldPos.z * 0.02);
  vec3 stdAmber    = vec3(0.84, 0.56, 0.22);
  vec3 stdVerdigris = vec3(0.30, 0.66, 0.52);
  vec3 stdBronze   = vec3(0.76, 0.62, 0.28);
  vec3 stdOlive    = vec3(0.46, 0.62, 0.26);
  vec3 stdMid = oreSeed < 0.34
    ? mix(stdAmber, stdVerdigris, oreSeed / 0.34)
    : oreSeed < 0.68
      ? mix(stdVerdigris, stdBronze, (oreSeed - 0.34) / 0.34)
      : mix(stdBronze, stdOlive, (oreSeed - 0.68) / 0.32);
  vec3 stdCore = min(stdMid * 1.32 + vec3(0.12), vec3(1.0));

  vec3 volCoral   = vec3(0.90, 0.34, 0.50);
  vec3 volViolet  = vec3(0.46, 0.44, 0.96);
  vec3 volCyan    = vec3(0.32, 0.82, 0.90);
  vec3 volMid = oreSeed < 0.5
    ? mix(volCoral, volViolet, oreSeed * 2.0)
    : mix(volViolet, volCyan, (oreSeed - 0.5) * 2.0);
  vec3 volCore = min(volMid * 1.38 + vec3(0.15), vec3(1.0));

  float isVoltaic = step(0.5, vType);
  vec3 midCol  = mix(stdMid,  volMid,  isVoltaic);
  vec3 coreCol = mix(stdCore, volCore, isVoltaic);

  float hGrad = clamp(vLocalY * 0.55 + 0.25, 0.0, 1.0);
  float ndotl = dot(N, L) * 0.5 + 0.5;
  float facetLight = ndotl * 0.65 + hGrad * 0.35;

  float stepMid  = smoothstep(0.34, 0.44, facetLight);
  float stepHigh = smoothstep(0.66, 0.76, facetLight);

  vec3 shardCol = mix(midCol * 0.56, midCol, stepMid);
  shardCol = mix(shardCol, coreCol, stepHigh * 0.72);

  float rim = pow(clamp(1.0 - abs(dot(viewN, V)), 0.0, 1.0), 2.4);
  shardCol = mix(shardCol, coreCol, rim * 0.28);

  float pulse = 0.88 + 0.12 * sin(uTime * 2.0 + vPhase);

  vec2 fogMasks = sampleFogMasks(vWorldPos);
  float fogFloor = mix(0.50, 1.0, fogMasks.y);
  vec3 mistShard = applyAtmosphericHaze(shardCol * fogFloor, vViewPos);
  vec3 litColor = mix(uInkColor, mistShard, fogMasks.x);

  float glowStrength = mix(0.38, 0.68, isVoltaic);
  vec3 glow = mix(midCol * 0.24, coreCol * 0.55, stepHigh * 0.6 + rim * 0.4) * glowStrength * pulse * fogMasks.x * fogFloor;

  float maxLit = max(1.0, max(litColor.r, max(litColor.g, litColor.b)));
  litColor /= maxLit;
  float maxGlow = max(1.0, max(glow.r, max(glow.g, glow.b)));
  glow /= maxGlow;

  outColor = vec4(litColor, 1.0);
  outNormalDepthId = vec4(viewN.xy * 0.5 + 0.5, linDepth, vObjectId);
  outEmissive = vec4(glow, 1.0);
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

export const COMPOSITE_FS = /* glsl */ `#version 300 es
precision highp float;

in vec2 vUv;

uniform sampler2D uColorTex;
uniform sampler2D uNormalDepthIdTex;
uniform sampler2D uBloomTex;
uniform sampler2D uEmissiveTex;
uniform vec2 uResolution;
uniform vec3 uInkColor;
uniform float uBloomStrength;
uniform float uOutlineStrength;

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

  // Selective bloom over inked cel scene
  vec3 bloom = texture(uBloomTex, vUv).rgb * uBloomStrength;
  vec3 sharpEmissive = texture(uEmissiveTex, vUv).rgb * 0.24;
  vec3 finalCol = inked + (bloom + sharpEmissive) * mix(1.0, 0.45, edge);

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

void main() {
  vec4 worldPos = vec4(aPos, 1.0);
  vec4 viewPos = uView * worldPos;
  vUv = aUv;
  vColor = aColor;
  vFlags = aFlags;
  vLinearDepth = clamp(length(viewPos.xyz) / 160.0, 0.0, 1.0);
  vSkipDepth = aNormal.x;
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

uniform sampler2D uDepthTex;
uniform vec2 uResolution;
uniform vec3 uInkColor;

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
  } else if (mode >= 5.5) {
    // Mode 6: vertical orbital beam column (catalyst_beam)
    float horiz = 1.0 - smoothstep(0.05, 1.0, abs(vUv.x - 0.5) * 2.0);
    float vertFade = smoothstep(0.0, 0.08, vUv.y) * (1.0 - smoothstep(0.72, 1.0, vUv.y));
    alpha *= horiz * vertFade;
  }

  if (alpha < 0.01) discard;
  outColor = vec4(col, clamp(alpha, 0.0, 1.0));
}
`;

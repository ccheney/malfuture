/**
 * GLSL ES 3.00 shader sources for POSTFLESH's comic-book MRT pipeline:
 *  - Shadow depth (static/dynamic + instanced crystals)
 *  - Terrain cel shader with subterranean Vitrix root veins & Fog of War
 *  - Mesh cel shader with faction masking, cross-hatching, hit flash & dynamic lights
 *  - Instanced crystal spire shader with faceted cel highlights & selective RT2 bloom
 *  - Separable Gaussian bloom blur
 *  - Sobel ink + bloom + comic vignette composite
 *  - Transparent FX overlay (projectiles, prism arcs, brackets, smoke, placement ghost)
 */

const COMMON_LIGHTING_GLSL = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyAmbient;
uniform vec3 uShadowTint;
uniform vec3 uInkColor;
uniform vec3 uCameraPos;
uniform mat4 uLightViewProj;
uniform sampler2D uShadowMap;
uniform sampler2D uHatchTex;
uniform sampler2D uFogTex;
uniform float uMapWorldSize;
uniform float uIgnoreFog;
uniform float uTime;

uniform int uPointLightCount;
uniform vec4 uPointLightPosRad[8];
uniform vec4 uPointLightColor[8];

float sampleShadowPCF(vec3 worldPos, vec3 worldNormal) {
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

  // Up to 8 dynamic point lights (crystals, explosions, prism beams)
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
  color += albedo * pointAccum * 0.85 + pointAccum * 0.18;

  // Apply Fog of War (0 = unexplored ink shroud, 1 = explored slate memory, 2 = full visible)
  fogMasks = sampleFogMasks(worldPos);
  vec3 memoryColor = mix(vec3(dot(color, vec3(0.299, 0.587, 0.114))), color, 0.42) * vec3(0.45, 0.52, 0.64);
  color = mix(memoryColor, color, fogMasks.y);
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
  vec3 rotPos = vec3(p.x * c - p.z * s, p.y, p.x * s + p.z * c);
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

${COMMON_LIGHTING_GLSL}

layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outNormalDepthId;
layout(location = 2) out vec4 outEmissive;

void main() {
  vec2 mapUv = clamp(vWorldPos.xz / uMapWorldSize, 0.001, 0.999);
  vec4 noiseA = texture(uNoiseTex, vWorldPos.xz * 0.055);
  vec4 noiseB = texture(uNoiseTex, vWorldPos.xz * 0.16);
  vec4 rootSample = texture(uRootTex, mapUv);

  // Subtle comic surface texture without harsh zebra noise
  float grit = (noiseA.r - 0.5) * 0.08 + (noiseB.a - 0.5) * 0.04;
  vec3 albedo = clamp(vColor * (1.0 + grit), 0.0, 1.0);

  // Surface type encoded in vFlags.z: 0.0 = natural dirt/marsh/cliff, 1.0 = concrete, 2.0 = asphalt
  float isNatural = 1.0 - step(0.5, vFlags.z);

  if (vFlags.z > 0.5 && vFlags.z < 1.5) {
    // Crisp thin comic concrete panel joint lines (6m slabs)
    vec2 panelUv = fract(vWorldPos.xz / 6.0);
    vec2 panelDist = min(panelUv, 1.0 - panelUv);
    float joint = 1.0 - smoothstep(0.010, 0.024, min(panelDist.x, panelDist.y));
    albedo = mix(albedo, albedo * 0.62, joint * 0.85);
  } else if (vFlags.z < 0.5) {
    if (vWorldNormal.y < 0.82) {
      // Dark rock contour lines on steep cliffs
      float cliffWeight = smoothstep(0.82, 0.68, vWorldNormal.y);
      float contourFrac = fract(vWorldPos.y * 1.15 + noiseA.r * 0.35);
      float contourLine = 1.0 - smoothstep(0.05, 0.13, min(contourFrac, 1.0 - contourFrac));
      albedo = mix(albedo, uInkColor * 1.35, contourLine * cliffWeight * 0.65);
    } else if (vFlags.x < 0.1) {
      // Subtle stepped comic brushwork patches on dirt/marsh
      float brushNoise = noiseA.r * 0.65 + noiseB.r * 0.35;
      float brushHigh = smoothstep(0.56, 0.60, brushNoise);
      float brushLow = smoothstep(0.56, 0.60, 1.0 - brushNoise);
      albedo = clamp(albedo * (1.0 + (brushHigh - brushLow) * 0.065), 0.0, 1.0);
    }
  }

  // Creeping subterranean Vitrix root veins in soil (R=viridianRoot, G=voltaicRoot, B=moisture)
  float viridianRoot = rootSample.r;
  float voltaicRoot = rootSample.g;
  float moisture = rootSample.b;

  // Tightened hairline root fissures, suppressed on concrete/asphalt
  float vein = smoothstep(0.56, 0.86, max(noiseA.g * 0.85, noiseB.b * 0.92));
  float virMask = smoothstep(0.10, 0.45, viridianRoot) * vein * isNatural;
  float volMask = smoothstep(0.10, 0.45, voltaicRoot) * vein * isNatural;

  // Moist valley soil darkens slightly into rich toxic hue
  albedo = mix(albedo, albedo * vec3(0.76, 0.92, 0.82), moisture * 0.45 * isNatural);

  float pulse = 0.78 + 0.22 * sin(uTime * 2.8 + vWorldPos.x * 0.4 + vWorldPos.z * 0.4);
  float virIntensity = min(virMask * 0.55 * pulse, 0.55);
  float volIntensity = min(volMask * 0.55 * pulse, 0.55);
  vec3 virGlow = vec3(0.42, 1.0, 0.30) * virIntensity;
  vec3 volGlow = vec3(0.17, 0.96, 1.0) * volIntensity;
  vec3 rootGlow = min(virGlow + volGlow, vec3(0.55));

  vec2 fogMasks;
  vec3 litColor = computeComicLighting(albedo, vWorldPos, vWorldNormal, vViewPos, vFlags.y, fogMasks);

  // Acid seep channels (aFlags.x > 0.0) & creeping root veins glow into RT0 + RT2
  float seepEmissive = vFlags.x * (0.78 + 0.22 * sin(uTime * 2.2 + noiseA.r * 6.283));
  vec3 seepColor = vColor * seepEmissive;

  vec3 totalGlow = (rootGlow + seepColor) * fogMasks.x * mix(0.35, 1.0, fogMasks.y);
  litColor += totalGlow * 0.85;

  vec3 viewN = normalize(vViewNormal);
  float linDepth = clamp(length(vViewPos) / 160.0, 0.0, 1.0);

  outColor = vec4(litColor, 1.0);
  // objectId = 0.0 strictly for terrain so flat ground has zero Sobel zebra noise
  outNormalDepthId = vec4(viewN.xy * 0.5 + 0.5, linDepth, 0.0);
  outEmissive = vec4(totalGlow, 1.0);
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

  vec2 fogMasks;
  vec3 litColor = computeComicLighting(baseColor, vWorldPos, vWorldNormal, vViewPos, vFlags.y, fogMasks);

  // Emissive lights, neon signage, visors, obelisk charge flare
  float emissiveAmt = vFlags.x * uEmissiveBoost;
  vec3 emissiveColor = vec3(0.0);
  if (vFlags.x > 0.1) {
    vec3 satEmissive = baseColor * clamp(emissiveAmt, 0.85, 1.35);
    litColor = mix(litColor, satEmissive, clamp(emissiveAmt * 0.52, 0.0, 0.82));
    emissiveColor = baseColor * min(emissiveAmt, 1.45);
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
  litColor = mix(litColor, outGlow, clamp(vFlags.x * 0.35, 0.0, 0.45) * fogVis);
  litColor = mix(uInkColor, litColor, fogMasks.x);

  // Hue-preserving normalization so bright greens never clip R/G independently to canary yellow in RGBA8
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

  // Rocky base (vFlags.x < 0.1): preserve vColor (dark terracotta/asphalt) with comic cel lighting
  if (vFlags.x < 0.1) {
    vec2 baseFog;
    vec3 baseLit = computeComicLighting(vColor, vWorldPos, N, vViewPos, vFlags.y, baseFog);
    outColor = vec4(baseLit, 1.0);
    outNormalDepthId = vec4(viewN.xy * 0.5 + 0.5, linDepth, vObjectId);
    outEmissive = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }

  // Translucent/emissive crystal shards (vFlags.x >= 0.1):
  // Viridian (#a8ff4a / #3ce86e / #0f8c54) vs Voltaic (#c6ffff / #2cf6ff / #0c7da6)
  vec3 virMid  = vec3(0.235, 0.910, 0.431);
  vec3 virCore = vec3(0.659, 1.000, 0.290);

  vec3 volMid  = vec3(0.173, 0.965, 1.000);
  vec3 volCore = vec3(0.776, 1.000, 1.000);

  float isVoltaic = step(0.5, vType);
  vec3 midCol  = mix(virMid,  volMid,  isVoltaic);
  vec3 coreCol = mix(virCore, volCore, isVoltaic);

  // Crisp 3-step self-luminous faceted shading with NO dark ink cross-hatching or shadow tint
  float hGrad = clamp(vLocalY * 0.55 + 0.25, 0.0, 1.0);
  float ndotl = dot(N, L) * 0.5 + 0.5;
  float facetLight = ndotl * 0.65 + hGrad * 0.35;

  float stepMid  = smoothstep(0.36, 0.44, facetLight);
  float stepHigh = smoothstep(0.68, 0.76, facetLight);

  vec3 shardCol = mix(midCol * 0.68, midCol, stepMid);
  shardCol = mix(shardCol, coreCol, stepHigh);

  // Fresnel rim pop for crystalline edges
  float rim = pow(clamp(1.0 - abs(dot(viewN, V)), 0.0, 1.0), 2.2);
  shardCol = mix(shardCol, coreCol, rim * 0.55);

  float pulse = 0.86 + 0.14 * sin(uTime * 2.4 + vPhase);

  // Raise explored fog floor for crystals to 0.55
  vec2 fogMasks = sampleFogMasks(vWorldPos);
  float fogFloor = mix(0.55, 1.0, fogMasks.y);
  vec3 litColor = mix(uInkColor, shardCol * fogFloor, fogMasks.x);

  vec3 glow = mix(midCol * 0.55, coreCol * 0.85, stepHigh * 0.6 + rim * 0.4) * pulse * fogMasks.x * fogFloor;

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

out vec4 outColor;

vec3 decodeNormal(vec2 enc) {
  vec2 xy = enc * 2.0 - 1.0;
  float z = sqrt(max(0.0, 1.0 - dot(xy, xy)));
  return vec3(xy, z);
}

void main() {
  vec2 texel = 1.0 / uResolution;

  vec3 baseColor = texture(uColorTex, vUv).rgb;
  vec4 center = texture(uNormalDepthIdTex, vUv);
  float centerDepth = center.z;
  float centerId = center.w;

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

  // Terrain noise suppression: objectId == 0.0 uses gentler threshold so flat terrain
  // stays spotless while steep cliffs and object silhouettes ink crisply
  float isTerrain = 1.0 - step(0.002, centerId);
  float depthThreshLow = mix(0.012, 0.022, isTerrain);
  float depthThreshHigh = mix(0.032, 0.055, isTerrain);
  float normalThreshLow = mix(0.42, 1.15, isTerrain);
  float normalThreshHigh = mix(0.95, 1.85, isTerrain);

  float relDepthEdge = smoothstep(depthThreshLow, depthThreshHigh, depthGrad / max(centerDepth, 0.05));
  float normalEdge = smoothstep(normalThreshLow, normalThreshHigh, normalGrad);

  float distFade = smoothstep(0.96, 0.45, centerDepth);
  float edge = max(idEdge, max(relDepthEdge, normalEdge) * distFade);
  edge = clamp(edge, 0.0, 0.92);

  vec3 inked = mix(baseColor, uInkColor, edge);

  // Selective bloom over inked cel scene (lightly attenuated on heavy ink lines so outlines stay crisp)
  vec3 bloom = texture(uBloomTex, vUv).rgb * uBloomStrength;
  vec3 sharpEmissive = texture(uEmissiveTex, vUv).rgb * 0.24;
  vec3 finalCol = inked + (bloom + sharpEmissive) * mix(1.0, 0.45, edge);

  // Subtle comic vignette
  vec2 vigUv = vUv * 2.0 - 1.0;
  float vig = dot(vigUv * vec2(0.88, 1.0), vigUv * vec2(0.88, 1.0));
  float vigMask = smoothstep(0.55, 1.65, vig) * 0.22;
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
  } else if (mode >= 3.5) {
    // Mode 4: placement footprint tile cell (border + diagonal hatch fill)
    vec2 edge = min(vUv, 1.0 - vUv);
    float border = 1.0 - smoothstep(0.05, 0.11, min(edge.x, edge.y));
    float stripe = step(0.5, fract((vUv.x + vUv.y) * 3.0));
    alpha *= mix(0.22 + stripe * 0.16, 0.92, border);
  }

  if (alpha < 0.01) discard;
  outColor = vec4(col, clamp(alpha, 0.0, 1.0));
}
`;

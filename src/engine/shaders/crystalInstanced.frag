#version 300 es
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

uniform float uHdrEnabled;

// @include ./commonLighting.glsl

layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outNormalDepthId;
layout(location = 2) out vec4 outEmissive;

void main() {
  vec2 fogMasks = sampleFogMasks(vWorldPos);
  if (fogMasks.x < 0.008) discard;
  float fogIdFade = smoothstep(0.04, 0.25, fogMasks.x);

  vec3 N = normalize(vWorldNormal);
  vec3 L = uSunDir;
  vec3 V = normalize(-vViewPos);
  vec3 viewN = normalize(vViewNormal);
  float linDepth = clamp(length(vViewPos) / 160.0, 0.0, 1.0);

  // Host rock slabs (vFlags.x < 0.1): varied earthy geological strata, flush with ground (no pedestal coaster outline)
  if (vFlags.x < 0.1) {
    float toneSeed = fract(vPhase * 0.6180339);
    vec3 rockTint = mix(vec3(0.92, 0.88, 0.84), vec3(1.10, 1.02, 0.94), toneSeed);
    float unusedShadow;
    vec3 baseLit = computeComicLighting(clamp(vColor * rockTint, 0.0, 1.0), vWorldPos, N, vViewPos, vFlags.y, fogMasks, unusedShadow);
    vec3 rockCloudEmissive = vec3(0.0);
    vec3 rockCloudCol = fogMasks.x < 0.999 ? sampleFogCloud(vWorldPos, rockCloudEmissive) : vec3(0.0);
    baseLit = mix(rockCloudCol, baseLit, fogMasks.x);
    float edgeId = (vLocalY > 0.36 ? vObjectId : 0.0) * fogIdFade;
    outColor = vec4(clamp(baseLit, 0.0, 1.0), 1.0);
    outNormalDepthId = vec4(viewN.xy * 0.5 + 0.5, linDepth, edgeId);
    outEmissive = vec4(rockCloudEmissive * (1.0 - fogMasks.x), 0.0);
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
  if (uHdrEnabled < 0.5) {
    float maxGlow = max(1.0, max(glow.r, max(glow.g, glow.b)));
    glow /= maxGlow;
  } else {
    glow = clamp(glow, vec3(0.0), vec3(2.6));
  }

  outColor = vec4(litColor, 1.0);
  outNormalDepthId = vec4(viewN.xy * 0.5 + 0.5, linDepth, vObjectId * fogIdFade);
  outEmissive = vec4(glow, 0.0);
}

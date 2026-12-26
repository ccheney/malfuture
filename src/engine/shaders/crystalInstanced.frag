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

// @include ./commonLighting.glsl

layout(location = 0) out vec4 outNormalDepthId;
layout(location = 1) out vec4 outColor;
layout(location = 2) out vec4 outEmissive;

void main() {
  vec2 fogMasks = sampleFogMasks(vWorldPos);
  if (fogMasks.x < 0.008) discard;

  vec3 N = safeNormalize(vWorldNormal);
  vec3 L = uSunDir;
  vec3 V = safeNormalize(-vViewPos);
  vec3 viewN = safeNormalize(vViewNormal);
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
    outColor = vec4(clamp(baseLit, 0.0, 1.0), 1.0);
    outNormalDepthId = fogMaskedNormalDepth(viewN, linDepth, vWorldPos, vLocalY > 0.36 ? vObjectId : 0.0, fogMasks.x);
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

  float rim = pow(max(clamp(1.0 - abs(dot(viewN, V)), 0.0, 1.0), 1e-5), 2.4);
  shardCol = mix(shardCol, coreCol, rim * (0.28 + isStarfire * 0.22));

  // Light goes into a crystal and wanders before it leaves. Thin tips and edges let the sun straight through,
  // and flaws inside catch it, bent by the face the eye looks through.
  vec3 eye = safeNormalize(uCameraPos - vWorldPos);
  float facing = min(abs(dot(N, eye)), 1.0);
  float thick = mix(1.25, 0.35, hGrad) * mix(0.45, 1.0, facing);
  float sunlit = sampleShadowPCF(vWorldPos, N, max(dot(N, L), 0.0));
  float behind = pow(clamp(dot(eye, -safeNormalize(L + N * 0.45)) * 0.5 + 0.5, 0.0, 1.0), 2.0);
  vec3 through = exp(-thick * (vec3(1.25) - midCol));
  shardCol += through * midCol * midCol * (behind * mix(0.20, 0.62, sunlit) * (1.0 - 0.7 * uWeatherNight));
  vec3 bent = refract(-eye, N, 0.64);
  float flaw = abs(sin(dot(bent, vec3(7.0, 4.3, 5.9)) + vLocalY * 5.2 + vPhase * 9.7));
  flaw = (1.0 - smoothstep(0.03, 0.16, flaw)) * facing;
  shardCol = mix(shardCol, coreCol, flaw * 0.34);

  // Every face is polished: a little sky on it, and one hard spark where it meets the sun.
  float polish = pow(1.0 - facing, 3.0);
  shardCol = mix(shardCol, skyMirror(reflect(-eye, N), 0.05), 0.26 * polish);
  // By day the glow inside is lost in the sunlight, so the gem's own colour carries it.
  shardCol += midCol * midCol * (0.20 * (1.0 - uWeatherNight));
  float spark = smoothstep(0.955, 0.985, dot(N, safeNormalize(L + eye))) * sunlit;
  shardCol += uSunColor * (spark * 0.16);

  float starShimmer = 0.5 + 0.5 * sin(uTime * 5.2 + vPhase * 6.283 + dot(N, vec3(3.1, 4.7, 2.3)));
  shardCol = mix(shardCol, starCore, isStarfire * starShimmer * 0.34);

  float pulse = mix(0.88 + 0.12 * sin(uTime * 2.0 + vPhase), 0.92 + 0.22 * sin(uTime * 4.2 + vPhase * 6.283), isStarfire);

  float fogFloor = mix(0.50, 1.0, fogMasks.y);
  vec3 mistShard = applyAtmosphericHaze(shardCol * fogFloor, vViewPos);
  vec3 cloudEmissive = vec3(0.0);
  vec3 fogCloudCol = fogMasks.x < 0.999 ? sampleFogCloud(vWorldPos, cloudEmissive) : vec3(0.0);
  vec3 litColor = mix(fogCloudCol, mistShard, fogMasks.x);

  float glowStrength = mix(mix(1.12, 1.30, isVoltaic), 1.52, isStarfire);
  vec3 glow = mix(midCol * 0.42, coreCol * 0.82, stepHigh * 0.6 + rim * 0.4) * glowStrength * mix(1.45, 1.0, uWeatherNight) * pulse * fogMasks.x * fogFloor;
  glow += (coreCol * (flaw * 0.40 * pulse) + uSunColor * (spark * 0.7)) * fogMasks.x * fogMasks.y;
  glow += cloudEmissive * (1.0 - fogMasks.x);

  float maxLit = max(1.0, max(litColor.r, max(litColor.g, litColor.b)));
  litColor /= maxLit;
  glow = capGlow(glow);

  outColor = vec4(litColor, 1.0);
  outNormalDepthId = fogMaskedNormalDepth(viewN, linDepth, vWorldPos, vObjectId, fogMasks.x);
  outEmissive = vec4(glow, 0.0);
}

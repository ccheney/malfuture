#version 300 es
precision highp float;

in vec3 vWorldPos;
in vec3 vWorldNormal;
in vec3 vViewPos;
in vec3 vViewNormal;
in vec2 vUv;
in vec3 vColor;
in vec3 vFlags;

uniform sampler2D uSignageTex;

// @include ./commonLighting.glsl

layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outNormalDepthId;
layout(location = 2) out vec4 outEmissive;

void main() {
  vec2 fogMasks = sampleFogMasks(vWorldPos);
  if (fogMasks.x < 0.008) discard;

  float glitch = clamp(vFlags.x, 0.0, 1.0);
  // An emissive of exactly 0 is a dead mount (#77): it writes nothing to the emissive target.
  float emBoost = vFlags.y <= 0.0 ? 0.0 : max(0.25, vFlags.y);
  float seed = vFlags.z;

  vec2 uv = vUv;
  float flicker = 0.96 + 0.04 * sin(uTime * 2.4 + seed * 17.3);

  // Battle damage glitch: horizontal scan-band tears, chromatic offset & intermittent blackout
  if (glitch > 0.02) {
    float band = floor(vUv.y * 28.0 + uTime * 9.0);
    float tearRand = fract(sin(band * 91.7 + seed * 37.1) * 43758.5453);
    float tearTrigger = step(1.0 - glitch * 0.42, tearRand);
    uv.x += tearTrigger * (tearRand - 0.5) * 0.045 * glitch;

    float dropWave = sin(uTime * (14.0 + glitch * 16.0) + seed * 29.0);
    float dropMask = smoothstep(-0.3, 0.35, dropWave + (1.0 - glitch) * 0.85);
    flicker *= mix(0.18, 1.0, dropMask);
  }

  // Subtle CRT micro-scanline modulation
  float scanline = 0.92 + 0.08 * sin(gl_FragCoord.y * 1.45 + uTime * 4.0);

  vec4 texSample = texture(uSignageTex, clamp(uv, 0.001, 0.999));
  if (glitch > 0.12) {
    float chromaShift = 0.0035 * glitch;
    float rSplit = texture(uSignageTex, clamp(uv + vec2(chromaShift, 0.0), 0.001, 0.999)).r;
    float bSplit = texture(uSignageTex, clamp(uv - vec2(chromaShift, 0.0), 0.001, 0.999)).b;
    texSample.r = mix(texSample.r, rSplit, 0.65);
    texSample.b = mix(texSample.b, bSplit, 0.65);
  }

  if (texSample.a < 0.05) discard;

  // Apply subtle territory influence tinting without washing out signage contrast
  vec3 signCol = mix(texSample.rgb, texSample.rgb * (vec3(0.55) + vColor * 0.72), 0.28);

  // Ion storm / orbital re-entry electromagnetic interference shimmer
  if (uIonStorm > 0.05) {
    float ionWave = 0.5 + 0.5 * sin(vUv.y * 40.0 - uTime * 24.0 + seed * 11.0);
    signCol = mix(signCol, vec3(0.45, 0.42, 1.0), clamp(uIonStorm * 0.18 * ionWave, 0.0, 0.3));
  }

  float fogVis = fogMasks.x * mix(0.26, 1.0, fogMasks.y);
  float nightBoost = 1.0 + uWeatherNight * 0.85;
  float glowStrength = emBoost * nightBoost * flicker * scanline;

  vec3 litColor = signCol * scanline * flicker * mix(0.55, 1.0, fogMasks.y);
  litColor = applyAtmosphericHaze(litColor, vViewPos);

  vec3 cloudEmissive = vec3(0.0);
  vec3 fogCloudCol = fogMasks.x < 0.999 ? sampleFogCloud(vWorldPos, cloudEmissive) : vec3(0.0);
  litColor = mix(fogCloudCol, litColor, fogMasks.x);

  vec3 outGlow = signCol * glowStrength * fogVis * 0.95 + cloudEmissive * (1.0 - fogMasks.x);

  float maxLit = max(1.0, max(litColor.r, max(litColor.g, litColor.b)));
  litColor /= maxLit;
  if (uHdrEnabled < 0.5) {
    float maxGlow = max(1.0, max(outGlow.r, max(outGlow.g, outGlow.b)));
    outGlow /= maxGlow;
  } else {
    outGlow = clamp(outGlow, vec3(0.0), vec3(2.4));
  }

  vec3 viewN = normalize(vViewNormal);
  float linDepth = clamp(length(vViewPos) / 160.0, 0.0, 1.0);
  float fogIdFade = smoothstep(0.04, 0.25, fogMasks.x);

  outColor = vec4(litColor, 1.0);
  outNormalDepthId = vec4(viewN.xy * 0.5 + 0.5, linDepth, 0.85 * fogIdFade);
  outEmissive = vec4(outGlow, 0.0);
}

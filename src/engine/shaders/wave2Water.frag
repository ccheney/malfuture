#version 300 es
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

// @include ./commonLighting.glsl

layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outNormalDepthId;
layout(location = 2) out vec4 outEmissive;

void main() {
  vec2 fogMasks = sampleFogMasks(vWorldPos);
  vec3 viewN = safeNormalize(vViewNormal);
  float linDepth = clamp(length(vViewPos) / 160.0, 0.0, 1.0);
  if (fogMasks.x <= 0.0001) {
    vec3 cloudEmissive = vec3(0.0);
    vec3 fogCloudCol = sampleFogCloud(vWorldPos, cloudEmissive);
    outColor = vec4(clamp(fogCloudCol, 0.0, 1.0), 1.0);
    outNormalDepthId = vec4(viewN.xy * 0.5 + 0.5, linDepth, 0.0);
    outEmissive = vec4(cloudEmissive, 0.0);
    return;
  }

  float isFord = smoothstep(0.12,0.88,vColor.r);
  float shoreProx = clamp(vColor.g, 0.0, 1.0);
  float waterDepth = clamp(vColor.b, 0.0, 1.5);

  vec2 uv1 = vWorldPos.xz * 0.058 + vec2(uTime * 0.042, uTime * 0.021);
  vec2 uv2 = vWorldPos.xz * 0.105 + vec2(-uTime * 0.031, uTime * 0.048);
  float n1 = texture(uPanelInkTex, uv1).b;
  float n2 = texture(uPanelInkTex, uv2).b;
  float trigWave = 0.5 + 0.5 * sin(vWorldPos.x * 0.85 + vWorldPos.z * 0.62 - uTime * 2.2 + n1 * 2.8);
  vec2 flow = mat2(.89,.456,-.456,.89) * vWorldPos.xz;
  float swell = texture(uPanelInkTex,flow*vec2(.041,.205)+vec2(uTime*.022,0.0)).b;
  float waveField = n1 * 0.42 + n2 * 0.28 + trigWave * 0.17 + swell * 0.13;

  // Stepped Moebius cel water bands & Ligne-Claire ink contour lines
  float bandMid = smoothstep(0.38, 0.55, waveField);
  float bandCrest = smoothstep(0.72, 0.82, waveField);
  float contourPhase = abs(fract(waveField * 3.4) - 0.5) * 2.0;
  float inkContour = (1.0 - smoothstep(0.035, 0.11, contourPhase)) * (1.0 - shoreProx * 0.65);

  // Deep teal-blue water vs translucent shallow ford crossing
  // On Solarpunk maps: bright clear turquoise freshwater canals & sunlit warm limestone pebble fords
  bool isSolarpunk = uSolarpunkMode > 0.5;
  vec3 deepTeal = isSolarpunk ? vec3(0.078, 0.427, 0.478) : vec3(0.055, 0.275, 0.400);
  vec3 midTeal = isSolarpunk ? vec3(0.141, 0.588, 0.639) : vec3(.076,.411,.497);
  vec3 crestTeal = isSolarpunk ? vec3(0.424, 0.824, 0.839) : vec3(.245,.679,.718);

  vec3 fordShallow = isSolarpunk ? vec3(0.306, 0.690, 0.635) : vec3(0.165, 0.505, 0.485);
  vec3 fordBright = isSolarpunk ? vec3(0.490, 0.835, 0.785) : vec3(0.375, 0.745, 0.665);
  vec3 fordPebble = isSolarpunk ? vec3(0.784, 0.749, 0.643) : vec3(0.420, 0.460, 0.420);

  vec3 baseWater = mix(deepTeal, midTeal, bandMid);
  baseWater = mix(baseWater, crestTeal, bandCrest * 0.82);

  // Subtle submerged riverstone texture visible through shallow fords
  float pebble = texture(uPanelInkTex,flow*vec2(.49,.79)).b;
  float pebbleCell = smoothstep(.35,.42,pebble)-.65*smoothstep(.62,.67,pebble);
  baseWater = mix(baseWater,midTeal*vec3(1.23,1.34,1.22),smoothstep(.13,.86,shoreProx)*.66);
  float gleam = smoothstep(.68,.75,swell)*smoothstep(.51,.63,n2);
  baseWater += gleam * vec3(.145,.16,.15);
  vec3 fordCol = mix(fordShallow, fordBright, bandMid * 0.65 + bandCrest * 0.35);
  fordCol = mix(fordCol, fordPebble, pebbleCell * (isSolarpunk ? 0.34 : 0.24) * (1.0 - bandCrest));
  fordCol = mix(fordCol,fordPebble*vec3(1.27,1.1,1.0),.40*pebbleCell);
  vec3 waterCol = mix(baseWater, fordCol, smoothstep(.08,.93,isFord + (n2-.5)*.26));

  // Animated shoreline wave-foam + ford edge ripples
  float lapWave = 0.5 + 0.5 * sin(shoreProx * 14.0 - uTime * 3.1 + n2 * 4.5);
  float margin = shoreProx + .21*(n1-.5)+.13*(swell-.5);
  float lace = smoothstep(.87,.92,margin)*(1.0-smoothstep(.97,1.025,margin));
  float swash = (1.0-smoothstep(.012,.057,abs(margin-.63-.115*lapWave))) * smoothstep(.32,.61,n2);
  float shoreFoam = (lace*.83+swash*.72+smoothstep(.85,1.0,margin)*.31)*(1.0-.56*isFord);
  float fordRipples = isFord * smoothstep(0.62, 0.84, fract(vWorldPos.x * 0.35 + vWorldPos.z * 0.35 - uTime * 0.8 + n1 * 0.6)) * 0.32;

  // Dynamic unit ripple wakes (shallow-ford ground units & hovering skimmers)
  float wakeFoam = 0.0;
  for (int i = 0; i < 24; i++) {
    if (i >= uWakeCount) break;
    vec4 wk = uWakePoints[i];
    vec2 dw = vWorldPos.xz - wk.xy;
    float maxR = max(wk.z, 0.4) * 2.5;
    float d2 = dot(dw, dw);
    if (d2 < maxR * maxR) {
      float d = sqrt(d2);
      float normD = d / maxR;
      float ringWave = 0.5 + 0.5 * sin(d * 6.5 - uTime * 7.2);
      float ringMask = smoothstep(0.56, 0.88, ringWave) * (1.0 - smoothstep(0.35, 1.0, normD));
      wakeFoam = max(wakeFoam, ringMask * wk.w);
    }
  }

  vec3 foamCol = isSolarpunk ? vec3(0.76, 0.94, 0.91) : vec3(0.86, 0.98, 0.96);
  float shoreWeight = isSolarpunk ? 0.56 : 0.76;
  float totalFoam = clamp(shoreFoam * shoreWeight + fordRipples + wakeFoam * 0.95, 0.0, 1.0);
  vec3 contourInkCol = isSolarpunk ? vec3(0.07, 0.32, 0.38) : uInkColor * 1.15;
  waterCol = mix(waterCol, contourInkCol, inkContour * (isSolarpunk ? 0.28 : 0.42) * (1.0 - totalFoam));
  waterCol = mix(waterCol, foamCol, totalFoam * (isSolarpunk ? 0.72 : 0.88));

  // Comic shadow & specular glint
  vec3 N = safeNormalize(vWorldNormal);
  vec3 L = uSunDir;
  vec3 V = safeNormalize(uCameraPos - vWorldPos);
  vec3 H = safeNormalize(L + V);
  float wShadow = sampleShadowPCF(vWorldPos, N, max(dot(N, L), 0.0));
  float specStep = smoothstep(0.86, 0.91, max(dot(N, H), 0.0)) * wShadow;
  waterCol *= mix(isSolarpunk ? 0.76 : 0.68, 1.04, wShadow);
  waterCol += uSunColor * (specStep * (.035+.14*gleam+.18*bandCrest));

  // Subtle depth darkening in deep channels (and gentle aquamarine twilight bioluminescent reflection on Solarpunk maps)
  waterCol *= mix(1.06, 0.86, smoothstep(0.15, 1.1, waterDepth) * (1.0 - isFord));
  float spBioPulse = 0.82 + 0.18 * sin(uTime * 1.6 + vWorldPos.x * 0.28 + vWorldPos.z * 0.22);
  vec3 spTwilightBio = vec3(0.282, 0.749, 0.706) * (0.18 + bandCrest * 0.34) * uWeatherNight * spBioPulse;
  if (isSolarpunk) {
    waterCol += spTwilightBio * 0.24;
  }

  waterCol = applyExploredTwilight(waterCol, fogMasks.y);
  waterCol = applyAtmosphericHaze(waterCol, vViewPos);
  vec3 cloudEmissive = vec3(0.0);
  vec3 fogCloudCol = fogMasks.x < 0.999 ? sampleFogCloud(vWorldPos, cloudEmissive) : vec3(0.0);
  waterCol = mix(fogCloudCol, waterCol, fogMasks.x);

  vec3 waterGlow = (crestTeal * bandCrest * 0.20 + foamCol * wakeFoam * 0.24) * fogMasks.x * mix(0.35, 1.0, fogMasks.y);
  if (isSolarpunk) {
    waterGlow += spTwilightBio * 0.22 * fogMasks.x * mix(0.35, 1.0, fogMasks.y);
  }
  waterGlow += cloudEmissive * (1.0 - fogMasks.x);

  outColor = vec4(clamp(waterCol, 0.0, 1.0), 1.0);
  outNormalDepthId = vec4(viewN.xy * 0.5 + 0.5, linDepth, 0.0);
  outEmissive = vec4(waterGlow, 0.58 * fogMasks.x);
}

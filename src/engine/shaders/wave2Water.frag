#version 300 es
precision highp float;

in vec3 vWorldPos;
in vec3 vWorldNormal;
in vec3 vViewPos;
in vec3 vViewNormal;
in vec2 vWind;
in vec2 vPhase;
in vec4 vColor;
in vec3 vBank;

uniform int uWakeCount;
uniform vec4 uWakePoints[24]; // world xz, radius, speed weight
uniform vec2 uWakeDirections[24];

// @include ./commonLighting.glsl

layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outNormalDepthId;
layout(location = 2) out vec4 outEmissive;

// An idle unit sends out little rings. A moving hull parts the surface at
// the bow and leaves two foamy trails along its course, including in reverse.
float hullWakes(vec2 world, float chop, float ripple) {
  float foam = 0.0;
  for (int i = 0; i < 24; i++) {
    if (i >= uWakeCount) break;
    vec4 hull = uWakePoints[i];
    vec2 delta = world - hull.xy;
    float radius = max(0.4, hull.z);
    float reach = radius * (2.4 + 2.2 * hull.w);
    float d2 = dot(delta, delta);
    if (d2 >= reach * reach) continue;
    vec2 course = uWakeDirections[i];
    float astern = -dot(delta, course) / radius;
    float side = abs(dot(delta, vec2(-course.y, course.x))) / radius;
    float d = sqrt(d2);
    float wave = sin(d * 7.4 - uTime * 6.1 + chop * 1.6);
    float ring = smoothstep(0.61, 0.91, wave) * (1.0 - smoothstep(0.9, 2.4, d / radius));
    ring *= (0.2 + 0.55 * ripple) * (1.0 - 0.73 * hull.w);
    float edge = side - 0.71 - astern * 0.37 + chop * 0.27;
    float bow = 1.0 - smoothstep(0.04, 0.26, abs(edge));
    float trail = (1.0 - smoothstep(0.0, 0.19, abs(edge + 0.45))) * smoothstep(-0.4, 0.8, wave);
    float v = (bow * (0.6 + 0.72 * ripple) + trail * 0.67) * smoothstep(-1.0, 0.2, astern);
    foam = max(foam, (ring + hull.w * v) * (1.0 - smoothstep(0.45, 1.0, d / reach)));
  }
  return min(foam, 1.0);
}

void main() {
  float pixel = max(0.022, fwidth(vWind.x) * 0.54);
  vec2 fogMasks = sampleFogMasks(vWorldPos);
  vec3 viewN = safeNormalize(vViewNormal);
  float linDepth = clamp(length(vViewPos) / 160.0, 0.0, 1.0);
  if (fogMasks.x <= 0.0001) {
    vec3 cloudEmissive = vec3(0.0);
    vec3 fogCloudCol = sampleFogCloud(vWorldPos, cloudEmissive);
    outColor = vec4(clamp(fogCloudCol, 0.0, 1.0), 1.0);
    outNormalDepthId = fogMaskedNormalDepth(viewN, linDepth, vWorldPos, 0.0, 0.0);
    outEmissive = vec4(cloudEmissive, 0.0);
    return;
  }

  bool solar = uSolarpunkMode > 0.5;
  float ford = smoothstep(0.10, 0.90, vColor.r);
  // Interpolate the inward distance from each corner's bank tangent. This
  // leaves a clear channel even where all four corners touch dry land.
  float inland = dot(vBank.xy, vWorldPos.xz) - vBank.z;
  float shore = clamp(vColor.g - 0.18 * inland, 0.0, 1.0);
  float depth = smoothstep(0.10, 0.94, vColor.b);
  float storm = clamp(uWeatherWetness + 0.55 * uIonStorm, 0.0, 1.0);
  // Wind fronts, swells and capillary ripples advance at different speeds.
  // Warp the faster layers with the slower ones, including the cross sea.
  vec2 air = texture(uPanelInkTex, vWind * vec2(0.013, 0.009) - uTime * vec2(0.0291, 0.0033)).ba;
  float gust = smoothstep(0.25, 0.78, air.x + 0.15 * storm);
  float bend = (air.y - 0.72) * 5.7 + sin(vPhase.y) * 0.66 + (air.x - 0.5) * 1.82;
  vec2 current = vWind + vec2(bend, air.x) * vec2(0.19, 0.40);
  vec2 chop = texture(uPanelInkTex, current * vec2(0.077, 0.035) - uTime * vec2(0.089, -0.0071)).ba;
  float ripple = texture(uPanelInkTex, (current + 0.28 * chop.yx) * vec2(0.29, 0.087)
                         - uTime * vec2(0.203, 0.0197)).b;
  float chopHeight = (chop.x - 0.5) * 0.77 + (chop.y - 0.72) * 1.74;
  float phase = vPhase.x + bend + 0.62 * chopHeight;
  float swell = cos(phase) * 0.46 + cos(vPhase.y) * 0.33 + chopHeight * 0.61;
  float leeward = smoothstep(-0.19, 0.04, swell + (ripple - 0.5) * 0.31);
  float shoulder = smoothstep(0.29, 0.39, swell + gust * 0.28);
  float crest = smoothstep(0.63, 0.74, swell + (ripple - 0.5) * 0.54 + gust * 0.19);

  // The submerged shelf stays fixed under passing highlights. A lighter
  // ochre and green riverbed marks walkable crossings even during storms.
  vec2 bed = texture(uPanelInkTex, vWind * vec2(0.052, 0.067)).ba;
  float pebble = smoothstep(0.57, 0.60, bed.x);
  float shoal = smoothstep(0.035, 0.76, shore + (bed.y - 0.72) * 0.68);
  vec3 channel = solar ? vec3(0.026, 0.38, 0.47) : vec3(0.043, 0.205, 0.329);
  vec3 surface = solar ? vec3(0.059, 0.60, 0.66) : vec3(0.045, 0.385, 0.50);
  vec3 jade = solar ? vec3(0.26, 0.79, 0.77) : vec3(0.096, 0.598, 0.592);
  vec3 waterCol = mix(channel, surface, 0.10 + 0.17 * (1.0 - depth) + 0.49 * leeward + 0.24 * gust);
  waterCol = mix(waterCol, jade, (0.18 + 0.38 * gust) * shoulder);
  waterCol = mix(waterCol, jade, shoal * (0.69 + 0.23 * pebble));
  // A crossing is painted as a chart draws one: a pale shelf, then a gravel bar with a broken edge.
  float bar = vColor.r + (bed.y - 0.72) * 0.62 + (bed.x - 0.5) * 0.34;
  float crisp = 0.012 + pixel * 0.10;
  vec3 gravel = mix(vec3(0.30, 0.55, 0.49), vec3(0.45, 0.60, 0.46), pebble) + leeward * vec3(0.03, 0.05, 0.06);
  if (solar) gravel += vec3(0.16, 0.12, 0.09);
  waterCol = mix(waterCol, mix(surface, jade, 0.55), 0.85 * smoothstep(0.24 - crisp, 0.24 + crisp, bar));
  waterCol = mix(waterCol, gravel, smoothstep(0.52 - crisp, 0.52 + crisp, bar));
  waterCol *= 1.0 - 0.34 * (1.0 - smoothstep(0.014, 0.014 + crisp * 1.6, abs(bar - 0.52)));

  // Cut narrow pearl-white lips and a darker seam into the leading faces.
  // Only the highest waves break, tapering into short silver flecks.
  float exposure = (1.0 - 0.64 * ford) * (1.0 - 0.64 * shore) * (0.36 + 0.64 * gust);
  float peak = abs(fract(phase * 0.159155 + 0.50) - 0.50) * 6.283185;
  float whitecap = (1.0 - smoothstep(0.031, 0.135 + pixel, peak))
                 * smoothstep(0.61, 0.94, swell + 0.30 * gust + 0.50 * (ripple - 0.5));
  float rim = (1.0 - smoothstep(0.04, 0.23 + pixel, peak)) * crest;
  float seam = smoothstep(0.09, 0.19 + pixel, peak) * (1.0 - smoothstep(0.23, 0.34 + pixel, peak));
  waterCol = mix(waterCol, channel * 0.74, seam * crest * exposure * 0.68);
  waterCol = mix(waterCol, vec3(0.38, 0.84, 0.86), (crest * 0.32 + rim * 0.34) * exposure);
  float glitter = smoothstep(0.694, 0.769, ripple) * smoothstep(0.18, 0.46, chopHeight + 0.19 * gust);
  waterCol += vec3(0.125, 0.23, 0.23) * smoothstep(0.65, 0.72, ripple) * (0.24 + 0.43 * gust);

  // A backwash contour breaks up before it reaches the next incoming wave.
  float wash = shore + (chop.x - 0.5) * 0.17 + (ripple - 0.5) * 0.08;
  float swash = 0.72 + 0.112 * sin(vPhase.y - uTime * 0.961 + air.x * 4.8);
  float lace = (1.0 - smoothstep(0.008, 0.075, abs(wash - swash))) * smoothstep(0.35, 0.65, chop.x);
  float foam = smoothstep(0.845, 0.96, wash) * (0.32 + ripple * 0.68);
  float foamLine = (foam + 0.79 * lace) * (1.0 - 0.58 * ford);
  float storyFrothTex = smoothstep(0.32, 0.84, chop.x * 0.62 + ripple * 0.56);
  float storyFoam = vColor.a * mix(0.24 + 0.72 * storyFrothTex, 0.88, smoothstep(0.80, 1.10, vColor.a));
  foamLine += storyFoam;
  float wake = hullWakes(vWorldPos.xz, chopHeight, ripple) * fogMasks.y;
  float froth = clamp(foamLine + wake + whitecap * exposure + glitter * (0.16 + 0.33 * gust), 0.0, 1.0);
  vec3 foamCol = mix(vec3(0.86, 0.98, 0.96), vec3(0.93, 0.99, 1.0), clamp(vColor.a, 0.0, 1.0));
  waterCol = mix(waterCol, foamCol, froth);

  vec3 N = safeNormalize(vWorldNormal);
  vec3 H = safeNormalize(uSunDir + safeNormalize(uCameraPos - vWorldPos));
  float shadow = sampleShadowPCF(vWorldPos, N, max(dot(N, uSunDir), 0.0));
  float sun = smoothstep(0.81, 0.94, dot(N, H)) * shadow;
  waterCol *= mix(0.69, 1.03, shadow) * (1.0 - 0.24 * uWeatherNight - 0.11 * storm);
  waterCol += uSunColor * sun * (0.017 + 0.105 * glitter + 0.06 * rim);
  vec3 bio = solar ? vec3(0.08, 0.46, 0.45) * uWeatherNight * (0.18 + 0.35 * crest + 0.4 * froth) : vec3(0.0);
  waterCol += bio * 0.57;
  waterCol = applyExploredTwilight(waterCol, fogMasks.y);
  waterCol = applyAtmosphericHaze(waterCol, vViewPos);
  vec3 cloudEmissive = vec3(0.0);
  vec3 fogCloudCol = fogMasks.x < 0.999 ? sampleFogCloud(vWorldPos, cloudEmissive) : vec3(0.0);
  waterCol = mix(fogCloudCol, waterCol, fogMasks.x);
  vec3 waterGlow = (bio + foamCol * froth * 0.14) * fogMasks.x * mix(0.35, 1.0, fogMasks.y);
  waterGlow += cloudEmissive * (1.0 - fogMasks.x);
  outColor = vec4(clamp(waterCol, 0.0, 1.0), 1.0);
  outNormalDepthId = fogMaskedNormalDepth(viewN, linDepth, vWorldPos, 0.0, fogMasks.x);
  outEmissive = vec4(waterGlow, 0.58 * fogMasks.x);
}

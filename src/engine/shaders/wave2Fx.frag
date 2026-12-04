#version 300 es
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
uniform float uHdrEnabled;
uniform float uHdrP3;

out vec4 outColor;

const mat3 SRGB_TO_P3 = mat3(
  0.8224621, 0.0331941, 0.0170827,
  0.1775380, 0.9668058, 0.0723974,
  0.0000000, 0.0000000, 0.9105199
);

vec3 srgbToLinear(vec3 c) {
  return pow(max(c, vec3(0.0)), vec3(2.2));
}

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
    // Mode 9: subtle atmospheric daytime sunbeam shaft (soft Gaussian cross-profile, zero hard cigar silhouette)
    float crossFade = 1.0 - smoothstep(0.0, 1.0, abs(vUv.x - 0.5) * 2.0);
    crossFade = pow(crossFade, 2.25);
    float lengthFade = smoothstep(0.0, 0.28, vUv.y) * (1.0 - smoothstep(0.46, 1.0, vUv.y));
    float mote = 0.90 + 0.10 * sin(vUv.y * 14.0 - uTime * 1.1 + vUv.x * 7.0);
    alpha *= crossFade * lengthFade * mote;
  } else if (mode >= 9.5 && mode < 10.5) {
    // Mode 10: cel-inked sub-zero crystalline cryo-coolant ice slick (sharp frost shards + fracture veins, zero blurry blobs)
    vec2 p = vUv * 2.0 - 1.0;
    float d = length(p);
    if (d > 1.0) discard;
    float ang = atan(p.y, p.x);
    float tri6 = abs(fract(ang * (6.0 / 6.2831853) + 0.15) - 0.5) * 2.0;
    float tri9 = abs(fract(ang * (9.0 / 6.2831853) - 0.35) - 0.5) * 2.0;
    float jaggedEdge = 0.74 + 0.11 * tri6 + 0.07 * tri9 + 0.04 * sin(ang * 3.0 + 0.9);
    float inside = 1.0 - smoothstep(jaggedEdge - 0.025, jaggedEdge, d);
    if (inside < 0.01) discard;

    // Crisp comic-ink outer frost border + frosty white-cyan rime edge
    float inkBorder = smoothstep(jaggedEdge - 0.045, jaggedEdge - 0.015, d) * inside;
    float rimeBand = smoothstep(jaggedEdge - 0.13, jaggedEdge - 0.045, d) * inside;

    // Angular crystalline fracture veins across 3 crystal lattice planes
    vec2 r1 = vec2(p.x * 0.866 - p.y * 0.5, p.x * 0.5 + p.y * 0.866);
    vec2 r2 = vec2(p.x * 0.5 + p.y * 0.866, -p.x * 0.866 + p.y * 0.5);
    float v1 = abs(fract(p.x * 3.1 + p.y * 1.7 + sin(p.y * 4.5) * 0.12) - 0.5) * 2.0;
    float v2 = abs(fract(r1.x * 2.8 - r1.y * 1.9 + cos(r1.y * 4.0) * 0.10) - 0.5) * 2.0;
    float v3 = abs(fract(r2.x * 2.5 + r2.y * 2.2) - 0.5) * 2.0;
    float veinDist = min(v1, min(v2, v3));
    float fracture = (1.0 - smoothstep(0.018, 0.055, veinDist)) * inside;
    float highlightVein = (1.0 - smoothstep(0.015, 0.042, max(0.0, veinDist - 0.022))) * inside;

    // Subtle animated cryogenic liquid shimmer near ruptured tank center
    float corePool = 1.0 - smoothstep(0.08, 0.42, d);
    float chillWave = 0.5 + 0.5 * sin(d * 20.0 - uTime * 2.2 + ang * 2.0);
    vec3 deepIce = mix(vColor * 0.55, vec3(0.12, 0.48, 0.72), 0.55);
    vec3 midIce = mix(vColor, vec3(0.46, 0.90, 1.0), 0.45);
    vec3 frostWhite = vec3(0.86, 0.98, 1.0);

    col = mix(deepIce, midIce, corePool * 0.65 + rimeBand * 0.45 + chillWave * 0.18);
    col = mix(col, frostWhite, clamp(rimeBand * 0.82 + highlightVein * 0.62 + corePool * chillWave * 0.25, 0.0, 1.0));
    col = mix(col, vec3(0.05, 0.14, 0.24), fracture * 0.48);
    col = mix(col, uInkColor, inkBorder * 0.88);
    col *= 1.0 + emissive * (corePool * 0.35 + rimeBand * 0.25);

    float glazeAlpha = (0.18 + corePool * 0.22) * inside;
    alpha *= clamp(glazeAlpha + rimeBand * 0.44 + fracture * 0.24 + inkBorder * 0.55, 0.0, 0.82);
  } else if (mode >= 10.5 && mode < 11.5) {
    // Mode 11: Stealth Bio-Park — crisp translucent tactical canopy ring + delicate botanical veins
    vec2 p = vUv * 2.0 - 1.0;
    float d = length(p);
    if (d > 1.0) discard;
    float ang = atan(p.y, p.x);
    float organicR = 0.92 + 0.03 * sin(ang * 6.0 + 0.5) + 0.02 * cos(ang * 4.0);
    float inside = 1.0 - smoothstep(organicR - 0.03, organicR, d);
    float outerRing = smoothstep(organicR - 0.075, organicR - 0.035, d) * inside;
    float segDash = smoothstep(0.18, 0.32, fract(ang * 12.0 / 6.2831853 + uTime * 0.06));
    float innerRing = (1.0 - smoothstep(0.012, 0.030, abs(d - 0.64))) * (0.35 + 0.65 * segDash);
    float veinWave = abs(sin(ang * 6.0 + d * 4.2 - uTime * 0.45));
    float veins = (1.0 - smoothstep(0.03, 0.14, veinWave)) * smoothstep(0.18, 0.62, d) * inside * 0.38;
    float lightWash = (1.0 - smoothstep(0.0, organicR, d)) * 0.14;
    col = mix(col * 0.92, vec3(0.54, 1.0, 0.80), clamp(outerRing * 0.65 + innerRing * 0.45 + veins * 0.4, 0.0, 1.0));
    alpha *= clamp(lightWash + outerRing * 0.76 + innerRing * 0.42 + veins, 0.0, 0.82);
  } else if (mode >= 11.5 && mode < 12.5) {
    // Mode 12: high-voltage electrical spark / arc
    float center = 1.0 - smoothstep(0.0, 0.45, abs(vUv.y - 0.5) * 2.0);
    float taper = smoothstep(0.0, 0.15, vUv.x) * (1.0 - smoothstep(0.85, 1.0, vUv.x));
    float flicker = 0.7 + 0.3 * sin(uTime * 42.0 + vUv.x * 18.0);
    col = mix(col, vec3(0.92, 0.99, 1.0), center * 0.65);
    alpha *= center * taper * flicker;
  } else if (mode >= 12.5) {
    // Mode 13: wispy flash-boil cryo steam & waterfall mist veil
    vec2 p = vUv * 2.0 - 1.0;
    float d = length(p);
    if (d > 1.0) discard;
    float swirl = 0.5 + 0.5 * sin(p.x * 4.5 + uTime * 0.85) * cos(p.y * 4.5 - uTime * 0.72);
    float edgeMask = 1.0 - smoothstep(0.28, 0.98, d);
    col = mix(col, col * 1.2 + vec3(0.08, 0.14, 0.16), swirl * 0.42);
    alpha *= clamp(edgeMask * (0.34 + swirl * 0.36), 0.0, 0.72);
  } else if (mode >= 5.5 && mode < 6.5) {
    // Mode 6: vertical column / geyser / wonder beacon
    float horiz = 1.0 - smoothstep(0.05, 1.0, abs(vUv.x - 0.5) * 2.0);
    float vertFade = smoothstep(0.0, 0.08, vUv.y) * (1.0 - smoothstep(0.72, 1.0, vUv.y));
    alpha *= horiz * vertFade;
  }

  if (alpha < 0.01) discard;
  if (uHdrEnabled > 0.5) {
    col = srgbToLinear(max(col, vec3(0.0)));
    if (uHdrP3 > 0.5) {
      col = max(vec3(0.0), SRGB_TO_P3 * col);
    }
  }
  outColor = vec4(col, clamp(alpha, 0.0, 1.0));
}

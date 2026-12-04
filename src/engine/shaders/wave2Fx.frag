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
  if (uHdrEnabled > 0.5) {
    col = srgbToLinear(max(col, vec3(0.0)));
    if (uHdrP3 > 0.5) {
      col = max(vec3(0.0), SRGB_TO_P3 * col);
    }
  }
  outColor = vec4(col, clamp(alpha, 0.0, 1.0));
}

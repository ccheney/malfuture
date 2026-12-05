#version 300 es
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
uniform float uHdrEnabled;
uniform float uHdrP3;

out vec4 outColor;

const mat3 SRGB_TO_P3 = mat3(
  0.8224621, 0.0331941, 0.0170827,
  0.1775380, 0.9668058, 0.0723974,
  0.0000000, 0.0000000, 0.9105199
);

vec3 srgbToLinear(vec3 c) {
  vec3 x = clamp(c, vec3(0.0), vec3(1.0));
  vec3 lo = x / 12.92;
  vec3 hi = pow(max((x + 0.055) / 1.055, vec3(1e-5)), vec3(2.4));
  vec3 base = mix(lo, hi, step(vec3(0.04045), x));
  return base + max(c - vec3(1.0), vec3(0.0)) * 2.275;
}

float hexEdgeDist(vec2 p) {
  p *= 1.1547005;
  p.x += mod(floor(p.y), 2.0) * 0.5;
  vec2 f = fract(p) - 0.5;
  return max(abs(f.x), abs(f.x) * 0.5 + abs(f.y) * 0.8660254);
}

vec3 safeNormalize(vec3 v) {
  float len2 = dot(v, v);
  return len2 > 1e-8 ? v * inversesqrt(len2) : vec3(0.0, 1.0, 0.0);
}

void main() {
  vec2 screenUv = gl_FragCoord.xy / max(uResolution, vec2(1.0));
  float sceneDepth = texture(uDepthTex, screenUv).z;
  if (uSkipDepthTest < 0.5 && vLinearDepth > sceneDepth + 0.004) {
    discard;
  }

  vec3 N = safeNormalize(vWorldNormal);
  vec3 V = safeNormalize(uCameraPos - vWorldPos);
  float fresnel = pow(max(clamp(1.0 - abs(dot(N, V)), 0.0, 1.0), 1e-5), 2.1);

  // Spherical UV for seamless geodesic-like hex lattice across dome
  vec3 dir = safeNormalize(vLocalPos + vec3(0.0001));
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
  if (uHdrEnabled > 0.5) {
    col = srgbToLinear(max(col, vec3(0.0)));
    if (uHdrP3 > 0.5) {
      col = max(vec3(0.0), SRGB_TO_P3 * col);
    }
  }
  outColor = vec4(col, alpha);
}

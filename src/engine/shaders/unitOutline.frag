#version 300 es
precision highp float;

in float vLinearDepth;

uniform sampler2D uNormalDepthIdTex;
uniform vec2 uResolution;
uniform vec3 uOutlineColor;
uniform float uObjectId;
uniform float uOutlineAlpha;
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

void main() {
  vec2 screenUv = gl_FragCoord.xy / max(uResolution, vec2(1.0));
  vec4 g = texture(uNormalDepthIdTex, screenUv);

  // Preserve the unit interior and its black comic ink outline
  if (abs(g.w - uObjectId) < 0.0015) {
    discard;
  }

  // Occlude cleanly behind foreground buildings/cliffs while avoiding ground z-clipping under wheels
  float depthBias = g.w < 0.001 ? 0.012 : 0.0038;
  if (vLinearDepth > g.z + depthBias) {
    discard;
  }

  vec3 col = clamp(uOutlineColor, vec3(0.0), vec3(1.5));
  if (uHdrEnabled > 0.5) {
    col = srgbToLinear(max(col, vec3(0.0)));
    if (uHdrP3 > 0.5) {
      col = max(vec3(0.0), SRGB_TO_P3 * col);
    }
  }
  outColor = vec4(col, clamp(uOutlineAlpha, 0.0, 1.0));
}

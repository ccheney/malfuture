#version 300 es
precision highp float;

// @include ./commonUbo.glsl

in float vLinearDepth;

uniform sampler2D uNormalDepthIdTex;
uniform vec2 uResolution;
uniform vec3 uOutlineColor;
uniform float uObjectId;
uniform float uOutlineAlpha;

out vec4 outColor;

// @include ./displayLight.glsl
// @include ./overlayLight.glsl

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
  col = onScreen(col, 0.0);
  outColor = vec4(col, clamp(uOutlineAlpha, 0.0, 1.0));
}

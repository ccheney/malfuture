#version 300 es
precision highp float;

in float vLinearDepth;
flat in vec4 vOutlineCol_ObjId;

uniform sampler2D uNormalDepthIdTex;
uniform vec2 uResolution;
uniform float uOutlineAlpha;
// @include ./commonUbo.glsl

out vec4 outColor;

// @include ./displayLight.glsl
// @include ./overlayLight.glsl

void main() {
  vec2 screenUv = gl_FragCoord.xy / max(uResolution, vec2(1.0));
  vec4 g = texture(uNormalDepthIdTex, screenUv);

  float objectId = vOutlineCol_ObjId.w;
  if (abs(g.w - objectId) < 0.0015) {
    discard;
  }

  float depthBias = g.w < 0.001 ? 0.012 : 0.0038;
  if (vLinearDepth > g.z + depthBias) {
    discard;
  }

  vec3 col = clamp(vOutlineCol_ObjId.rgb, vec3(0.0), vec3(1.5));
  col = onScreen(col, 0.0);
  outColor = vec4(col, clamp(uOutlineAlpha, 0.0, 1.0));
}

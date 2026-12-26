#version 300 es
precision highp float;

// One step down the bloom chain: 13 reads that cover a 4x4 block evenly, so moving lights do not shimmer.
in vec2 vUv;

uniform sampler2D uTex;
uniform vec2 uTexelSize;
uniform float uFromPaint; // 1 for the first step, which turns painted glow into light

// @include ./displayLight.glsl

out vec4 outColor;

vec3 read(float x, float y) {
  vec3 c = max(texture(uTex, vUv + vec2(x, y) * uTexelSize).rgb, vec3(0.0));
  return uFromPaint > 0.5 ? glowLight(c) : c;
}

// A single hot pixel must not flood the whole chain.
vec4 box(vec3 c) {
  float w = uFromPaint > 0.5 ? 1.0 / (1.0 + max(c.r, max(c.g, c.b))) : 1.0;
  return vec4(c, 1.0) * w;
}

void main() {
  vec3 a = read(-2.0,  2.0);
  vec3 b = read( 0.0,  2.0);
  vec3 c = read( 2.0,  2.0);
  vec3 d = read(-2.0,  0.0);
  vec3 e = read( 0.0,  0.0);
  vec3 f = read( 2.0,  0.0);
  vec3 g = read(-2.0, -2.0);
  vec3 h = read( 0.0, -2.0);
  vec3 i = read( 2.0, -2.0);
  vec3 j = read(-1.0,  1.0);
  vec3 k = read( 1.0,  1.0);
  vec3 l = read(-1.0, -1.0);
  vec3 m = read( 1.0, -1.0);
  vec4 sum = box((j + k + l + m) * 0.25) * 0.5;
  sum += (box((a + b + d + e) * 0.25) + box((b + c + e + f) * 0.25)
        + box((d + e + g + h) * 0.25) + box((e + f + h + i) * 0.25)) * 0.125;
  outColor = vec4(sum.rgb / sum.a, 1.0);
}

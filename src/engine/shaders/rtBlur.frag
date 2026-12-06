#version 300 es
precision highp float;

in vec2 vUv;

uniform sampler2D uTex;
uniform sampler2D uNormalDepthIdTex;
uniform vec2 uTexelSize;
uniform vec2 uDirection;

out vec4 outColor;

vec4 sampleGBufferNormalDepthId(vec2 uv, vec2 halfTexel) {
  return texture(uNormalDepthIdTex, clamp(uv - halfTexel, halfTexel, 1.0 - halfTexel));
}

void main() {
  vec2 sz = vec2(textureSize(uNormalDepthIdTex, 0));
  vec2 invSz = 1.0 / max(sz, vec2(1.0));
  vec2 halfTexel = 0.5 * invSz;
  vec4 c0 = sampleGBufferNormalDepthId(vUv, halfTexel);
  float d0 = c0.z;
  float id0 = c0.w;

  // 5-tap separable cross-bilateral filter (center + +/-1 + +/-2 texels)
  vec3 accum = texture(uTex, vUv).rgb * 0.32;
  float wSum = 0.32;
  vec2 stepUv = uTexelSize * uDirection * 1.5;

  for (int i = 1; i <= 2; i++) {
    float baseW = i == 1 ? 0.24 : 0.10;
    vec2 offset = stepUv * float(i);
    for (int s = -1; s <= 1; s += 2) {
      vec2 suv = clamp(vUv + offset * float(s), 0.002, 0.998);
      vec4 cs = sampleGBufferNormalDepthId(suv, halfTexel);
      float sameSurface = 1.0 - step(0.002, abs(cs.w - id0)) * 0.65;
      float depthProx = exp(-abs(cs.z - d0) * 38.0);
      float w = baseW * sameSurface * depthProx;
      accum += texture(uTex, suv).rgb * w;
      wSum += w;
    }
  }

  outColor = vec4(accum / max(wSum, 0.001), 1.0);
}

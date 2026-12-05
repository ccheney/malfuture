#version 300 es
precision highp float;

in vec2 vUv;

uniform sampler2D uTex;
uniform sampler2D uNormalDepthIdTex;
uniform vec2 uTexelSize;
uniform vec2 uDirection;

out vec4 outColor;

vec4 sampleGBufferNormalDepthId(vec2 uv) {
  vec2 sz = vec2(textureSize(uNormalDepthIdTex, 0));
  vec2 invSz = 1.0 / max(sz, vec2(1.0));
  vec2 halfTexel = 0.5 * invSz;
  return texture(uNormalDepthIdTex, clamp(uv - halfTexel, halfTexel, 1.0 - halfTexel));
}

void main() {
  vec4 c0 = sampleGBufferNormalDepthId(vUv);
  float d0 = c0.z;
  float id0 = c0.w;
  float weights[3];
  weights[0] = 0.32;
  weights[1] = 0.24;
  weights[2] = 0.10;

  vec3 accum = texture(uTex, vUv).rgb * weights[0];
  float wSum = weights[0];
  vec2 stepUv = uTexelSize * uDirection * 1.5;

  for (int i = 1; i <= 2; i++) {
    float fi = float(i);
    for (int s = -1; s <= 1; s += 2) {
      vec2 suv = clamp(vUv + stepUv * (fi * float(s)), 0.002, 0.998);
      vec4 cs = sampleGBufferNormalDepthId(suv);
      float sameSurface = 1.0 - step(0.002, abs(cs.w - id0)) * 0.65;
      float depthProx = exp(-abs(cs.z - d0) * 38.0);
      float w = weights[i] * sameSurface * depthProx;
      accum += texture(uTex, suv).rgb * w;
      wSum += w;
    }
  }

  outColor = vec4(accum / max(wSum, 0.001), 1.0);
}

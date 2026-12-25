#version 300 es
precision highp float;
precision mediump sampler3D;

// @include ./commonUbo.glsl

in vec2 vUv;

uniform sampler2D uNormalDepthIdTex;
uniform int uSmokeTexel;

// @include ./smokeMarch.glsl

layout(location = 0) out vec4 outLit;
layout(location = 1) out vec4 outGlow;
layout(location = 2) out vec4 outGuide;

vec4 surfaceAt(ivec2 texel, ivec2 size) {
  return texelFetch(uNormalDepthIdTex, min(texel * uSmokeTexel + uSmokeTexel / 2, size - 1), 0);
}

void main() {
  // A smoke texel stands for one screen pixel near its middle, so the composite can look up the surface it belongs to.
  ivec2 size = textureSize(uNormalDepthIdTex, 0);
  ivec2 pixel = min(ivec2(gl_FragCoord.xy) * uSmokeTexel + uSmokeTexel / 2, size - 1);
  vec4 surface = surfaceAt(ivec2(gl_FragCoord.xy), size);
  outLit = vec4(0.0, 0.0, 0.0, 1.0);
  outGlow = vec4(0.0);
  outGuide = vec4(0.0);
  // Only the G-buffer clear can have both encoded normal components this low.
  if (surface.x + surface.y < 0.125) return;

  // Where the texels all around lie on one smooth surface, the composite can blend them with a single read.
  float reach = 0.5 * smokeReach(surface.z);
  float smoothSurface = 1.0;
  ivec2 last = (size - 1) / uSmokeTexel;
  for (int k = 0; k < 9; k++) {
    vec4 near = surfaceAt(clamp(ivec2(gl_FragCoord.xy) + ivec2(k % 3, k / 3) - 1, ivec2(0), last), size);
    if (near.x + near.y < 0.125 || abs(near.z - surface.z) > reach) smoothSurface = 0.0;
  }
  outGuide.xy = vec2(surface.z, smoothSurface);

  // More, evenly placed steps instead of the full-size march's per-pixel jitter, whose grain would show when scaled up.
  marchSmoke((vec2(pixel) + 0.5) / vec2(size), surface.z, 0.5, 36, outLit, outGlow);
}

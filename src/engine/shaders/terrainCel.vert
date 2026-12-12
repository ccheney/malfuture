#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec3 aColor;
layout(location = 4) in vec3 aFlags;

// @include ./commonUbo.glsl

uniform sampler2D uInfluenceTex;

out vec3 vWorldPos;
out vec3 vWorldNormal;
out vec3 vViewPos;
out vec3 vViewNormal;
out vec2 vUv;
out vec3 vColor;
out vec3 vFlags;

void main() {
  vec4 worldPos = vec4(aPos, 1.0);
  if (aFlags.x > 2.5) {
    // All vertices of a blade use its root. Cull the entire triangle on
    // cratered soil without disabling early depth rejection for all terrain.
    vec2 root = vec2(aUv.x, aFlags.z);
    if (textureLod(uInfluenceTex, root / uMapWorldSize, 0.0).g > 0.012) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }
    float gust = sin(dot(aPos.xz, vec2(0.48,0.27)) + uTime * 1.95);
    worldPos.xz += vec2(0.078,0.038) * gust * aUv.y;
  }
  vec4 viewPos = uView * worldPos;
  vWorldPos = worldPos.xyz;
  vWorldNormal = safeNormalize(aNormal);
  vViewPos = viewPos.xyz;
  vViewNormal = safeNormalize(mat3(uView) * aNormal);
  vUv = aUv;
  vColor = aColor;
  vFlags = aFlags;
  gl_Position = uViewProj * worldPos;
}

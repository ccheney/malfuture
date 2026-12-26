#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec3 aColor;
layout(location = 4) in vec3 aFlags;
layout(location = 14) in vec4 aCorners;

// @include ./commonUbo.glsl
uniform mat4 uModel;
uniform mat3 uNormalMat;

out vec3 vWorldPos;
out vec3 vLocalPos;
out vec3 vLocalNormal;
out vec3 vWorldNormal;
out vec3 vViewPos;
out vec3 vViewNormal;
out vec2 vUv;
out vec3 vColor;
out vec3 vFlags;
out vec4 vCorners;

void main() {
  vec4 worldPos = uModel * vec4(aPos, 1.0);
  vec3 worldN = safeNormalize(uNormalMat * aNormal);
  vec4 viewPos = uView * worldPos;

  vLocalPos = aPos;
  vLocalNormal = safeNormalize(aNormal);
  vWorldPos = worldPos.xyz;
  vWorldNormal = worldN;
  vViewPos = viewPos.xyz;
  vViewNormal = safeNormalize(mat3(uView) * worldN);
  vUv = aUv;
  vColor = aColor;
  vFlags = aFlags;
  vCorners = aCorners.xyz == vec3(0.0) && aCorners.w == 1.0 ? vec4(0.0) : aCorners;

  gl_Position = uViewProj * worldPos;
}

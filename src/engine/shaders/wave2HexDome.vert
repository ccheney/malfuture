#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec3 aColor;
layout(location = 4) in vec3 aFlags;

uniform mat4 uViewProj;
uniform mat4 uView;
uniform mat4 uModel;
uniform mat3 uNormalMat;

out vec3 vLocalPos;
out vec3 vWorldPos;
out vec3 vWorldNormal;
out float vLinearDepth;

vec3 safeNormalize(vec3 v) {
  float len2 = dot(v, v);
  return len2 > 1e-8 ? v * inversesqrt(len2) : vec3(0.0, 1.0, 0.0);
}

void main() {
  vec4 worldPos = uModel * vec4(aPos, 1.0);
  vec4 viewPos = uView * worldPos;
  vLocalPos = aPos;
  vWorldPos = worldPos.xyz;
  vWorldNormal = safeNormalize(uNormalMat * aNormal);
  vLinearDepth = clamp(length(viewPos.xyz) / 160.0, 0.0, 1.0);
  gl_Position = uViewProj * worldPos;
}

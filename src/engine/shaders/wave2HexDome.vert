#version 300 es
precision highp float;

// @include ./commonUbo.glsl

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 5) in vec4 iCenterRadius;
layout(location = 6) in vec4 iColorRatio;
layout(location = 7) in vec2 iPulsePersonal;
flat out vec4 vColorRatio;
flat out vec2 vPulsePersonal;

out vec3 vLocalPos;
out vec3 vWorldPos;
out vec3 vWorldNormal;
out float vLinearDepth;

void main() {
  vec3 scale = vec3(1.0,0.85,1.0);
  vec4 worldPos = vec4(iCenterRadius.xyz + aPos * iCenterRadius.w * scale, 1.0);
  vColorRatio = iColorRatio;
  vPulsePersonal = iPulsePersonal;
  vec4 viewPos = uView * worldPos;
  vLocalPos = aPos;
  vWorldPos = worldPos.xyz;
  vWorldNormal = safeNormalize(aNormal / scale);
  vLinearDepth = clamp(length(viewPos.xyz) / 160.0, 0.0, 1.0);
  gl_Position = uViewProj * worldPos;
}

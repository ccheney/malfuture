#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec3 aColor;
layout(location = 4) in vec3 aFlags; // x: emissiveBoost, y: alpha, z: mode

uniform mat4 uViewProj;
uniform mat4 uView;

out vec2 vUv;
out vec3 vColor;
out vec3 vFlags;
out float vLinearDepth;
out float vSkipDepth;
out vec2 vRadarParam;
out vec3 vWorldPos;

void main() {
  vec4 worldPos = vec4(aPos, 1.0);
  vec4 viewPos = uView * worldPos;
  vUv = aUv;
  vColor = aColor;
  vFlags = aFlags;
  vLinearDepth = clamp(length(viewPos.xyz) / 160.0, 0.0, 1.0);
  vSkipDepth = aNormal.x;
  vRadarParam = aNormal.yz;
  vWorldPos = worldPos.xyz;
  gl_Position = uViewProj * worldPos;
}

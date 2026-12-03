#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec3 aColor; // r: isFord, g: shoreProx, b: depth
layout(location = 4) in vec3 aFlags;

uniform mat4 uViewProj;
uniform mat4 uView;
uniform float uTime;

out vec3 vWorldPos;
out vec3 vWorldNormal;
out vec3 vViewPos;
out vec3 vViewNormal;
out vec2 vUv;
out vec3 vColor;
out vec3 vFlags;

void main() {
  float shoreDamp = 1.0 - clamp(aColor.g, 0.0, 1.0) * 0.72;
  float waveAmp = mix(0.032, 0.016, clamp(aColor.r, 0.0, 1.0)) * shoreDamp;
  float wDisp = sin(aPos.x * 0.72 + uTime * 2.15) * cos(aPos.z * 0.64 - uTime * 1.75) * waveAmp;
  vec3 pos = aPos + vec3(0.0, wDisp, 0.0);

  float dx = cos(aPos.x * 0.72 + uTime * 2.15) * 0.72 * cos(aPos.z * 0.64 - uTime * 1.75) * waveAmp;
  float dz = -sin(aPos.x * 0.72 + uTime * 2.15) * sin(aPos.z * 0.64 - uTime * 1.75) * 0.64 * waveAmp;
  vec3 worldN = normalize(vec3(-dx, 1.0, -dz));

  vec4 worldPos = vec4(pos, 1.0);
  vec4 viewPos = uView * worldPos;
  vWorldPos = worldPos.xyz;
  vWorldNormal = worldN;
  vViewPos = viewPos.xyz;
  vViewNormal = normalize(mat3(uView) * worldN);
  vUv = aUv;
  vColor = aColor;
  vFlags = aFlags;
  gl_Position = uViewProj * worldPos;
}

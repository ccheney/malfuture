#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 5) in vec4 iPosScale;
layout(location = 6) in vec4 iRotPhaseType;

uniform mat4 uLightViewProj;
uniform float uPropHeightScale;

void main() {
  float c = cos(iRotPhaseType.x);
  float s = sin(iRotPhaseType.x);
  float hScale = uPropHeightScale > 0.01 ? uPropHeightScale : 1.0;
  vec3 p = vec3(aPos.x, aPos.y * hScale, aPos.z) * iPosScale.w;
  vec3 rotPos = vec3(p.x * c + p.z * s, p.y, -p.x * s + p.z * c);
  vec3 worldPos = rotPos + iPosScale.xyz;
  gl_Position = uLightViewProj * vec4(worldPos, 1.0);
}

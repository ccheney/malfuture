#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec3 aColor;
layout(location = 4) in vec3 aFlags;

uniform mat4 uViewProj;
uniform mat4 uView;

out vec3 vWorldPos;
out vec3 vWorldNormal;
out vec3 vViewPos;
out vec3 vViewNormal;
out vec2 vUv;
out vec3 vColor;
out vec3 vFlags;

void main() {
  vec4 worldPos = vec4(aPos, 1.0);
  vec4 viewPos = uView * worldPos;
  vWorldPos = worldPos.xyz;
  vWorldNormal = normalize(aNormal);
  vViewPos = viewPos.xyz;
  vViewNormal = normalize(mat3(uView) * aNormal);
  vUv = aUv;
  vColor = aColor;
  vFlags = aFlags;
  gl_Position = uViewProj * worldPos;
}

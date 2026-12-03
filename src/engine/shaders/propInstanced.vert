#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec3 aColor;
layout(location = 4) in vec3 aFlags;
layout(location = 5) in vec4 iPosScale;     // wx, wy, wz, scale
layout(location = 6) in vec4 iRotPhaseType; // yaw, seed, 0, objectId

uniform mat4 uViewProj;
uniform mat4 uView;
uniform float uPropHeightScale;

out vec3 vWorldPos;
out vec3 vLocalPos;
out vec3 vLocalNormal;
out vec3 vWorldNormal;
out vec3 vViewPos;
out vec3 vViewNormal;
out vec3 vColor;
out vec3 vFlags;
out float vSeed;
out float vStyleIdx;
out float vObjectId;

void main() {
  float yaw = iRotPhaseType.x;
  float c = cos(yaw);
  float s = sin(yaw);
  float hScale = uPropHeightScale > 0.01 ? uPropHeightScale : 1.0;

  vec3 scaledPos = vec3(aPos.x, aPos.y * hScale, aPos.z) * iPosScale.w;
  vec3 rotPos = vec3(scaledPos.x * c + scaledPos.z * s, scaledPos.y, -scaledPos.x * s + scaledPos.z * c);
  vec3 worldPos = rotPos + iPosScale.xyz;

  vec3 adjN = normalize(vec3(aNormal.x, aNormal.y / hScale, aNormal.z));
  vec3 rotN = vec3(adjN.x * c + adjN.z * s, adjN.y, -adjN.x * s + adjN.z * c);
  vec3 worldN = normalize(rotN);
  vec4 viewPos = uView * vec4(worldPos, 1.0);

  vLocalPos = scaledPos;
  vLocalNormal = adjN;
  vWorldPos = worldPos;
  vWorldNormal = worldN;
  vViewPos = viewPos.xyz;
  vViewNormal = normalize(mat3(uView) * worldN);
  vColor = aColor;
  vFlags = aFlags;
  vSeed = iRotPhaseType.y;
  vStyleIdx = iRotPhaseType.z;
  vObjectId = iRotPhaseType.w;

  gl_Position = uViewProj * vec4(worldPos, 1.0);
}

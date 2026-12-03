#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec3 aColor;
layout(location = 4) in vec3 aFlags;
layout(location = 5) in vec4 iPosScale;     // wx, wy, wz, scale
layout(location = 6) in vec4 iRotPhaseType; // yaw, phase, type (0=viridian, 1=voltaic, 2 or 3=starfire), objectId

uniform mat4 uViewProj;
uniform mat4 uView;
uniform float uTime;

out vec3 vWorldPos;
out vec3 vWorldNormal;
out vec3 vViewPos;
out vec3 vViewNormal;
out vec3 vColor;
out vec3 vFlags;
out float vPhase;
out float vType;
out float vObjectId;
out float vLocalY;

void main() {
  float yaw = iRotPhaseType.x;
  float c = cos(yaw);
  float s = sin(yaw);

  float isStarfire = step(1.5, iRotPhaseType.z);
  float starShimmer = 1.0 + isStarfire * (0.045 * sin(uTime * 4.4 + iRotPhaseType.y * 6.283 + aPos.y * 2.8));
  vec3 scaledPos = aPos * (iPosScale.w * starShimmer);
  vec3 rotPos = vec3(scaledPos.x * c - scaledPos.z * s, scaledPos.y, scaledPos.x * s + scaledPos.z * c);
  vec3 worldPos = rotPos + iPosScale.xyz;

  vec3 rotN = vec3(aNormal.x * c - aNormal.z * s, aNormal.y, aNormal.x * s + aNormal.z * c);
  vec3 worldN = normalize(rotN);
  vec4 viewPos = uView * vec4(worldPos, 1.0);

  vWorldPos = worldPos;
  vWorldNormal = worldN;
  vViewPos = viewPos.xyz;
  vViewNormal = normalize(mat3(uView) * worldN);
  vColor = aColor;
  vFlags = aFlags;
  vPhase = iRotPhaseType.y;
  vType = iRotPhaseType.z;
  vObjectId = iRotPhaseType.w;
  vLocalY = aPos.y;

  gl_Position = uViewProj * vec4(worldPos, 1.0);
}

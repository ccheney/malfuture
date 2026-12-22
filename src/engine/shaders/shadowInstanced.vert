#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 2) in vec2 aUv;
layout(location = 4) in vec3 aFlags;
layout(location = 5) in vec4 iPosScale;
layout(location = 6) in vec4 iRotPhaseType;

uniform mat4 uLightViewProj;
uniform float uPropHeightScale;
uniform vec2 uTimeOfficeHands;
uniform float uTime;

void main() {
  float seed = iRotPhaseType.y;
  bool isDeadStyle = abs(iRotPhaseType.z - 10.0) < 0.5;
  int spinPart = isDeadStyle ? 0 : int(floor(aFlags.y / 10.0 + 0.05));
  vec3 animPos = aPos;
  if (spinPart == 5) {
    animPos.y += 0.046 * sin(uTime * 1.68 + seed) + 0.025 * sin(uTime * 2.753 + seed * 1.24);
  } else if (spinPart == 4 || spinPart == 6 || spinPart == 7) {
    float ang = spinPart == 6 ? uTimeOfficeHands.x : spinPart == 7 ? uTimeOfficeHands.y :
      sin(uTime * 2.15 + seed + aUv.x) * (0.09 + 0.055 * sin(uTime * 0.62 + seed));
    float cs = cos(ang);
    float sn = sin(ang);
    vec2 rel = animPos.xy - aUv;
    animPos.x = aUv.x + rel.x * cs - rel.y * sn;
    animPos.y = aUv.y + rel.x * sn + rel.y * cs;
  } else if (spinPart == 1) {
    float ang = uTime * 1.45 + seed * 1.73;
    float cs = cos(ang);
    float sn = sin(ang);
    vec2 rel = animPos.xy - aUv;
    animPos.x = aUv.x + rel.x * cs - rel.y * sn;
    animPos.y = aUv.y + rel.x * sn + rel.y * cs;
  } else if (spinPart == 2) {
    float ang = uTime * 0.95 + seed * 2.31;
    float cs = cos(ang);
    float sn = sin(ang);
    vec2 rel = animPos.xz - aUv;
    animPos.x = aUv.x + rel.x * cs + rel.y * sn;
    animPos.z = aUv.y - rel.x * sn + rel.y * cs;
  } else if (spinPart == 3) {
    float ang = sin(uTime * 0.38 + seed * 1.91) * 0.52;
    float cs = cos(ang);
    float sn = sin(ang);
    vec2 rel = animPos.xz - aUv;
    animPos.x = aUv.x + rel.x * cs + rel.y * sn;
    animPos.z = aUv.y - rel.x * sn + rel.y * cs;
  }

  float c = cos(iRotPhaseType.x);
  float s = sin(iRotPhaseType.x);
  float hScale = uPropHeightScale > 0.01 ? uPropHeightScale : 1.0;
  vec3 p = vec3(animPos.x, animPos.y * hScale, animPos.z) * iPosScale.w;
  vec3 rotPos = vec3(p.x * c + p.z * s, p.y, -p.x * s + p.z * c);
  vec3 worldPos = rotPos + iPosScale.xyz;
  gl_Position = uLightViewProj * vec4(worldPos, 1.0);
}

#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 3) in vec3 aColor;
layout(location = 4) in vec3 aFlags;
layout(location = 14) in vec4 aCorners;

layout(location = 5) in vec4 iModelRow0;
layout(location = 6) in vec4 iModelRow1;
layout(location = 7) in vec4 iModelRow2;
layout(location = 8) in vec4 iFacPrimary_ObjId;
layout(location = 9) in vec4 iPalette_Flash_Emissive;
layout(location = 10) in vec4 iVetTrim_VetRank;
layout(location = 11) in vec4 iTint_BuildProg;
layout(location = 12) in vec4 iSnowStealth;

// @include ./commonUbo.glsl

out vec4 vWorldPos_Snow;
out vec4 vLocalPos_Stealth;
out vec3 vLocalNormal;
out vec3 vWorldNormal;
out vec3 vColor;
out vec3 vFlags;
out vec4 vCorners;
flat out vec4 vFacPrimary_ObjId;
flat out vec4 vFacSecondary_HitFlash;
flat out vec4 vFacAccent_Emissive;
flat out vec4 vTint_BuildProg;
flat out vec4 vVetTrim_VetRank;
flat out vec2 vFracture;

vec3 swatch(float packedRgb) {
  return vec3((uvec3(uint(packedRgb)) >> uvec3(0, 8, 16)) & 255u) / 255.0;
}

void main() {
  vec4 p4 = vec4(aPos, 1.0);
  vec4 worldPos = vec4(dot(iModelRow0, p4), dot(iModelRow1, p4), dot(iModelRow2, p4), 1.0);

  vec3 c0 = vec3(iModelRow0.x, iModelRow1.x, iModelRow2.x);
  vec3 c1 = vec3(iModelRow0.y, iModelRow1.y, iModelRow2.y);
  vec3 c2 = vec3(iModelRow0.z, iModelRow1.z, iModelRow2.z);
  vec3 adj0 = cross(c1, c2);
  vec3 adj1 = cross(c2, c0);
  vec3 adj2 = cross(c0, c1);
  float det = dot(c0, adj0);
  vec3 worldN = abs(det) > 1e-12
    ? safeNormalize((mat3(adj0, adj1, adj2) * aNormal) * (det >= 0.0 ? 1.0 : -1.0))
    : safeNormalize(aNormal);


  vWorldPos_Snow = vec4(worldPos.xyz, iSnowStealth.x);
  vLocalPos_Stealth = vec4(aPos, iSnowStealth.y);
  vLocalNormal = safeNormalize(aNormal);
  vWorldNormal = worldN;
  vColor = aColor;
  vFlags = aFlags;
  vCorners = aCorners.xyz == vec3(0.0) && aCorners.w == 1.0 ? vec4(0.0) : aCorners;
  vFacPrimary_ObjId = iFacPrimary_ObjId;
  vFacSecondary_HitFlash = vec4(swatch(iPalette_Flash_Emissive.x), iPalette_Flash_Emissive.z);
  vFacAccent_Emissive = vec4(swatch(iPalette_Flash_Emissive.y), iPalette_Flash_Emissive.w);
  vTint_BuildProg = iTint_BuildProg;
  vVetTrim_VetRank = iVetTrim_VetRank;
  vFracture = iSnowStealth.zw;

  gl_Position = uViewProj * worldPos;
}

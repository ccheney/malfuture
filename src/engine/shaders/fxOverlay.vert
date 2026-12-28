#version 300 es
precision highp float;

// @include ./commonUbo.glsl

layout(location = 0) in vec2 aUv;
layout(location = 1) in vec3 iCorner0;
layout(location = 2) in vec3 iCorner1;
layout(location = 3) in vec3 iCorner2;
layout(location = 4) in vec3 iCorner3;
layout(location = 5) in vec3 iColor;
layout(location = 6) in vec3 iFlags; // emissive boost, alpha, mode
layout(location = 7) in vec3 iParams; // depth override, radar parameters

out vec2 vUv;
out vec3 vColor;
out vec3 vFlags;
out float vLinearDepth;
out float vSkipDepth;
out vec2 vRadarParam;
out vec3 vWorldPos;
flat out vec3 vCentre; // of the card
flat out vec2 vHalf;   // half its width and height

void main() {
  vec3 corner = gl_VertexID == 0 ? iCorner0 : gl_VertexID == 1 ? iCorner1 :
                gl_VertexID == 2 ? iCorner2 : iCorner3;
  vec4 worldPos = vec4(corner, 1.0);
  vec4 viewPos = uView * worldPos;
  vUv = aUv;
  vColor = iColor;
  vFlags = iFlags;
  vLinearDepth = clamp(length(viewPos.xyz) / 160.0, 0.0, 1.0);
  vSkipDepth = iParams.x;
  vRadarParam = iParams.yz;
  vWorldPos = worldPos.xyz;
  vCentre = (iCorner0 + iCorner2) * 0.5;
  vHalf = 0.5 * vec2(distance(iCorner0, iCorner1), distance(iCorner0, iCorner3));
  gl_Position = uViewProj * worldPos;
}

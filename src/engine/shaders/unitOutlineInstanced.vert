#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 5) in vec4 iModelRow0;
layout(location = 6) in vec4 iModelRow1;
layout(location = 7) in vec4 iModelRow2;
layout(location = 8) in vec4 iOutlineCol_ObjId;

// @include ./commonUbo.glsl
uniform vec2 uOutlineRadiusNdc;

out float vLinearDepth;
flat out vec4 vOutlineCol_ObjId;

const vec2 OUTLINE_DIRS[8] = vec2[8](
  vec2(1.0, 0.0),
  vec2(0.70710678, 0.70710678),
  vec2(0.0, 1.0),
  vec2(-0.70710678, 0.70710678),
  vec2(-1.0, 0.0),
  vec2(-0.70710678, -0.70710678),
  vec2(0.0, -1.0),
  vec2(0.70710678, -0.70710678)
);

void main() {
  vec2 dir = OUTLINE_DIRS[gl_InstanceID & 7];

  vec4 p4 = vec4(aPos, 1.0);
  vec4 worldPos = vec4(dot(iModelRow0, p4), dot(iModelRow1, p4), dot(iModelRow2, p4), 1.0);
  vec4 viewPos = uView * worldPos;
  vec4 clipPos = uViewProj * worldPos;
  clipPos.xy += dir * uOutlineRadiusNdc * clipPos.w;

  vLinearDepth = clamp(length(viewPos.xyz) / 160.0, 0.0, 1.0);
  vOutlineCol_ObjId = iOutlineCol_ObjId;
  gl_Position = clipPos;
}

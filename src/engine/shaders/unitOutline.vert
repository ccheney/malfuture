#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;

uniform mat4 uViewProj;
uniform mat4 uView;
uniform mat4 uModel;
uniform vec2 uOutlineRadiusNdc;

out float vLinearDepth;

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

  vec4 worldPos = uModel * vec4(aPos, 1.0);
  vec4 viewPos = uView * worldPos;
  vec4 clipPos = uViewProj * worldPos;
  clipPos.xy += dir * uOutlineRadiusNdc * clipPos.w;

  vLinearDepth = clamp(length(viewPos.xyz) / 160.0, 0.0, 1.0);
  gl_Position = clipPos;
}

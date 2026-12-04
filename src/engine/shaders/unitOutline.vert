#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;

uniform mat4 uViewProj;
uniform mat4 uView;
uniform mat4 uModel;
uniform vec2 uOutlineRadiusNdc;

out float vLinearDepth;

void main() {
  float ang = float(gl_InstanceID) * 0.78539816339;
  vec2 dir = vec2(cos(ang), sin(ang));

  vec4 worldPos = uModel * vec4(aPos, 1.0);
  vec4 viewPos = uView * worldPos;
  vec4 clipPos = uViewProj * worldPos;
  clipPos.xy += dir * uOutlineRadiusNdc * clipPos.w;

  vLinearDepth = clamp(length(viewPos.xyz) / 160.0, 0.0, 1.0);
  gl_Position = clipPos;
}

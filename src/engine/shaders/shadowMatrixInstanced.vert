#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 5) in vec4 iModelRow0;
layout(location = 6) in vec4 iModelRow1;
layout(location = 7) in vec4 iModelRow2;

uniform mat4 uLightViewProj;

void main() {
  vec4 p4 = vec4(aPos, 1.0);
  vec3 worldPos = vec3(dot(iModelRow0, p4), dot(iModelRow1, p4), dot(iModelRow2, p4));
  gl_Position = uLightViewProj * vec4(worldPos, 1.0);
}

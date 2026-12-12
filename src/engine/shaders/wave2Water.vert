#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 2) in vec2 aWind;
layout(location = 3) in vec3 aColor; // r: isFord, g: shoreProx, b: depth
layout(location = 4) in vec2 aInward;

// @include ./commonUbo.glsl

out vec3 vWorldPos;
out vec3 vWorldNormal;
out vec3 vViewPos;
out vec3 vViewNormal;
out vec2 vWind;
out vec2 vPhase;
out vec3 vColor;
out vec3 vBank;

void main() {
  // Carry the unwrapped phases across triangles. Both swells move downwind,
  // with a cross sea that alternately reinforces and flattens the long one.
  vec2 across = vec2(-aWind.y, aWind.x);
  vWind = vec2(dot(aPos.xz, aWind), dot(aPos.xz, across));
  vec2 k = vec2(0.711, 0.492);
  vPhase = vec2(vWind.x * 0.982, dot(vWind, k)) - uTime * vec2(1.873, 1.317);
  float shelter = (1.0 - aColor.g * 0.80) * (1.0 - aColor.r * 0.74);
  float height = min(0.079, aColor.b * 0.77) * shelter * (0.79 + 0.21 * uWeatherWetness);
  vec2 amp = height * vec2(0.68, 0.32);
  vec2 slope = -sin(vPhase) * amp;
  vec2 gradient = aWind * (0.982 * slope.x + k.x * slope.y) + across * (k.y * slope.y);
  vec3 worldN = safeNormalize(vec3(-gradient.x, 1.0, -gradient.y));
  vec4 worldPos = vec4(aPos + vec3(0.0, dot(cos(vPhase), amp), 0.0), 1.0);
  vec4 viewPos = uView * worldPos;
  vWorldPos = worldPos.xyz;
  vWorldNormal = worldN;
  vViewPos = viewPos.xyz;
  vViewNormal = safeNormalize(mat3(uView) * worldN);
  vColor = aColor;
  vBank = vec3(aInward, dot(aInward, aPos.xz));
  gl_Position = uViewProj * worldPos;
}

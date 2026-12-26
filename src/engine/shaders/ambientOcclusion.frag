#version 300 es
precision highp float;

// How much of the open sky each surface point sees. Corners, seams and the foot of a wall see little of it.
in vec2 vUv;

uniform float uReach; // world units

// @include ./screenSpace.glsl

out vec4 outColor;

const int TAPS = 12;

void main() {
  outColor = vec4(1.0);
  vec4 here = surfaceAt(vUv);
  if (isSpace(here)) return;
  vec3 P = viewPosition(vUv, here.z);
  vec3 N = decodeViewNormal(here.xy);

  // The reach on screen, kept between a few pixels and a tenth of the picture.
  vec2 size = vec2(textureSize(uNormalDepthIdTex, 0));
  float radius = clamp(uReach / (-P.z * uViewRay.y) * 0.5, 5.0 / size.y, 0.10);
  vec2 disc = vec2(radius * size.y / size.x, radius);
  float turn = ignNoise(floor(gl_FragCoord.xy)) * 6.2831853;
  float reach2 = uReach * uReach;
  // Half-float distances step by a few hundredths of a unit far away. Lean past that, or flat ground speckles.
  float slack = 0.02 + 0.0011 * length(P);

  float closed = 0.0;
  for (int i = 0; i < TAPS; i++) {
    float r = sqrt((float(i) + 0.5) / float(TAPS));
    float a = turn + float(i) * 2.3999632;
    vec2 uv = vUv + vec2(cos(a), sin(a)) * r * disc;
    vec4 there = surfaceAt(uv);
    if (isSpace(there)) continue;
    vec3 v = viewPosition(uv, there.z) - P;
    float d2 = dot(v, v);
    float near = max(1.0 - d2 / reach2, 0.0);
    closed += near * max(dot(v, N) - slack, 0.0) / sqrt(d2 + 0.01);
  }
  float open = 1.0 - clamp(closed * (2.6 / float(TAPS)), 0.0, 1.0);
  outColor = vec4(open, open, open, 1.0);
}

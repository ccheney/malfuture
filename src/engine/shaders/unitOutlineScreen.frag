#version 300 es
precision highp float;
precision highp int;

// @include ./commonUbo.glsl
// @include ./displayLight.glsl
// @include ./overlayLight.glsl

in vec2 vUv;
uniform sampler2D uNormalDepthIdTex;
uniform sampler2D uColorTex;
uniform vec3 uOutlinePalette[16];
uniform vec2 uOutlineRadiusNdc;
// @include ./lens.glsl
out vec4 outColor;

const vec2 circle[8] = vec2[8](
  vec2(1,0), vec2(0,1), vec2(-1,0), vec2(0,-1),
  vec2(.707,.707), vec2(.707,-.707), vec2(-.707,.707), vec2(-.707,-.707)
);

void main() {
  // Read actual visible fragments. A hidden unit has neither a surface marker nor a silhouette.
  ivec2 size = textureSize(uNormalDepthIdTex, 0);
  ivec2 p = ivec2(bendLight(vUv) * vec2(size));
  vec4 center = texelFetch(uNormalDepthIdTex, p, 0);
  float closest = center.z + (center.w < .001 ? .012 : .0038);
  int palette = -1;
  vec2 radius = max(vec2(1.0), 0.5 * uOutlineRadiusNdc * vec2(size));
  for (int i = 0; i < 8; i++) {
    ivec2 tap = clamp(p + ivec2(round(circle[i] * radius)), ivec2(0), size - 1);
    // RT0 may be RGB10_A2. 1/3 marks a unit on either target. Zero means a cleared texel.
    float marker = texelFetch(uColorTex, tap, 0).a;
    if (abs(marker - 1.0/3.0) > .02) continue;
    vec4 neighbour = texelFetch(uNormalDepthIdTex, tap, 0);
    if (neighbour.z > closest || neighbour.w < .001 || abs(neighbour.w - center.w) < .0015) continue;
    closest = neighbour.z;
    palette = (int(round(neighbour.w * 255.0)) - 1) & 15;
  }
  if (palette < 0) discard;
  outColor = vec4(onScreen(uOutlinePalette[palette], 0.0), 1.0);
}

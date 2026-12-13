#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec3 aColor;
layout(location = 4) in vec3 aFlags;
layout(location = 5) in vec3 aBottomRight;
layout(location = 6) in vec4 aAtlasRect;
layout(location = 7) in vec3 aCorner1;
layout(location = 8) in vec3 aCorner3;

// @include ./commonUbo.glsl

out vec3 vWorldPos;
out vec3 vWorldNormal;
out vec3 vViewPos;
out vec3 vViewNormal;
out vec2 vUv;
out vec3 vColor;
out vec3 vFlags;

void main() {
  // Signs share the shader with smoke and sprites (negative mode). Only signs
  // are vertical rectangles. Pick exact endpoints to retain the old float bits.
  vec3 position = aPos;
  vec3 normal = aNormal;
  vUv = aUv;
  if (aFlags.x >= -0.5) {
    if (aUv.x > 0.5) position.xz = aBottomRight.xz;
    if (aUv.y > 0.5) position.y = aBottomRight.y;
    vUv = vec2(aUv.x > 0.5 ? aAtlasRect.z : aAtlasRect.x,
               aUv.y > 0.5 ? aAtlasRect.w : aAtlasRect.y);
  } else {
    // Pre-bloom billboards keep all four corners at their original float precision.
    if (aUv.y > 0.5) position = aUv.x > 0.5 ? aBottomRight : aCorner3;
    else if (aUv.x > 0.5) position = aCorner1;
    normal = vec3(0.0, 1.0, 0.0);
  }
  vec4 viewPos = uView * vec4(position, 1.0);
  vec3 worldN = safeNormalize(normal);

  vWorldPos = position;
  vWorldNormal = worldN;
  vViewPos = viewPos.xyz;
  vViewNormal = safeNormalize(mat3(uView) * worldN);
  vColor = aColor;
  vFlags = aFlags;

  gl_Position = uViewProj * vec4(position, 1.0);
}

// Finish of a model's skin, read from the carved layers behind the ground art (see surfaceRelief.ts).
// Sheet metal is dented, scratched and rubbed. Cast walls are pitted, cracked and streaked by rain.
uniform highp sampler2DArray uTerrainDetail;

const float SURFACE_METAL = 8.0;
const float SURFACE_PLASTER = 9.0;

// Screen derivatives of both positions. Take them at the top of main(), before anything branches.
struct SkinFrame {
  vec3 localX;
  vec3 localY;
  vec3 worldX;
  vec3 worldY;
};

// Sets the relief and roughness that computeComicLighting reads, and returns the paint with its grime.
// `span` is how many model units one tile covers.
vec3 weatherSkin(vec3 paint, vec3 local, vec3 localN, vec3 worldN, SkinFrame frame, float metal, float span, float seed) {
  vec3 dx = frame.localX;
  vec3 dy = frame.localY;
  // Use the one plane that faces the surface. Blending three would blur the scratches it is there to show.
  vec3 a = abs(localN);
  bool flatTop = a.y >= max(a.x, a.z);
  bool sideX = a.x > a.z;
  vec2 uv = flatTop ? local.xz : sideX ? local.zy : local.xy;
  vec2 du = flatTop ? dx.xz : sideX ? dx.zy : dx.xy;
  vec2 dv = flatTop ? dy.xz : sideX ? dy.zy : dy.xy;
  float layer = metal > 0.5 ? SURFACE_METAL : SURFACE_PLASTER;
  vec4 skin = textureGrad(uTerrainDetail, vec3(uv / span + seed * vec2(0.37, 0.71), layer), du / span, dv / span);
  vec2 slope = skin.rg * 2.0 - 1.0;

  // Tangents straight from the screen, so no mesh has to carry them.
  vec3 px = cross(worldN, frame.worldX);
  vec3 py = cross(frame.worldY, worldN);
  vec3 tangent = py * du.x + px * dv.x;
  vec3 bitangent = py * du.y + px * dv.y;
  float size = max(dot(tangent, tangent), dot(bitangent, bitangent));
  gRelief = (tangent * slope.x + bitangent * slope.y) * inversesqrt(max(size, 1e-12)) * (metal > 0.5 ? 0.85 : 0.75);

  float grime = smoothstep(0.46, 0.86, skin.a);
  float bare = 1.0 - smoothstep(0.10, 0.34, skin.a);
  gRough = mix(skin.b, mix(0.24, 0.80, skin.b), step(0.5, metal));
  // Dirt settles low on a wall and in the lee of its details. Clean paint keeps the team colour.
  paint *= mix(vec3(1.0), vec3(0.78, 0.765, 0.75), grime * mix(0.85, 0.62, metal));
  return paint * (1.0 + 0.07 * bare);
}

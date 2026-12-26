// A balanced cinema key + camera-axis wrap fill keeps faces, hands, and coats
// cleanly readable under roofs, in profiles, and in wide shots without crushing to black.
uniform float uStoryKey;
// @include ./caustics.glsl
vec3 storyFill(vec3 lit, vec3 paint, vec3 n, vec3 world, float distanceToLens) {
  if (uStoryKey < 0.5) return lit;
  float key = dot(n, normalize(vec3(-0.22, 0.48, 0.85)));
  float wrap = max(0.0, n.z * 0.72 + n.y * 0.35 + 0.28);
  float band = smoothstep(0.12, 0.24, key) * 0.78 + 0.38 * smoothstep(0.68, 0.80, key);
  float rim = smoothstep(0.58, 0.76, 1.0 - max(n.z, 0.0)) * smoothstep(-0.25, 0.45, n.y);
  float near = 1.0 - smoothstep(48.0, 128.0, distanceToLens);
  vec3 cool = vec3(0.54, 0.60, 0.69) + vec3(0.16, 0.17, 0.19) * wrap;
  vec3 warm = vec3(0.38, 0.34, 0.29) * band;
  vec3 fill = paint * (cool + warm) * (1.0 - 0.24 * uWeatherNight);
  vec3 result = mix(lit, max(lit, fill) + vec3(0.045, 0.062, 0.075) * rim * (1.0 - 0.45 * uWeatherNight), near);
  if (uStoryKey > 1.5) {
    // The surface overhead plays on everything that faces it.
    float up = max(dot(n, normalize(vec3(uView[1][0], uView[1][1], uView[1][2]))), 0.0);
    result += (paint * 0.7 + 0.12) * vec3(0.42, 0.86, 0.80) * (caustics(world.xz * 1.3 + world.y * 0.4, uTime) * up * 0.55);
    // Underwater, red falls off first and the far wall dissolves in silt.
    vec3 transmission = exp(-distanceToLens * vec3(.194,.073,.056));
    result = mix(vec3(.052,.273,.314),result,transmission);
  }
  return result;
}

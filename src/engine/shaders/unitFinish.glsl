// Folded stainless steel (-1) and coated glass (-2) use the otherwise unused
// negative range of the faction mask. The narrow horizon reflections move
// across the actual facets with the camera, with crisp cel highlights.
vec3 mobileFinish(vec3 lit, vec3 paint, vec3 normal, vec3 local, vec3 world, float mask, float visible) {
  float day = 1.0 - 0.76 * uWeatherNight;
  float vertical = 1.0 - smoothstep(0.38, 0.89, abs(normal.y));
  vec3 bounced = paint * vec3(0.23,0.235,0.27) * (0.26 + 0.74 * vertical);
  if (mask > -0.5) return lit + bounced * day * visible;
  vec3 ray = reflect(safeNormalize(world-uCameraPos), normal);
  float sweep = dot(ray.xz,vec2(0.72,-0.29)) + 0.26*local.z + local.y*0.84;
  vec3 reflected;
  if (mask < -1.5) {
    float stripe = fract(sweep*1.85 + local.x*0.71);
    float streak = smoothstep(0.50,0.54,stripe)*(1.0-smoothstep(0.72,0.75,stripe));
    reflected = paint * (0.70 + 0.33*smoothstep(-0.22,0.64,ray.y));
    reflected += vec3(0.095,0.148,0.19) * (0.26+streak*0.74);
  } else {
    float horizon = smoothstep(0.10,0.19,ray.y + local.y*0.9);
    float reflection = fract(0.53*sweep + local.x*0.69 + local.z*0.25);
    float band = smoothstep(0.18,0.4,reflection) - smoothstep(0.44,0.69,reflection);
    float shoulder = smoothstep(0.70,0.74,reflection) - smoothstep(0.74,0.88,reflection);
    vec3 sky = mix(vec3(0.69,0.72,0.78),vec3(0.98,1.0,1.03),horizon);
    reflected = paint * sky * vec3(1.02,0.997,0.956) + vec3(0.087,0.083,0.073)*band
              - vec3(0.051,0.043,0.037)*shoulder;
  }
  return mix(lit, reflected, visible * day * (mask < -1.5 ? 0.78 : 0.75));
}

// Glowing parts are drawn in two flat steps: facets turned away keep a deeper version of the
// colour, so a lit dome still reads as round.
vec3 lampPaint(vec3 paint, vec3 viewN, vec3 viewPos) {
  float facing = dot(viewN, -safeNormalize(viewPos));
  float luma = dot(paint, vec3(0.2126, 0.7152, 0.0722));
  vec3 deep = max(luma + (paint - luma) * 1.35, vec3(0.0)) * 0.70;
  return mix(deep, paint, smoothstep(0.52, 0.60, facing));
}

// A balanced cinema key + camera-axis wrap fill keeps faces, hands, and coats
// cleanly readable under roofs, in profiles, and in wide shots without crushing to black.
uniform float uStoryKey;
vec3 storyFill(vec3 lit, vec3 paint, vec3 n, float distanceToLens) {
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
    // Underwater, red falls off first and the far wall dissolves in silt.
    vec3 transmission = exp(-distanceToLens * vec3(.194,.073,.056));
    result = mix(vec3(.052,.273,.314),result,transmission);
  }
  return result;
}

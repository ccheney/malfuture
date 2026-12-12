// MeshBuilder packs the lamp pattern into the tens digit. Evaluate it only on lamp
// pixels. Movement stays local to the assembly, even as the camera pans or rotates.
float meshLamp(float flags, vec3 world, vec3 local, float rank, float power) {
  float mode = floor(flags * 0.1 + 0.001);
  float raw = max(flags - mode * 10.0, 0.0);
  if (rank != -1.0 || power < 0.25) return raw;
  vec2 origin = world.xz - local.xz;
  float phase = fract(dot(origin, vec2(0.127, 0.243)));
  // Shorter runs than city streets. Progress along a hangar ramp or a vertical conduit.
  vec3 track = vec3(local.x, local.y, local.z + local.y * 0.85);
  if (mode == 2.0) track.xz = vec2(0.0, local.z * 4.8 + abs(local.x) * 2.5);
  float cadence = evaluateLamp(int(mode), uTime, track, local, phase, phase);
  return raw * mix(1.0, cadence, 0.86);
}

// A cool secondary fill separates dark wall planes and inset ribs without
// softening the sun-facing cel bands. Preserve night lighting and fog memory.
vec3 architecturalFill(vec3 lit, vec3 paint, vec3 normal, float visible) {
  float turn = dot(normal, vec3(-0.73, 0.0, 0.68));
  float facing = 0.62 + 0.38 * smoothstep(0.06, 0.22, turn);
  float wall = 1.0 - smoothstep(0.4, 0.9, abs(normal.y));
  vec3 fill = paint * vec3(0.20, 0.21, 0.24);
  return lit + fill * wall * facing * visible * (1.0 - 0.66 * uWeatherNight);
}

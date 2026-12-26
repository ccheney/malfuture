// Sunlight gathered by the waves overhead: a net of bright threads that drifts, stretches and knots.
// Two nets slide across each other, and where their threads meet the light doubles.
float lightNet(vec2 p, float t) {
  float gap = 1.0;
  for (int i = 0; i < 3; i++) {
    p = mat2(0.80, 0.60, -0.60, 0.80) * p * 1.21 + vec2(sin(p.y * 1.10 + t), cos(p.x * 1.30 - t * 0.83)) * 0.62;
    gap = min(gap, abs(sin(p.x) + cos(p.y * 0.93)) * (0.55 + 0.20 * float(i)));
  }
  return 1.0 - smoothstep(0.0, 0.30, gap);
}

float caustics(vec2 world, float time) {
  float a = lightNet(world * 1.55, time * 0.90);
  float b = lightNet(world.yx * 1.18 + 7.3, 11.0 - time * 0.71);
  return a * 0.42 + b * 0.30 + a * b * 0.95;
}

// Brushwork that follows the model: a lighter stroke along hard corners, chipped paint on worn
// ones, and a thin inset seam. Corner distances come from meshEdges.ts. A mesh without them reads
// as having no corners.
const float EDGE_RANGE = 16.0;

float cornerDistance(vec3 corners) {
  vec3 d = EDGE_RANGE * (1.0 - corners);
  return min(d.x, min(d.y, d.z));
}

// 1 once a model is so far off that its parts are only pixels wide. The compositor thins its ink by it.
float partsAreFine(float px) {
  return smoothstep(0.012, 0.040, px);
}

// Black paint swallows the ink drawn on it, so the darkest tones settle on a cool slate instead.
vec3 liftBlacks(vec3 paint) {
  float luma = dot(paint, vec3(0.2126, 0.7152, 0.0722));
  return paint + vec3(0.070, 0.078, 0.098) * (1.0 - smoothstep(0.02, 0.22, luma));
}

// `px` is the size of one pixel in model units. Strokes never get thinner than a pixel, so they
// hold steady at match zoom, and the fine marks fade out before they can shimmer.
vec3 paintEdges(vec3 paint, float d, float px, vec3 local, vec3 n, float metal) {
  float luma = dot(paint, vec3(0.2126, 0.7152, 0.0722));
  float near = 1.0 - smoothstep(0.016, 0.040, px);
  float grain = fogNoise3(local * 6.3 + 3.7);
  float fine = near > 0.01 ? fogNoise3(local * 23.0) : 0.5;

  // Panel seam a hand's width inside the corner, broken up so it looks drawn.
  float seam = smoothstep(0.012 + px, 0.004, abs(d - 0.115 - (grain - 0.5) * 0.012));
  paint *= 1.0 - 0.46 * seam * near * metal * smoothstep(0.24, 0.40, grain + fine * 0.25);

  // Corners facing the sky catch the light, corners facing the ground stay quiet.
  float lift = 0.42 + 0.58 * smoothstep(-0.35, 0.55, n.y);
  float width = max(0.020 + 0.016 * grain, px * 0.85);
  float stroke = 1.0 - smoothstep(width, width + px * 0.9 + 0.004, d);
  vec3 bright = paint * 1.42 + (0.075 + 0.05 * luma);
  paint = mix(paint, bright, stroke * lift * mix(0.62, 0.80, near));

  // Paint knocked off the corner down to primer and bare steel.
  float reach = metal * near * smoothstep(0.62, 0.86, grain * 0.5 + fine * 0.5) * 0.075;
  float chip = step(d, reach) * step(0.001, reach);
  float rim = step(d, reach + 0.014) * step(0.001, reach) - chip;
  paint = mix(paint, vec3(0.56, 0.57, 0.58) * (0.82 + 0.3 * fine), chip * 0.85);
  return paint * (1.0 - 0.42 * rim);
}

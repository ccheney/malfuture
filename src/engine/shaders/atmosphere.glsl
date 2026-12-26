// A thin layer of haze lies over the low ground. The composite works out how much of it the eye looks through,
// pixel by pixel. The small atmosphere picture says how that haze is lit and how it drifts.
const float HAZE_TOP = 11.0;
const float HAZE_FALL = 0.30; // how fast it thins with height

// Haze between the top of the layer and a point the view ray reaches at this height, for a density of 1 at y = 0.
float hazeDepth(vec3 rayDir, float hitY) {
  float low = exp(-HAZE_FALL * clamp(hitY, -2.0, HAZE_TOP));
  return max(low - exp(-HAZE_FALL * HAZE_TOP), 0.0) / (HAZE_FALL * max(-rayDir.y, 0.12));
}

// 1. Obstruction beacons blinking at 40 cycles/minute (40 / 60 = 0.6667 Hz).
// beaconPhase comes from the instance origin and matches the pre-bloom halo sprite.
float blinkBeacon40Cpm(float t, float beaconPhase) {
  float phase = fract(t * 0.6667 + beaconPhase);
  float rise = smoothstep(0.0, 0.08, phase);
  float fall = 1.0 - smoothstep(0.24, 0.42, phase);
  return mix(0.08, 1.48, rise * fall);
}

// 2. Sequential strobes firing in phase order along pylon/utility runs
float blinkSequentialStrobe(float t, vec3 worldPos, float seed) {
  float corridorPhase = dot(worldPos.xz, vec2(0.048, 0.042)) + fract(seed * 0.13) * 0.08;
  float wave = fract(t * 1.15 - corridorPhase);
  float pulse = smoothstep(0.0, 0.05, wave) * (1.0 - smoothstep(0.12, 0.24, wave));
  return mix(0.14, 1.55, pulse);
}

// 3. Dying/flickering neon sign letters
float blinkDyingNeon(float t, vec3 localPos, float seed) {
  float letterCell = floor(localPos.x * 4.2 + 0.5) + floor(localPos.y * 2.6 + 0.5) * 7.0 + floor(localPos.z * 3.1 + 0.5) * 13.0;
  float letterHash = fract(sin(letterCell * 17.31 + seed * 43.17) * 43758.5453);
  if (letterHash < 0.58) {
    return 0.94 + 0.06 * sin(t * 9.0 + letterHash * 19.0);
  }
  if (letterHash > 0.90) {
    float spark = step(0.96, fract(sin(floor(t * 7.0) * 12.9898 + letterHash * 91.7) * 43758.5453));
    return mix(0.05, 0.72, spark);
  }
  float cycle = sin(t * (0.85 + letterHash * 0.9) + letterHash * 37.0);
  float buzz = fract(sin(floor(t * 18.0) * 78.233 + letterHash * 53.1) * 43758.5453);
  float onWindow = smoothstep(-0.25, 0.15, cycle);
  return mix(0.08, 1.18, onWindow * step(0.24, buzz));
}

// 4. Valve indicator lights (double-pulse telemetry heartbeat)
float blinkValveIndicator(float t, vec3 localPos, float seed) {
  float valveHash = fract(sin(dot(floor(localPos * 2.0 + 0.5), vec3(13.7, 29.3, 41.1)) + seed * 11.3) * 43758.5453);
  float cycle = fract(t * 0.8 + valveHash);
  float pip1 = step(0.04, cycle) * (1.0 - step(0.14, cycle));
  float pip2 = step(0.22, cycle) * (1.0 - step(0.32, cycle));
  return mix(0.22, 1.42, max(pip1, pip2));
}

// 5. Traveling energy/fluid pulse down pipeline props
float blinkPipelinePulse(float t, vec3 worldPos, vec3 localPos, float seed) {
  float flowCoord = dot(worldPos.xz, vec2(0.45, 0.45)) + (localPos.x + localPos.z) * 0.25;
  float wave = 0.5 + 0.5 * sin(flowCoord * 3.14159 - t * 3.2 + fract(seed * 0.23) * 1.5);
  float pulse = pow(max(wave, 1e-5), 2.2);
  return mix(0.32, 1.55, pulse);
}

float evaluateLamp(int mode, float t, vec3 worldPos, vec3 localPos, float seed, float beaconPhase) {
  if (mode == 1) return blinkBeacon40Cpm(t, beaconPhase);
  if (mode == 2) return blinkSequentialStrobe(t, worldPos, seed);
  if (mode == 3) return blinkDyingNeon(t, localPos, seed);
  if (mode == 4) return blinkValveIndicator(t, localPos, seed);
  if (mode == 5) return blinkPipelinePulse(t, worldPos, localPos, seed);
  return 1.0;
}

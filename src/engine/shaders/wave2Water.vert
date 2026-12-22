#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aTile;  // x: which of the 3x3 tiles around are land, yz: tile
layout(location = 2) in vec2 aWind;
layout(location = 3) in vec3 aColor; // r: isFord, g: shoreProx, b: depth

// @include ./commonUbo.glsl

// A zero width takes the usual terrain mesh path. An authored basin
// supplies the same water inputs from a strip repeated across its depth.
uniform vec4 uStoryGrid;   // world size, cell count
uniform vec4 uStoryCenter; // world center, clearance above stage floor
uniform vec4 uStoryFlow;   // local +Z direction, map wind
uniform vec4 uStoryPulse;  // local crest position, height, inverse radius, spill drop

out vec3 vWorldPos;
out vec3 vWorldNormal;
out vec3 vViewPos;
out vec3 vViewNormal;
out vec2 vWind;
out vec2 vPhase;
out vec4 vColor;
flat out vec3 vTile;

void main() {
  vec3 pos = aPos;
  vec2 wind = aWind;
  vColor = vec4(aColor, 0.0);
  vec2 gradient = vec2(0.0);
  float height = 0.079;
  bool below = uStoryGrid.x > 0. && uCameraPos.y < uStoryCenter.y;
  if (uStoryGrid.x > 0.0) {
    vec2 size = uStoryGrid.xy;
    vec2 uv = (aPos.xy + vec2(0.0, float(gl_InstanceID))) / uStoryGrid.zw;
    // Reverse the strip when looking up at the water from below. The
    // waterline and ripple phase stay in the same world coordinates.
    if (below) uv.x = 1.0 - uv.x;
    vec2 p = uv * 2.0 - 1.0;
    vec2 local = p * size * 0.5;
    // Round small spills, retaining square walls on pools and quays.
    float spill = uStoryPulse.w > 0.0 ? 0.0 : 1.0 - smoothstep(2.0, 4.0, max(size.x, size.y));
    local *= sqrt(1.0 - 0.5 * spill * p.yx * p.yx);
    vec2 forward = uStoryFlow.xy;
    vec2 right = vec2(forward.y, -forward.x);
    pos = uStoryCenter.xyz;
    pos.xz += right * local.x + forward * local.y;
    // On a newly flooded floor, the trough cannot be deeper than the water.
    if (uStoryCenter.w >= 0.0) height = min(height, uStoryCenter.w);
    wind = uStoryFlow.zw;

    // The field uses weights 1, .29 and 0 at the bank and the first two
    // inland corners. Here the exact distance is known even for tiny pools.
    vec2 bank = min(uv, 1.0 - uv) * size;
    float span = min(size.x, size.y);
    float d = min(bank.x, bank.y) / min(2.0, 0.18 * span);
    float shore = max(0.0, max(1.0 - 0.71 * d, 0.58 - 0.29 * d));
    vColor.rgb = vec3(0.0, shore, min(1.4, 0.013 * span * span));

    // The same sheet pours over a sill. It leaves horizontally, drops
    // under gravity and widens into the pool, plunging cleanly beneath the lower waterline.
    if (uStoryPulse.w > 0.) {
      float travel = uv.y * size.y;
      float run = clamp((travel - 0.12) * 1.38, 0.0, 1.0);
      float rib = 0.048 * sin(local.x * 8.2 + uTime * 9.5)
                + 0.032 * cos(local.x * 14.5 - travel * 5.8 - uTime * 12.0);
      float dropEnv = 1.0 - run * run;
      float plunge = -0.18 * smoothstep(0.62, 1.0, run);
      pos.y += uStoryPulse.w * dropEnv + plunge + rib * smoothstep(0.08, 0.42, travel) * (1.0 - smoothstep(1.2, 2.0, travel));
      gradient -= forward * 2.76 * run * uStoryPulse.w * step(travel, 0.92);
      gradient -= right * (0.38 * cos(local.x * 8.2 + uTime * 9.5)) * smoothstep(0.1, 0.6, travel);
      pos.xz += right * local.x * smoothstep(0.32, 1.4, travel) * 0.82;
      float sillFoam = 0.24 * smoothstep(0.06, 0.34, travel) * (1.0 - smoothstep(0.58, 1.15, travel));
      float boilFoam = 0.68 * smoothstep(0.36, 0.82, travel) * (1.0 - smoothstep(0.96, 1.5, travel));
      vColor.g = 0.0;
      vColor.a = clamp(sillFoam + boilFoam, 0.0, 0.82);
      vColor.b = 0.42;
    }

    // The launch displaces the existing surface into an asymmetric breaking wave:
    // steep curling front face, trailing turbulent wake, and tiled end-wall run-up.
    if (uStoryPulse.y > 0.0) {
      float a = (local.y - uStoryPulse.x) * uStoryPulse.z;
      // Let the sides run out against the walls instead of exposing a cut edge.
      float edge = min(1.0, span * 0.14);
      float t = min(1.0, bank.x / edge);
      float sideMask = smoothstep(0.0, 1.0, t);
      float asym = a > 0.0 ? a * 1.42 : a * 0.78;
      float latChop = 1.0 + 0.085 * sin(local.x * 2.4 + uTime * 3.1)
                    + 0.05 * cos(local.x * 4.8 - uTime * 4.2 + local.y * 0.5);
      float mainWave = exp(-asym * asym);
      float trough = -0.14 * exp(-pow((a - 1.38) * 1.15, 2.0));
      float trailWake = 0.10 * sin(a * 4.2 + uTime * 3.4) * exp(-0.34 * a * a) * smoothstep(0.25, -1.4, a);
      float crestNearWall = smoothstep(size.y * 0.16, size.y * 0.49, uStoryPulse.x);
      float wallZone = smoothstep(0.76, 1.0, uv.y);
      float wallRunup = crestNearWall * wallZone * (0.62 + 0.18 * sin(local.x * 3.9 + uTime * 6.5));
      float peak = uStoryPulse.y * (mainWave * latChop + trough + trailWake + wallRunup);
      float surge = peak * sideMask;
      pos.y += surge;
      // Pitch the steep breaking lip gently forward into the direction of travel.
      float curl = max(0.0, mainWave * sideMask * uStoryPulse.y) * smoothstep(-0.3, 0.55, a);
      pos.xz += forward * (0.12 * curl);
      float dMain = -2.0 * asym * (a > 0.0 ? 1.42 : 0.78) * mainWave * latChop;
      float dWall = crestNearWall * smoothstep(0.74, 0.99, uv.y) * 2.1 / max(size.y, 1.0);
      gradient += forward * ((dMain * uStoryPulse.z + dWall) * uStoryPulse.y * sideMask)
               - right * (sign(local.x) * 6.0 * t * (1.0 - t) * max(0.0, peak) / edge);
      // Keep foam lacy and concentrated on the breaking crest lip and tile impact,
      // preserving deep turquoise-jade water across the wave flanks.
      float lipFoam = smoothstep(0.16, 0.62, uStoryPulse.y * mainWave * sideMask) * exp(-7.2 * (a - 0.14) * (a - 0.14));
      float wakeFoam = smoothstep(0.22, 0.75, uStoryPulse.y) * sideMask
                     * smoothstep(0.32, -0.18, a) * exp(-0.62 * max(0.0, -a))
                     * (0.34 + 0.28 * sin(local.x * 3.6 - local.y * 2.4 + uTime * 3.8));
      float crashFoam = crestNearWall * smoothstep(0.68, 0.98, uv.y) * (0.58 + 0.24 * sin(local.x * 5.4 - uTime * 8.0));
      vColor.a += clamp(lipFoam * 0.88 + wakeFoam * 0.48 + crashFoam * 0.72, 0.0, 0.96);
    }
  }

  // Carry the unwrapped phases across triangles. Both swells move downwind,
  // with a cross sea that alternately reinforces and flattens the long one.
  vec2 across = vec2(-wind.y, wind.x);
  vWind = vec2(dot(pos.xz, wind), dot(pos.xz, across));
  vec2 k = vec2(0.711, 0.492);
  vPhase = vec2(vWind.x * 0.982, dot(vWind, k)) - uTime * vec2(1.873, 1.317);
  float shelter = (1.0 - vColor.g * 0.80) * (1.0 - vColor.r * 0.74);
  height = min(height, vColor.b * 0.77) * shelter * (0.79 + 0.21 * uWeatherWetness);
  vec2 amp = height * vec2(0.68, 0.32);
  vec2 slope = -sin(vPhase) * amp;
  gradient += wind * (0.982 * slope.x + k.x * slope.y) + across * (k.y * slope.y);
  vec3 worldN = safeNormalize(vec3(-gradient.x, 1.0, -gradient.y));
  vec4 worldPos = vec4(pos + vec3(0.0, dot(cos(vPhase), amp), 0.0), 1.0);
  vec4 viewPos = uView * worldPos;
  vWorldPos = worldPos.xyz;
  vWorldNormal = worldN;
  vViewPos = viewPos.xyz;
  vViewNormal = safeNormalize(mat3(uView) * (below ? -worldN : worldN));
  // The map measures its banks per pixel from the tiles around it. An authored basin has the exact
  // distance above, and no tiles.
  vTile = uStoryGrid.x > 0.0 ? vec3(0.0) : aTile;
  if (uStoryGrid.x <= 0.0) vColor.g = 0.0;
  gl_Position = uViewProj * worldPos;
}

#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 2) in vec2 aWind;
layout(location = 3) in vec3 aColor; // r: isFord, g: shoreProx, b: depth
layout(location = 4) in vec2 aInward;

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
out vec3 vBank;

void main() {
  vec3 pos = aPos;
  vec2 wind = aWind;
  vec2 inward = aInward;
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
    inward = vec2(0.0);
    vColor.rgb = vec3(0.0, shore, min(1.4, 0.013 * span * span));

    // The same sheet pours over a sill. It leaves horizontally, drops
    // under gravity and widens into the pool, foaming at the impact.
    if (uStoryPulse.w > 0.) {
      float travel = uv.y * size.y;
      float run = clamp((travel-.16)*1.54,0.,1.);
      pos.y += uStoryPulse.w*(1.-run*run);
      gradient -= forward*3.08*run*uStoryPulse.w*step(travel,.81);
      pos.xz += right * local.x * smoothstep(.48,1.41,travel)*.84;
      vColor.a = .92*smoothstep(.47,.84,travel)*(1.-smoothstep(.88,1.51,travel));
      vColor.b = .108;
    }

    // The launch displaces the existing surface. Its analytic slope
    // bends the highlights and the breaking lip feeds the same foam pass.
    if (uStoryPulse.y > 0.0) {
      float a = (local.y - uStoryPulse.x) * uStoryPulse.z;
      // Let the sides run out against the walls instead of exposing a cut edge.
      float edge = min(1.0, span * 0.15);
      float t = min(1.0, bank.x / edge);
      float peak = uStoryPulse.y * exp(-a * a);
      float surge = peak * smoothstep(0.0, 1.0, t);
      pos.y += surge;
      gradient += forward * (-2.0 * a * uStoryPulse.z * surge)
               - right * (sign(local.x) * 6.0 * t * (1.0 - t) * peak / edge);
      vColor.a += smoothstep(0.0, 0.4, surge) * exp(-13.0 * a * a);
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
  vBank = vec3(inward, dot(inward, pos.xz));
  gl_Position = uViewProj * worldPos;
}

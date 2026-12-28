#version 300 es
precision highp float;
precision highp int;
precision highp sampler3D;

// @include ./commonUbo.glsl
// @include ./displayLight.glsl
// @include ./overlayLight.glsl
// @include ./screenSpace.glsl

in vec2 vUv;

uniform sampler3D uSmokeNoise3D;
uniform sampler2D uColorTex; // its alpha marks units
uniform sampler2D uFogTex;
uniform vec4 uStorm;         // x and z of the middle, height of the cloud base, radius
uniform vec4 uStormState;    // strength, seconds, angle, steps along a ray
uniform vec4 uStormHeads[4]; // the cloud over each recent strike: middle of its base, strength
uniform vec4 uStormCells[8]; // lightning inside the clouds: place, light
uniform vec4 uStormGap;      // where the clouds part for the pointer: middle on the picture, radius, openness

out vec4 outColor;

const float HEAD_REACH = 11.0;
const float TALLEST = 17.0;
// How far the arms wind around the eye, in radians.
const float WIND = 5.2;
const vec3 INK = vec3(0.045, 0.02, 0.12);

mat2 spin(float angle) {
  float s = sin(angle), c = cos(angle);
  return mat2(c, s, -s, c);
}

mat2 stormTurn;
float gap = 0.0;

// Two arms wound around an open eye. `q` turns with the storm.
float arms(vec2 q) {
  float r = length(q) / uStorm.w;
  if (r >= 1.0) return 0.0;
  vec2 a = spin(WIND * r) * q;
  float arm = (a.x * a.x - a.y * a.y) / max(dot(a, a), 1e-3);
  return uStormState.x * smoothstep(1.0, 0.72, r) * smoothstep(0.10, 0.34, r) * (0.52 + 0.48 * arm);
}

// One heap of cloud with a flat foot. The more cover, the higher it towers. Above 0 is inside.
float heap(float cover, float y) {
  float high = y / (3.5 + 9.5 * cover);
  return 1.5 * cover - 0.6 - high * abs(high) - 5.0 * max(0.0, 0.10 - high);
}

vec3 noisePlace(vec3 p) {
  vec2 q = stormTurn * (p.xz - uStorm.xy);
  return vec3(q.x, p.y - 0.42 * uStormState.y, q.y);
}

float cloud(vec3 p) {
  float f = heap(arms(stormTurn * (p.xz - uStorm.xy)), p.y - uStorm.z);
  for (int i = 0; i < 4; i++) {
    vec4 head = uStormHeads[i];
    if (head.w <= 0.0) continue;
    vec2 d = (p.xz - head.xz) / HEAD_REACH;
    f = max(f, heap(head.w * max(0.0, 1.0 - dot(d, d)), p.y - head.y));
  }
  // Parting clouds shrink back to their thickest lobes. They do not turn to glass.
  f -= gap;
  if (f < -1.4) return f;
  vec3 at = noisePlace(p);
  // Big round lobes, with smaller ones growing on them.
  float lobes = textureLod(uSmokeNoise3D, at * 0.034, 0.0).r;
  float knobs = textureLod(uSmokeNoise3D, at * 0.056 + 0.37, 0.0).g;
  return f + (lobes - 0.45) * 1.9 + (knobs - 0.45) * 0.95;
}

// Stretch of the ray inside an upright drum.
vec2 drum(vec3 from, vec3 ray, vec2 middle, float radius, float low, float high) {
  vec2 y = (vec2(high, low) - from.y) / ray.y;
  if (ray.y > 0.0) y = y.yx;
  vec2 o = from.xz - middle;
  float a = max(dot(ray.xz, ray.xz), 1e-6);
  float b = dot(o, ray.xz);
  float disc = b * b - a * (dot(o, o) - radius * radius);
  if (disc <= 0.0) return vec2(1.0, 0.0);
  disc = sqrt(disc);
  return vec2(max(y.x, (-b - disc) / a), min(y.y, (-b + disc) / a));
}

vec3 flashes(vec3 p, float softness) {
  vec3 light = vec3(0.0);
  for (int i = 0; i < 8; i++) {
    vec4 cell = uStormCells[i];
    if (cell.w <= 0.004) continue;
    vec3 d = cell.xyz - p;
    float near = 1.0 / (1.0 + dot(d, d) * softness);
    light += mix(vec3(0.42, 0.17, 1.0), vec3(0.34, 0.92, 1.15), smoothstep(0.18, 0.62, near)) * (near * cell.w);
  }
  return light;
}

float cel(float edge, float v) {
  return smoothstep(edge - 0.022, edge + 0.022, v);
}

void main() {
  vec4 surface = surfaceAt(vUv);
  vec3 ray = normalize(vec3((vUv * 2.0 - 1.0) * uViewRay, -1.0)) * mat3(uView);
  bool open = isSpace(surface);
  float reach = open ? 1000.0 : surface.z * 160.0;
  vec3 place = uCameraPos + ray * reach;
  float known = open ? 0.0 : max(uIgnoreFog, texture(uFogTex, clamp(place.xz / uMapWorldSize, 0.001, 0.999)).r);
  // Ground nobody has scouted must not show its buildings as holes in the clouds.
  if (known < 0.1) reach = 1000.0;
  stormTurn = spin(-uStormState.z);
  // Zoomed in, the camera sinks into the clouds. They thin out to leave the street in view.
  gap = 1.7 * (1.0 - smoothstep(uStorm.z + 8.0, uStorm.z + 32.0, uCameraPos.y));
  if (uStormGap.w > 0.0) {
    vec2 off = (vUv - uStormGap.xy) * vec2(uViewRay.x / uViewRay.y, 1.0);
    gap += 2.6 * uStormGap.w * (1.0 - smoothstep(0.45, 1.0, length(off) / uStormGap.z));
  }

  vec2 span = vec2(1000.0, 0.0);
  vec2 s = drum(uCameraPos, ray, uStorm.xy, uStorm.w, uStorm.z - 1.5, uStorm.z + TALLEST);
  if (s.y > s.x && uStormState.x > 0.0) span = s;
  for (int i = 0; i < 4; i++) {
    vec4 head = uStormHeads[i];
    if (head.w <= 0.0) continue;
    s = drum(uCameraPos, ray, head.xz, HEAD_REACH, head.y - 1.5, head.y + TALLEST);
    if (s.y > s.x) span = vec2(min(span.x, s.x), max(span.y, s.y));
  }
  span.x = max(span.x, 1.0);
  float limit = min(span.y, reach);

  float hit = -1.0;
  float thick = 0.0;
  if (limit > span.x) {
    float leap = (span.y - span.x) / uStormState.w;
    float last = span.x;
    float t = last;
    float before = -1.0;
    for (int i = 0; i < 48; i++) {
      float f = cloud(uCameraPos + ray * t);
      if (f > 0.0) {
        float from = last;
        if (hit < 0.0) {
          // Close in on the surface, or the steps would show as terraces.
          float outside = last, within = t, fo = before, fi = f;
          for (int k = 0; k < 4; k++) {
            float m = mix(outside, within, clamp(fo / (fo - fi), 0.1, 0.9));
            float fm = cloud(uCameraPos + ray * m);
            if (fm > 0.0) { within = m; fi = fm; } else { outside = m; fo = fm; }
          }
          from = hit = within;
        }
        thick += (t - from) * min(0.2 + f * 2.5, 1.0) * smoothstep(5.0, 17.0, t);
      }
      if (t >= limit || thick > 3.2) break;
      before = min(f, -1e-3);
      last = t;
      // Long steps through clear air, short ones along a surface.
      t = min(t + (f > 0.0 ? leap : clamp(-1.7 * f, 0.5 * leap, 2.4 * leap)), limit);
    }
  }

  // Under the clouds: their shadow, and lightning on whatever stands there.
  vec3 paint = vec3(0.0);
  float cover = 0.0;
  if (known > 0.1) {
    vec2 over = place.xz + uSunDir.xz / max(uSunDir.y, 0.4) * max(0.0, uStorm.z + 3.0 - place.y);
    vec2 q = stormTurn * (over - uStorm.xy);
    float shade = arms(q);
    for (int i = 0; i < 4; i++) {
      vec2 d = (over - uStormHeads[i].xz) / HEAD_REACH;
      shade = max(shade, uStormHeads[i].w * max(0.0, 1.0 - dot(d, d)));
    }
    float lump = textureLod(uSmokeNoise3D, vec3(q.x, uStorm.z + 3.0 - 0.42 * uStormState.y, q.y) * 0.034, 0.0).r;
    cover = 0.42 * smoothstep(0.32, 0.62, shade + (lump - 0.46) * 0.9) * smoothstep(0.1, 0.4, known);
    paint = onScreen(INK, 0.0) * cover;
    // Only live sight shows what a flash lights up.
    paint += onScreen(flashes(place, 0.012) * (0.20 * smoothstep(0.52, 0.72, known)), 1.0);
  }

  if (hit > 0.0 && thick > 0.0) {
    vec3 p = uCameraPos + ray * hit;
    float f = cloud(p);
    const vec2 e = vec2(0.7, 0.0);
    vec3 normal = normalize(vec3(f) - vec3(cloud(p + e.xyy), cloud(p + e.yxy), cloud(p + e.yyx)) + vec3(1e-5));
    float night = uWeatherNight;
    // The moon stands behind the viewer, which would flatten the clouds. By night they are lit from the left.
    vec3 side = vec3(-uView[0][0], 0.5, -uView[2][0]);
    vec3 key = normalize(mix(uSunDir, normalize(side), 0.85 * night));
    float shut = 0.0;
    for (int i = 1; i <= 3; i++) shut += max(0.0, cloud(p + key * (1.4 * float(i))));
    // The folds between two lobes stay dark, whatever the sun does.
    float fold = max(0.0, cloud(p + normal * 1.1)) + 0.6 * max(0.0, cloud(p + normal * 2.6));
    float lit = (0.5 + 0.5 * dot(normal, key)) * exp(-0.8 * shut) * exp(-1.6 * fold);
    lit = 0.78 * lit + 0.22 * clamp((p.y - uStorm.z) / 11.0, 0.0, 1.0);

    vec3 deep = mix(vec3(0.10, 0.07, 0.23), vec3(0.045, 0.028, 0.13), night);
    vec3 body = mix(vec3(0.24, 0.19, 0.46), vec3(0.105, 0.085, 0.27), night);
    vec3 crown = mix(vec3(0.41, 0.35, 0.67), vec3(0.185, 0.165, 0.42), night);
    vec3 peak = mix(vec3(0.64, 0.60, 0.88), vec3(0.30, 0.29, 0.62), night);
    vec3 col = mix(deep, body, cel(0.26, lit));
    col = mix(col, crown, cel(0.50, lit));
    col = mix(col, peak, cel(0.72, lit));

    // Lightning shines through the cloud: whole lobes light up from inside, brightest where it is thin.
    vec3 inside = flashes(p + ray * 2.2, 0.030) + 0.10 * uWeatherLightning * vec3(0.55, 0.7, 1.0);
    float top = max(inside.r, max(inside.g, inside.b));
    float bands = 0.30 * cel(0.10, top) + 0.30 * cel(0.26, top) + 0.40 * cel(0.55, top);
    col += inside / max(top, 1e-3) * (0.45 * min(top, 1.2) + 0.55 * bands) * (0.35 + 0.8 * lit) * mix(0.72, 1.0, night);
    // Ink where a lobe turns away.
    float rim = max(0.0, dot(normal, -ray));
    col = mix(col, 0.55 * deep, 0.8 * (1.0 - smoothstep(0.06, 0.20, rim)));

    // A unit in sight shows through, or nobody could fight below.
    float marker = texelFetch(uColorTex, ivec2(vUv * vec2(textureSize(uColorTex, 0))), 0).a;
    float solid = (abs(marker - 1.0 / 3.0) < 0.02 ? 0.42 : 0.985) * (1.0 - exp(-1.6 * thick));
    solid *= smoothstep(uStorm.z + 6.0, uStorm.z + 14.0, uCameraPos.y);
    paint = mix(paint, onScreen(col, 1.0), solid);
    cover = mix(cover, 1.0, solid);
  }
  if (cover + max(paint.r, max(paint.g, paint.b)) < 0.004) discard;
  outColor = vec4(paint, cover);
}

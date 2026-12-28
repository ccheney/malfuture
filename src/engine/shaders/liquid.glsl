// Pressurised acid as a real body of liquid. Each pixel looks for the surface of a jet that stands in the world,
// so the scene cuts into it at the right depth and every fold has a lit side, a shaded side and a thickness.

const vec3 ACID_INK = vec3(0.030, 0.085, 0.050);

// Smooth union. The surfaces run together within `k` of each other, as drops do.
float runTogether(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}

struct Jet {
  float height; // of the crown above the pool, now
  float width;
  float age;    // 0 to 1 over one eruption
  float seed;
  float broken; // 0 while pressure lasts, 1 when only drops are left
};

// Distance to the liquid. `p` starts at the foot of the jet, with y up.
float jetSurface(vec3 p, Jet j, bool ripple) {
  float w = j.width;
  float k = clamp(p.y / max(j.height, 0.1), 0.0, 1.4);
  float sway = w * 0.30 * k;
  vec2 axis = sway * vec2(sin(p.y * 0.62 / w + j.seed * 6.0 - j.age * 5.0), cos(p.y * 0.47 / w + j.seed * 9.0 + j.age * 4.0));
  vec2 q = p.xz - axis;
  // Wide where it leaves the pool, a waist, then a heavy crown that spreads as it slows.
  float neck = w * (0.50 - 0.12 * smoothstep(0.0, 0.40, k) + 0.27 * smoothstep(0.50, 0.95, k) + 0.62 * exp(-max(p.y, 0.0) * 2.2 / w));
  // It breaks out thin.
  neck *= smoothstep(0.0, 0.08, j.age);
  // When the pressure drops the stream pinches into beads.
  float bead = sin(p.y * 2.7 / w + j.seed * 20.0 + j.age * 9.0);
  neck *= 1.0 - j.broken * (0.80 - 0.58 * bead);
  if (ripple) {
    // Lumps ride up the stream and slow folds wind around it. Smooth waves keep it liquid, noise would make it bark.
    float y = p.y / w;
    float turn = atan(q.y, q.x);
    float lump = 0.5 * sin(y * 1.9 - j.age * 26.0 + j.seed * 17.0) + 0.5 * sin(y * 3.1 - j.age * 34.0 + j.seed * 31.0);
    float fold = 0.6 * sin(turn * 3.0 + y * 1.3 - j.age * 15.0 + j.seed * 23.0) + 0.4 * sin(turn * 5.0 - y * 2.1 - j.age * 11.0 + j.seed * 9.0);
    neck += w * (0.085 * lump + 0.075 * fold) * smoothstep(0.0, 0.16, k);
  }
  float over = max(p.y - (j.height - neck * 0.7), 0.0);
  float d = (length(vec2(length(q), over)) - neck) * 0.78;
  // Drops leave the crown in arcs. Near it they still pull threads out of the stream.
  for (int i = 0; i < 6; i++) {
    float f = float(i);
    float h1 = fract(sin(f * 41.3 + j.seed * 91.7) * 4375.85), h2 = fract(h1 * 57.31 + f * 0.37);
    float t = clamp((j.age - 0.16 - 0.09 * f) * 2.3, 0.0, 1.0);
    float a = f * 2.399 + j.seed * 30.0;
    float out_ = w * (0.25 + (1.3 + 1.5 * h1) * t);
    float up = j.height * (0.78 + 0.28 * h2) + j.height * (0.34 + 0.3 * h2) * t - j.height * 1.75 * t * t;
    vec3 c = vec3(cos(a) * out_, up, sin(a) * out_);
    float size = w * (0.20 + 0.20 * h2) * smoothstep(0.0, 0.12, t) * (1.0 - 0.35 * t);
    if (size < 0.01) continue;
    vec3 e = p - c;
    e.y *= 0.78;
    d = runTogether(d, length(e) - size, w * 0.46);
  }
  // The pool heaves up around the foot and throws a ragged collar outward.
  float swell = smoothstep(0.0, 0.10, j.age) * (1.0 - smoothstep(0.74, 1.0, j.age));
  float foot = length(vec3(p.x, p.y * 2.3, p.z)) - w * 0.92 * swell;
  d = runTogether(d, foot * 0.7, w * 0.5);
  float ringAge = fract(j.age * 2.0 + 0.1);
  float ringR = w * (0.85 + 0.95 * ringAge);
  float pr = length(p.xz);
  float lobes = 0.60 + 0.40 * sin(atan(p.z, p.x) * 9.0 + j.seed * 40.0 + ringAge * 2.0);
  float wall = w * 0.72 * sin(3.1416 * min(1.0, ringAge * 1.1)) * lobes * swell;
  // A thick lip that leans out and rounds off at the top, then sinks back into the pool.
  float lean = abs(pr - ringR - p.y * 0.42);
  float thick = w * (0.12 - 0.05 * ringAge);
  float collar = length(vec2(lean, max(p.y - wall, 0.0))) - thick + w * 0.2 * smoothstep(0.62, 0.95, ringAge);
  return runTogether(d, collar * 0.7, w * 0.26);
}

// Light on acid: `n` and `eye` in the world, `depth` from a thin film at 0 to an opaque body at 1.
vec3 litAcid(vec3 n, vec3 eye, float depth, float froth, vec3 tint) {
  float sun = dot(n, uSunDir);
  float facing = clamp(dot(n, eye), 0.0, 1.0);
  vec3 deep = tint * vec3(0.13, 0.30, 0.16) + vec3(0.0, 0.035, 0.02);
  vec3 body = tint * vec3(0.50, 0.66, 0.46);
  vec3 thin = mix(tint, vec3(1.04, 1.10, 0.52), 0.42);
  // Three planes of shade over the round form, as on every model.
  float shade = 0.5 + 0.5 * sun + 0.12 * n.y;
  vec3 c = mix(deep, body, smoothstep(0.40, 0.52, shade));
  c = mix(c, mix(body, tint, 0.8), smoothstep(0.70, 0.82, shade));
  // Light passes through thin sheets and is lost in the middle of a thick stream.
  c = mix(thin, c, clamp(0.10 + depth * 1.1, 0.0, 1.0));
  // The far wall gathers the sun: a bright band low on the side that lies in shade.
  float gather = smoothstep(0.10, 0.75, -sun) * smoothstep(0.15, 0.55, facing) * (1.0 - smoothstep(0.55, 0.95, facing));
  c += tint * (0.55 * gather + 0.30 * pow(1.0 - facing, 2.4));
  // The sky lies on top of it, and the sun leaves a hard wet spark.
  vec3 mirror = reflect(-eye, n);
  float sky = smoothstep(0.55, 0.98, mirror.y) * (0.06 + 0.5 * pow(1.0 - facing, 3.0));
  c = mix(c, uSkyAmbient * 0.5 + vec3(0.50, 0.78, 0.60), clamp(sky, 0.0, 0.4));
  c = mix(c, vec3(1.00, 1.10, 0.74), froth * 0.6);
  float glint = dot(n, normalize(uSunDir + eye));
  float wet = smoothstep(0.968, 0.982, glint) + 0.30 * smoothstep(0.86, 0.93, glint) * smoothstep(0.35, 0.9, depth);
  return mix(c, vec3(1.13, 1.17, 1.00), clamp(wet, 0.0, 1.0));
}

void acidJet(vec3 centre, float half_, float height, vec2 data, float sceneDist, inout vec3 rgb, inout float alpha) {
  Jet j;
  j.age = data.x;
  j.seed = data.y;
  j.width = half_ / 2.9;
  float rise = smoothstep(0.0, 0.26, j.age);
  float drop = smoothstep(0.62, 1.0, j.age);
  j.height = max(0.05, height * (rise * (2.0 - rise)) * (1.0 - 0.62 * drop * drop));
  j.broken = smoothstep(0.50, 0.94, j.age);

  vec3 foot = centre - vec3(0.0, height * 0.5, 0.0);
  vec3 eye = uCameraPos - foot;
  vec3 ray = normalize(vWorldPos - uCameraPos);
  // The jet stays inside an upright drum. Rays that miss it are done.
  float drum = half_ * 0.98, roof = height * 1.24 + j.width;
  float a = max(dot(ray.xz, ray.xz), 1e-5), b = dot(eye.xz, ray.xz), c = dot(eye.xz, eye.xz) - drum * drum;
  float disc = b * b - a * c;
  if (disc < 0.0) {
    alpha = 0.0;
    return;
  }
  float root = sqrt(disc);
  float near = max((-b - root) / a, 0.0), far = (-b + root) / a;
  float ys = 1.0 / (abs(ray.y) < 1e-4 ? 1e-4 : ray.y);
  float ya = (roof - eye.y) * ys, yb = (-0.35 - eye.y) * ys;
  near = max(near, min(ya, yb));
  far = min(min(far, max(ya, yb)), sceneDist);
  if (far <= near) {
    alpha = 0.0;
    return;
  }
  bool fine = uGlowCeiling > 1.5;
  int steps = fine ? 64 : 34;
  float px = near * 0.0009;
  float t = near, closest = 1e3, at = near, outer = near;
  bool hit = false;
  for (int i = 0; i < steps; i++) {
    float d = jetSurface(eye + ray * t, j, fine || i > 6);
    if (d < closest) {
      closest = d;
      at = t;
    }
    if (d < px) {
      hit = true;
      break;
    }
    if (t >= far) break;
    outer = t;
    // The collar has steep lobes and a thin lip. Rays walk slowly down there, or they would step over it.
    float low = 1.0 - smoothstep(0.75, 1.15, (eye.y + ray.y * t) / j.width);
    // The last look is where the scene cuts it off, so the waterline stays clean.
    t = min(t + max(d * mix(0.92, 0.5, low), j.width * mix(0.022, 0.008, low)), far);
  }
  // The last step may have ended below the surface. Close in on where it crossed.
  if (hit) for (int i = 0; i < 4; i++) {
    float middle = 0.5 * (outer + t);
    if (jetSurface(eye + ray * middle, j, true) < px) t = middle;
    else outer = middle;
  }
  if (!hit) t = at;
  vec3 p = eye + ray * t;
  // A soft edge, except at the waterline: there it melts into the pool over a short way. A hard cut would show
  // every step of the depth behind it.
  float cover = hit ? 1.0 : (1.0 - smoothstep(0.0, px * 3.0, closest)) * smoothstep(0.10, 0.35, p.y / j.width);
  cover *= smoothstep(0.0, 0.12 * j.width, sceneDist - t);
  if (cover < 0.02) {
    alpha = 0.0;
    return;
  }
  vec2 e = vec2(1.0, -1.0) * j.width * 0.06;
  vec3 n = normalize(e.xyy * jetSurface(p + e.xyy, j, true) + e.yyx * jetSurface(p + e.yyx, j, true)
                   + e.yxy * jetSurface(p + e.yxy, j, true) + e.xxx * jetSurface(p + e.xxx, j, true));
  // Look a little way in. The distance to the far wall tells how much liquid the light must cross.
  float inside = max(-jetSurface(p + ray * j.width * 0.28, j, false), 0.0)
               + max(-jetSurface(p + ray * j.width * 0.62, j, false), 0.0);
  float depth = clamp(inside * 2.1 / j.width, 0.0, 1.0);
  vec3 bubble = fxNoise(p.xz * 0.21 / j.width + vec2(p.y * 0.17 - j.age * 1.7, j.seed), 1.3).rgb;
  float k = p.y / max(j.height, 0.1);
  float froth = smoothstep(0.66, 0.76, bubble.r + 0.13 * smoothstep(0.62, 1.0, k) + 0.12 * (1.0 - smoothstep(0.0, 0.16, k)));
  // It foams where it breaks against the pool or a bridge.
  froth = max(froth, 1.0 - smoothstep(0.02, 0.14 * j.width, sceneDist - t));
  float facing = dot(n, -ray);
  vec3 tint = rgb;
  rgb = litAcid(n, -ray, depth, froth, tint);
  // The edge is inked like the rest of the picture, and thins out with distance.
  // A lip that sinks back into the pool loses its line first.
  float line = 1.0 - smoothstep(0.08, 0.22, facing + (hit ? 0.0 : -1.0));
  rgb = mix(rgb, ACID_INK + tint * 0.05, line * smoothstep(0.05, 0.24, p.y / j.width));
  alpha *= cover * mix(0.80, 0.985, depth);
}

// A loose drop. Its card lies along its flight and the round body comes from the card alone.
void acidDrop(vec2 p, inout vec3 rgb, inout float alpha) {
  // Heavy at the leading end, drawn out behind.
  float slim = mix(0.52, 1.0, smoothstep(-1.0, 0.45, p.y));
  vec2 q = vec2(p.x / slim, p.y);
  float r = length(q);
  float px = gPx.x + gPx.y;
  float z = sqrt(max(0.0, 1.0 - r * r));
  vec3 toEye = vec3(uView[0][2], uView[1][2], uView[2][2]);
  // The card may lie at any angle. The way out from its middle is the same in the world.
  vec3 rim = normalize(vWorldPos - vCentre + 1e-5);
  vec3 n = normalize(rim * min(r, 1.0) + toEye * (z + 0.05));
  vec3 tint = rgb;
  rgb = litAcid(n, toEye, z * 0.8, 0.0, tint);
  rgb = mix(ACID_INK + tint * 0.05, rgb, smoothstep(0.24, 0.24 + max(0.12, px), z));
  alpha *= 1.0 - smoothstep(1.0 - px, 1.0, r);
}

// Rings, froth and light on the surface of the pool around the foot of a jet.
void acidPool(vec3 world, vec3 centre, float half_, vec2 data, inout vec3 rgb, inout float alpha) {
  vec2 q = world.xz - centre.xz;
  float r = length(q) / half_;
  float rise = world.y - centre.y;
  if (r > 1.0 || abs(rise) > 1.1) {
    alpha = 0.0;
    return;
  }
  float age = data.x;
  vec3 n = fxNoise(world.xz * 0.085 + vec2(data.y, age * 0.12), 0.7).rgb;
  vec3 m = fxNoise(world.xz * 0.23 + n.rg * 0.2 - vec2(age * 0.2, data.y), 1.3).rgb;
  float bent = r + (n.g - 0.5) * 0.16;
  float wave = sin((bent * 4.6 - age * 5.2) * 6.2832);
  float slope = cos((bent * 4.6 - age * 5.2) * 6.2832);
  float calm = (1.0 - smoothstep(0.30, 0.98, bent)) * smoothstep(0.0, 0.08, age) * (1.0 - smoothstep(0.72, 1.0, age));
  float crest = smoothstep(0.55, 0.92, wave) * calm;
  float trough = smoothstep(0.35, 0.95, -wave) * calm;
  // Froth collects in broken lace near the foot and drifts out.
  float lace = smoothstep(0.50, 0.60, m.r * 0.7 + n.b * 0.42 - bent * 0.40 + 0.06) * calm;
  // One side of each ring faces the sun.
  vec2 way = q / max(length(q), 1e-3);
  float lit = clamp(0.5 - 0.9 * slope * dot(way, uSunDir.xz), 0.0, 1.0);
  vec3 tint = rgb;
  rgb = mix(ACID_INK + tint * 0.12, tint * 0.92, crest);
  rgb = mix(rgb, vec3(1.05, 1.12, 0.74), max(lace * 0.85, crest * lit * 0.8));
  alpha *= clamp(max(max(crest * 0.72, trough * 0.42), lace * 0.9), 0.0, 1.0) * (1.0 - smoothstep(0.55, 1.05, abs(rise)));
}

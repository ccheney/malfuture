// The terrain's tileable noise packs smooth fBm, two scales of ridges and fine grain.
// Time is local to the burst so that a paused frame (including hitstop) holds still.

// Billows send their world radius and silhouette in the unused emissive slot: style * 64 + radius.
// The radius turns the flat card into a rounded volume that settles into the ground and the hulls around it.
float lobeRadius(vec2 d, float style, float turn, float soft) {
  float round_ = length(d);
  if (style < 0.5 || style > 1.5) return round_;
  // Shattered glass keeps flat sides and hard corners.
  vec2 axis = vec2(cos(turn), sin(turn));
  vec2 q = abs(vec2(dot(d, axis), dot(d, vec2(-axis.y, axis.x))));
  return mix(max(max(q.x, q.y * 0.9), (q.x + q.y) * 0.76), round_, soft);
}

vec3 blastSoot(float style) {
  if (style < 0.5) return FX_SOOT;
  if (style < 1.5 || style > 4.5) return vec3(0.2, 0.2, 0.34);
  if (style < 2.5) return vec3(0.27, 0.17, 0.33);
  return style < 3.5 ? vec3(0.36, 0.33, 0.35) : vec3(0.19, 0.13, 0.13);
}

// A comic cloud is a heap of lobes painted from the back to the front. Every lobe owns a rim,
// three planes of light and a hot belly. The heap opens fast, rolls, then each lobe pinches shut at
// its own time, so the mass breaks into separate puffs instead of fading as a sheet.
float shadeLobes(float lobes, vec2 p, float age, float seed, float style, float heatBase, vec3 tint, vec3 smoke,
                 inout vec3 col, inout float alpha) {
  float px = 0.5 * (gPx.x + gPx.y);
  float q = fract(seed * 0.618034);
  float soft = max(step(heatBase, -1.0), smoothstep(0.3, 0.55, age));
  float rough = style > 3.5 && style < 4.5 ? 0.21 : style > 0.5 && style < 1.5 ? 0.02 + 0.07 * soft : 0.1;
  vec4 n = fxNoise(p * 0.6 + vec2(q, q * 1.7 - age * 0.24), 0.6);
  p = p * 1.04 + (n.rb - 0.45) * rough;
  float ink = clamp(px * 2.1, 0.022, 0.075);
  float open = 1.0 - pow(1.0 - min(1.0, age * 5.0 + 0.16), 3.0);
  float late = smoothstep(0.38, 1.0, age);
  float cover = 0.0;
  float inside = -1.0;
  float height = 0.0;
  vec3 paint = FX_INK;
  for (float i = 0.0; i < lobes; i++) {
    float k = i / (lobes - 1.0);
    float u = fract(q + i * 0.618034);
    float v = fract(q * 1.7 + i * 0.754878);
    float r = mix(0.23, 0.43, v * v * (3.0 - 2.0 * v)) * (0.5 + 0.5 * open) * (1.0 - smoothstep(0.36 + 0.34 * u, 0.62 + 0.38 * u, age));
    vec2 c = vec2((u * 2.0 - 1.0) * mix(0.33, 0.56, 1.0 - abs(k * 2.0 - 0.9)), mix(0.45, -0.39, k)) * (0.42 + 0.58 * open);
    c += c * late * 0.42 + vec2(0.0, late * 0.2 * v);
    vec2 d = p - c;
    if (style > 1.5 && style < 2.5) d.y *= d.y < 0.0 ? 0.74 : 1.12;
    float rim = r - lobeRadius(d, style, u * 3.1, soft);
    float a = smoothstep(-px, px, rim);
    if (a <= 0.0 || r < 0.02) continue;
    vec2 m = d / r;
    float dome = sqrt(max(0.0, 1.0 - dot(m, m)));
    float light = 0.36 + 0.34 * (m.y * 0.8 - m.x * 0.52) + 0.2 * dome + (n.g - 0.3) * 0.3;
    float heat = heatBase + 0.72 * (dome - 0.55) - 0.2 * m.y - 0.26 * (1.0 - k) - 0.3 * length(c) + (v - 0.5) * 0.26 +
                 (n.r - 0.5) * 0.4;
    float w = clamp(px / max(r, 0.05), 0.012, 0.12);
    vec3 body = celFlame(tint, heat, w, celSmoke(smoke, light, w));
    // Overlaps inside the fire get a dark band of their own colour. Cold smoke gets full ink.
    vec3 seam = mix(FX_INK, tint * tint * 0.62, smoothstep(0.05, 0.4, heat));
    body = mix(seam, body, smoothstep(ink * 0.7 - px, ink * 0.7 + px, rim));
    paint = mix(paint, body, a);
    height = mix(height, dome * r + k * 0.24, a);
    cover = max(cover, a);
    inside = max(inside, rim);
  }
  col = mix(FX_INK, paint, smoothstep(ink - px, ink + px, inside));
  alpha *= cover;
  return height;
}

// A hand-cut star for the first frames of a blast. Tapered points of uneven length open from a
// white core, then the middle burns out and leaves only the tips.
void shadeStar(vec2 p, float age, float seed, inout vec3 col, inout float alpha) {
  float px = 0.5 * (gPx.x + gPx.y);
  float r = length(p);
  float points = 9.0 + floor(fract(seed) * 4.0);
  float turn = atan(p.y, p.x + 0.00001) * 0.15915494 * points + seed * 3.0;
  float cell = mod(floor(turn), points);
  float f = abs(fract(turn) - 0.5) * 2.0;
  float reach = mix(0.52, 0.98, fract(cell * 0.618034 + seed * 0.37));
  float tip = 1.0 - f;
  float edge = mix(0.27, reach, tip * tip * tip) - r;
  float w = px * 1.5 + 0.004;
  float heat = edge / 0.3 + 0.2 * (1.0 - r);
  vec3 hot = mix(col, sqrt(col) + vec3(0.08, 0.19, 0.01), smoothstep(0.3, 0.37, heat));
  hot = mix(hot, FX_WHITE, smoothstep(0.62, 0.7, heat));
  col = mix(FX_INK, hot, smoothstep(w * 0.8, w * 2.2, edge));
  float hole = smoothstep(0.4, 1.0, age) * 0.86;
  alpha *= smoothstep(-w, w, edge) * smoothstep(hole - w, hole + w, r + 0.001);
}

// The shock front races over the ground as a dry brush stroke: broad for an instant, then torn into
// thin arcs. Speed lines between the arcs point back at the source.
void shadeShock(vec2 p, float age, float seed, inout vec3 col, inout float alpha) {
  float px = 0.5 * (gPx.x + gPx.y);
  float r = length(p);
  float turn = atan(p.y, p.x + 0.00001) * 0.15915494;
  vec4 n = fxNoise(vec2(turn * 3.0 + seed, 0.31 + seed * 0.17), 0.7);
  vec4 grain = fxNoise(vec2(turn * 11.0 - seed, r * 0.9), 2.0);
  float wide = mix(0.075, 0.006, sqrt(age)) * (0.25 + 1.5 * n.r);
  float d = abs(r - 0.92 + wide + (n.b - 0.4) * 0.05) - wide;
  float w = px * 1.2 + 0.002;
  float torn = smoothstep(0.0, 0.06, n.b + 0.34 * grain.r + 0.36 - age * 1.35);
  float ring = smoothstep(w, -w, d) * torn;
  float inkRing = smoothstep(w, -w, d - px * 1.2 - 0.004) * torn;
  float lanes = 34.0;
  float lane = turn * lanes + seed * 2.0;
  float pick = fract(floor(mod(lane, lanes)) * 0.618034 + seed);
  float from = mix(0.34, 0.66, age) + pick * 0.16;
  float along = (r - from) / (0.34 * (1.0 - age) + 0.02);
  float across = abs(fract(lane) - 0.5) * 6.2831853 * r / lanes;
  float dash = smoothstep(w, -w, across - 0.017 * (1.0 - along)) * step(along, 1.0) * step(0.0, along) * step(0.4, pick);
  vec3 lit = mix(sqrt(col), FX_WHITE, smoothstep(0.4, 0.0, age) * 0.85);
  col = mix(FX_INK, lit, max(ring, dash));
  alpha *= max(max(ring, dash), inkRing * 0.75);
}

// Fire and soot torn off a tumbling fragment. The head burns, the tail turns to inked beads.
void shadeWake(vec2 p, float age, float seed, inout vec3 col, inout float alpha) {
  float px = gPx.x;
  float t = p.y * 0.5 + 0.5;
  vec4 n = fxNoise(vec2(p.x * 0.1 + seed, t * 0.7 - age), 0.5);
  float bead = abs(fract(t * 3.4 - age * 2.0 + seed) - 0.5);
  float half_ = (0.24 + 0.66 * t) * (0.72 + 0.5 * n.r) - bead * 0.5 * (1.0 - t);
  float edge = half_ - abs(p.x + (n.g - 0.3) * 0.6 * (1.0 - t));
  float heat = t * 1.15 - 0.42 - age * 0.7 + edge * 0.35;
  float w = clamp(px, 0.02, 0.4);
  col = celFlame(col, heat, 0.04, celSoot(0.42 + 0.3 * n.r - 0.2 * p.x, 0.05));
  col = mix(FX_INK, col, smoothstep(0.0, w * 2.0 + 0.06, edge));
  alpha *= smoothstep(-w, w, edge) * smoothstep(0.0, 0.12, t);
}

// A pool of light in two flat steps, the way a painter blocks it in.
void shadeGlowPool(vec2 p, float age, float seed, inout vec3 col, inout float alpha) {
  float px = 0.5 * (gPx.x + gPx.y);
  float r = length(p) + (fxNoise(p * 0.3 + seed, 0.3).r - 0.5) * 0.2;
  float w = px + 0.012;
  col = mix(col, sqrt(col), 0.35);
  alpha *= 0.45 * smoothstep(0.92 + w, 0.92 - w, r) + 0.55 * smoothstep(0.6 + w, 0.6 - w, r);
}

// Returns the height of the painted surface over its card, in card units.
float shadeBlast(float mode, vec2 p, vec2 data, float shape, inout vec3 col, inout float alpha) {
  float age = data.x;
  float seed = data.y;
  float px = 0.5 * (gPx.x + gPx.y);
  if (mode < 40.5) {
    if (dot(p, p) > 1.15) discard;
    float style = floor(shape / 64.0 + 0.01);
    // White for the first frames, then a slow walk down through the bands.
    float heat = 0.62 - 1.15 * age + 0.6 * exp(-age * 24.0);
    return shadeLobes(9.0, p, age, seed, style, heat, vColor, blastSoot(style), col, alpha);
  } else if (mode < 41.5) {
    shadeShock(p, age, seed, col, alpha);
  } else if (mode < 42.5) {
    // Tapered incandescent trail, including a rounded white-hot tip.
    float t = p.y * 0.5 + 0.5;
    float d = abs(p.x) / (0.12 + 0.88 * t);
    float w = clamp(gPx.x, 0.05, 0.5);
    float core = 1.0 - smoothstep(0.5 - w, 0.5 + w, d);
    alpha *= smoothstep(0.0, 0.3, t) * (1.0 - smoothstep(0.9, 1.0, t)) * (1.0 - smoothstep(1.0 - w, 1.0, d));
    col = mix(col, FX_WHITE, core * smoothstep(0.25, 0.7, t));
  } else if (mode < 44.5) {
    // Broken plate or elongated Vitrix facet. Edge heat dies out in flight.
    float cut = p.x + 0.18 * p.y;
    float side = abs(cut) + abs(p.y + 0.18) * (mode > 43.5 ? 0.72 : 0.41);
    float edge = max(side, max(p.y * 0.96 - p.x * 0.22, -p.y * 1.14 + p.x * 0.23));
    float w = clamp(px, 0.03, 0.3);
    alpha *= 1.0 - smoothstep(0.9 - w, 0.9, edge);
    float bevel = smoothstep(0.55, 0.78, side);
    float facet = step(0.0, cut) * 0.38 + step(0.42, p.y - cut * 0.48) * 0.43;
    if (mode > 43.5) {
      col = col * (0.35 + facet) + (bevel + facet * facet) * vec3(0.55, 0.81, 0.86);
    } else {
      col = vec3(0.1, 0.1, 0.14) + facet * vec3(0.32, 0.35, 0.39) + col * (1.0 - age) * (bevel * 1.2 + 0.25);
    }
    col = mix(col, FX_INK, smoothstep(0.76 - w, 0.76, edge));
  } else if (mode < 45.5) {
    // Ionized discharge. Two joined, kinked filaments inside one narrow streak.
    float t = 0.5 + 0.5 * p.y;
    vec2 n = fxNoise(vec2(seed + t * 0.94, age * 0.72), 0.5).ra;
    float x = p.x - ((n.x - 0.5) * 1.7 + (n.y - 0.5) * 0.21);
    float fork = abs(x - max(0.0, t - 0.43) * 1.41);
    float d = min(abs(x), fork * 1.8);
    float core = 1.0 - smoothstep(0.02, 0.15, d);
    col += vec3(core);
    alpha *= (core + 0.48 * (1.0 - smoothstep(0.0, 0.69, d))) *
             (1.0 - smoothstep(0.72, 1.0, max(abs(p.x), abs(p.y))));
  } else if (mode < 46.5) {
    float star = max(0.0, 1.0 - abs(p.x) - sqrt(abs(p.y)));
    col += star * 1.55;
    alpha *= star;
  } else if (mode < 47.5) {
    // Streamers left by the initial rupture: a hard speed line with a hot spine.
    float t = p.y * 0.5 + 0.5;
    vec4 n = fxNoise(vec2(p.x * 0.13 + seed, t * 0.51 - age), 0.4);
    float d = abs(p.x + (n.r - 0.5) * 0.5) / (1.0 - 0.8 * t);
    float w = clamp(gPx.x, 0.06, 0.5);
    float heat = 1.0 - d * 0.8 + n.g * 0.2 - age * 0.9;
    vec3 fire = celFlame(col, heat, 0.05, FX_INK);
    col = mix(FX_INK, fire, 1.0 - smoothstep(0.62 - w, 0.62 + w, d));
    alpha *= (1.0 - smoothstep(0.9 - w, 0.9 + w, d)) * smoothstep(0.0, 0.2, t);
  } else {
    // Low-temperature dust / exhaust. Let the outer whorls go transparent first.
    float r = length(p);
    if (r > 1.0) discard;
    vec4 n = fxNoise(p * 0.5 + vec2(seed, -age * 0.41), 0.5);
    float density = 0.42 - r + (n.r * 0.54 + n.g * 0.12) - age * 0.16;
    float w = clamp(px * 1.6, 0.012, 0.085);
    float light = n.r + p.y*0.2 - 0.14*p.x;
    col *= 0.58 + 0.34*smoothstep(0.35-w,0.35+w,light) + 0.44*smoothstep(0.63-w,0.63+w,light);
    col = mix(FX_INK, col, smoothstep(-w, 2.0*w, density));
    alpha *= smoothstep(-w-0.14*age,w+0.18*age,density) * (1.0-smoothstep(0.78,1.0,r));
  }
  return 0.0;
}

// Later additions to the blast family, past the ranges that other passes own.
float shadeAftermath(float mode, vec2 p, vec2 data, float shape, inout vec3 col, inout float alpha) {
  if (mode < 86.5) {
    shadeStar(p, data.x, data.y, col, alpha);
  } else if (mode < 87.5) {
    shadeWake(p, data.x, data.y, col, alpha);
  } else if (mode < 88.5) {
    shadeGlowPool(p, data.x, data.y, col, alpha);
  } else {
    // Cold smoke and dust share the fireball's lobes, light and break-up.
    if (dot(p, p) > 1.15) discard;
    return shadeLobes(5.0, p, data.x, data.y, floor(shape / 64.0 + 0.01), -2.0, vColor, vColor, col, alpha);
  }
  return 0.0;
}

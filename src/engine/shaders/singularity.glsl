// The gravity vortex. Light is followed through curved space, in units of the hole's own radius:
// the dark disc ends at 2.6 and the bright matter around it at 8.05. render/blackHole.ts sizes the card to match.
const float HOLE_CARD = 11.95;
const float HOLE_EDGE = 2.6;
const float DISK_IN = 2.05;
const float DISK_OUT = 8.05;

// Falling matter glows violet at the rim, then magenta and gold, and white at the horizon.
vec3 diskColor(float heat) {
  vec3 c = mix(vec3(0.10, 0.035, 0.30), vec3(0.62, 0.11, 0.74), smoothstep(0.08, 0.32, heat));
  c = mix(c, vec3(1.0, 0.27, 0.16), smoothstep(0.30, 0.52, heat));
  c = mix(c, vec3(1.08, 0.70, 0.22), smoothstep(0.50, 0.76, heat));
  return mix(c, vec3(1.16, 1.10, 1.02), smoothstep(0.78, 1.08, heat));
}

// Matter at this place in the disk: colour, then how much it hides.
vec4 diskMatter(vec3 hit, vec3 n, vec3 e1, vec3 e2, vec3 ray, float clock, float seed) {
  float r = length(hit);
  if (r < DISK_IN || r > DISK_OUT) return vec4(0.0);
  float angle = atan(dot(hit, e2), dot(hit, e1));
  // The inside laps the outside. Two fading copies of the pattern keep it from winding up into rings.
  float speed = 5.2 * inversesqrt(r * r * r);
  float a = fract(clock * 0.21), b = fract(clock * 0.21 + 0.5);
  float inward = clock * 0.055;
  vec2 u1 = vec2((angle - speed * (a - 0.5) * 4.8) * 0.3183, r * 0.155 + inward + seed);
  vec2 u2 = vec2((angle - speed * (b - 0.5) * 4.8) * 0.3183, r * 0.155 + inward + seed + 0.37);
  vec3 n1 = fxNoise(u1, 0.5).rgb, n2 = fxNoise(u2, 0.5).rgb;
  vec3 noise = mix(n1, n2, abs(2.0 * a - 1.0));
  float thread = noise.r * 0.62 + noise.g * 0.38 + 0.10 * sin(r * 9.0 + noise.b * 7.0);
  float inner = smoothstep(DISK_IN, DISK_IN + 0.32, r);
  float outer = 1.0 - smoothstep(DISK_OUT - 3.4, DISK_OUT, r + (noise.g - 0.5) * 2.2);
  float body = inner * outer * smoothstep(0.24, 0.62, thread + 0.24 * (1.0 - outer) + 0.34 * (DISK_IN / r));
  float heat = 1.18 * pow(DISK_IN / r, 0.72) + (thread - 0.5) * 0.62;
  // The side that comes toward the viewer is brighter and bluer.
  float approach = dot(cross(n, hit) / r, -normalize(ray)) * 0.56 * sqrt(DISK_IN / r);
  float beam = 1.0 / (1.0 - approach);
  beam *= beam;
  // Flat steps of light, like the other effects.
  float level = heat * mix(0.82, 1.24, clamp(beam - 0.45, 0.0, 1.0));
  float stepped = (floor(level * 7.0) + smoothstep(0.3, 0.7, fract(level * 7.0))) / 7.0;
  vec3 c = diskColor(mix(level, stepped, 0.7)) * clamp(0.48 + 0.52 * beam, 0.5, 1.12);
  // Dark lanes between the threads keep the bright side from washing out.
  c *= mix(0.42, 1.0, smoothstep(0.30, 0.52, thread));
  return vec4(c, clamp(body * (0.55 + 0.6 * thread), 0.0, 0.97));
}

void singularity(vec2 uv, vec3 worldNormal, float open, vec2 data, float centre, float sceneDist, float unit,
                 out vec3 rgb, out float alpha) {
  vec2 b = uv * HOLE_CARD;
  float br = length(b);
  rgb = vec3(0.0);
  alpha = 0.0;
  if (br > HOLE_CARD) return;
  bool fine = uGlowCeiling > 1.5;
  vec3 n = normalize(mat3(uView) * worldNormal);
  vec3 e1 = normalize(cross(n, vec3(0.31, 0.17, 0.94)));
  vec3 e2 = cross(n, e1);
  float px = (gPx.x + gPx.y) * 0.5 * HOLE_CARD;
  vec3 lit = vec3(0.0);
  float through = 1.0;
  float bound = DISK_OUT + 0.4;
  float near = 1.0 - smoothstep(-0.4, 1.4, (centre - HOLE_EDGE * 0.5 * unit) - sceneDist);
  if (br < bound) {
    vec3 pos = vec3(b, sqrt(bound * bound - br * br)), ray = vec3(0.0, 0.0, -1.0);
    float turn = br * br;
    float side = dot(pos, n);
    int steps = fine ? 52 : 30;
    float stride = fine ? 0.17 : 0.27;
    for (int i = 0; i < steps; i++) {
      float r2 = dot(pos, pos), r = sqrt(r2);
      if (r < 1.04 || through < 0.03) break;
      if (r > bound + 0.1 && dot(pos, ray) > 0.0) break;
      float dt = clamp(stride * (r - 0.62), 0.07, 1.4);
      ray -= pos * (1.5 * turn * dt / (r2 * r2 * r));
      vec3 next = pos + ray * dt;
      float s = dot(next, n);
      if (s * side < 0.0) {
        vec3 hit = mix(pos, next, side / (side - s));
        vec4 m = diskMatter(hit, n, e1, e2, ray, data.x, data.y);
        // Walls that stand in front of this part of the disk still hide it.
        m.a *= 1.0 - smoothstep(-0.2, 1.1, (centre - hit.z * unit) - sceneDist);
        lit += m.rgb * (m.a * through);
        through *= 1.0 - m.a;
      }
      side = s;
      pos = next;
    }
  }
  // Light that circled the hole before it got away.
  float ringWidth = max(0.075, px * 0.9);
  float ring = exp(-pow((br - HOLE_EDGE - 0.10) / ringWidth, 2.0));
  float echo = exp(-pow((br - HOLE_EDGE - 0.34) / (ringWidth * 1.7), 2.0)) * 0.42;
  float shadow = (1.0 - smoothstep(HOLE_EDGE - px, HOLE_EDGE + px, br)) * near;
  float rays = (ring + echo) * near;
  lit += mix(vec3(1.0, 0.62, 0.34), vec3(1.14, 1.09, 1.0), ring) * rays * through;
  through *= 1.0 - max(shadow, min(1.0, rays));
  // A violet bruise in the air around it.
  float halo = 0.46 * exp(-max(0.0, br - HOLE_EDGE) * 0.34) * (1.0 - smoothstep(HOLE_CARD * 0.62, HOLE_CARD, br)) * near;
  lit += vec3(0.40, 0.16, 0.86) * halo * through;
  through *= 1.0 - halo * 0.72;
  alpha = 1.0 - through;
  rgb = lit / max(alpha, 1e-3);
  alpha *= smoothstep(0.0, 0.12, open);
}

// Dust that streams along the surfaces under the hole. Age runs on after the collapse, as the front of the blast.
void inflow(vec3 world, vec3 centre, float reach, float warn, vec2 data, inout vec3 rgb, inout float alpha) {
  vec2 q = world.xz - centre.xz;
  float dist = length(q);
  float height = world.y - centre.y;
  float seed = data.y;
  if (data.x < -0.5) {
    // The front races over the ground and leaves a hot, cracked skin behind.
    float age = warn;
    float front = 4.0 + 38.0 * sqrt(age);
    float behind = front - dist;
    vec3 n = fxNoise(world.xz * 0.11 + seed, 0.5).rgb;
    float edge = exp(-pow((behind - 1.0 + (n.r - 0.5) * 3.0) / (0.7 + 2.4 * age), 2.0));
    float skin = step(0.0, behind) * exp(-behind * 0.22) * smoothstep(0.52, 0.66, n.g);
    float keep = (1.0 - smoothstep(0.45, 1.0, age)) * (1.0 - smoothstep(38.0, 43.0, dist));
    rgb = mix(vec3(0.62, 0.24, 1.0), vec3(1.15, 1.02, 0.92), clamp(edge * 1.2 - 0.2, 0.0, 1.0));
    alpha = clamp(edge * 0.95 + skin * 0.6, 0.0, 1.0) * keep;
    return;
  }
  float r = dist / reach;
  if (r > 1.4) {
    alpha = 0.0;
    return;
  }
  float turns = atan(q.y, q.x) * 0.15915;
  float clock = data.x;
  // On a wall the streams climb toward the hole.
  float fall = log(max(r, 0.04)) - max(0.0, height) * 0.11;
  // One log spiral that turns as a whole, so its arms never wind up.
  vec2 uv = vec2(turns * 3.0 - fall * 0.95 - clock * 0.33, fall * 0.42 + clock * 0.16 + seed);
  vec3 n = fxNoise(uv, 0.7).rgb;
  vec3 fine = fxNoise(uv * vec2(3.0, 2.3) + n.rg * 0.12, 1.9).rgb;
  float arms = 0.5 + 0.5 * sin((turns * 4.0 - fall * 1.5 - clock * 0.55) * 6.2832 + (n.b - 0.5) * 3.4);
  float lane = smoothstep(0.44, 0.63, n.r * 0.5 + fine.g * 0.34 + arms * 0.27);
  float thin = smoothstep(0.62, 0.70, fine.r * 0.62 + arms * 0.34);
  float fringe = 1.0 - smoothstep(0.62, 1.34, r + (n.g - 0.5) * 0.5);
  float low = 1.0 - smoothstep(1.5, 9.0, height);
  // Under the hole the ground sinks into shade, so its light stands out in daylight too.
  float shade = (1.0 - smoothstep(0.12, 1.02, r)) * 0.62;
  vec3 dustCol = mix(vec3(0.26, 0.15, 0.48), vec3(0.86, 0.60, 0.96), smoothstep(0.05, 0.9, 1.0 - r + (fine.b - 0.5)));
  dustCol = mix(dustCol, vec3(1.08, 0.78, 0.46), thin * (1.0 - smoothstep(0.15, 0.85, r)));
  float dust = max(lane * 0.62, thin * 0.9) * fringe * low;
  // While the ground only trembles, a broken ring marks how far the pull will reach.
  float tick = step(0.42, fract(turns * 24.0 + clock * 0.4));
  float mark = (1.0 - smoothstep(0.012, 0.028, abs(r - 1.0))) * tick * (1.0 - smoothstep(0.9, 1.0, warn));
  float dark = shade * (0.55 + 0.45 * low);
  float cover = 1.0 - (1.0 - dark) * (1.0 - dust);
  rgb = mix(vec3(0.045, 0.018, 0.105), dustCol, dust / max(cover, 1e-3));
  alpha = cover * alpha;
  rgb = mix(rgb, vec3(0.78, 0.66, 1.1), mark);
  alpha = max(alpha, mark * 0.85);
}

// The collapse: a white core, a thin shell of light and torn spokes.
void collapseFlash(vec2 p, vec2 data, inout vec3 rgb, inout float alpha) {
  float age = data.x;
  float r = length(p);
  float turns = atan(p.y, p.x) * 0.15915;
  vec3 n = fxNoise(vec2(turns * 5.0, r * 0.35 - age * 0.9 + data.y), 0.9).rgb;
  float needles = fxNoise(vec2(turns * 13.0, r * 0.12 - age * 0.5 + data.y), 1.4).g;
  float front = 0.93 - 0.06 * age;
  float width = 0.03 + 0.05 * age;
  float shell = exp(-pow((r - front + (n.g - 0.5) * 0.05) / width, 2.0));
  float core = 1.0 - smoothstep(0.0, 0.62 * (1.0 - smoothstep(0.0, 0.42, age)) + 0.001, r);
  // Thin needles of uneven length. They are gone before the shell has crossed the block.
  float reachOut = front * (0.45 + 0.75 * n.b);
  float spoke = smoothstep(0.56 + 0.5 * age, 0.72 + 0.5 * age, needles + 0.16 * (1.0 - r))
              * (1.0 - smoothstep(reachOut * 0.4, reachOut, r)) * (1.0 - smoothstep(0.05, 0.36, age));
  float haze = (1.0 - smoothstep(0.0, front, r)) * 0.34 * (1.0 - smoothstep(0.1, 0.8, age));
  float keep = 1.0 - smoothstep(0.35, 1.0, age);
  rgb = mix(vec3(0.46, 0.18, 0.95), vec3(1.0, 0.62, 0.34), spoke);
  rgb = mix(rgb, vec3(0.80, 0.86, 1.16), shell);
  rgb = mix(rgb, vec3(1.17, 1.13, 1.06), core);
  alpha *= clamp(shell * keep + core + spoke * 0.85 + haze, 0.0, 1.0) * (1.0 - smoothstep(0.985, 1.0, r));
}

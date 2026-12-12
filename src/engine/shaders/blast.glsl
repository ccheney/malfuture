// The terrain's tileable noise packs smooth fBm, two scales of ridges and fine grain.
// Time is local to the burst so that a paused frame (including hitstop) holds still.

void shadeBillow(vec2 p, float age, float seed, inout vec3 col, inout float alpha) {
  float r = length(p);
  if (r > 1.0) discard;
  vec2 uv = p * 0.44 + vec2(seed, seed * 1.73 - age * 0.64);
  vec4 flow = texture(uFxNoise, uv);
  vec2 curl = vec2(flow.r - 0.5, flow.g - 0.4);
  vec4 rolls = texture(uFxNoise, uv.yx * 1.57 + curl * vec2(0.21, 0.06) + vec2(age * 0.39, seed));
  vec4 grit = texture(uFxNoise, uv * 2.8 + curl * 0.21 - vec2(age * 0.13, age * 0.52));
  // Mid-scale rolls get distinct planes of light. Keep grain inside the
  // shadow masses, and break the line where hot gas meets the sky.
  float cloud = (flow.r-0.5)*0.63+(rolls.r-0.5)*0.46+(grit.r-0.5)*0.105;
  float edge = 0.72-r+cloud-age*0.21;
  float w = clamp(fwidth(edge),0.006,0.051);
  float ink = 1.0-smoothstep(w*0.65,w*2.7,abs(edge));
  float heat = 1.08-r*0.93+cloud*1.21+rolls.g*0.083-p.y*0.17-age*1.7;
  float v = clamp(fwidth(heat),0.016,0.064);
  float fade = smoothstep(0.4,0.95,age);
  float cover = smoothstep(-w-0.075*fade,w+0.15*fade,edge);
  alpha *= (0.83*cover + 0.17*smoothstep(-0.11,0.1,edge))*(1.0-smoothstep(0.86,1.0,r));
  float light=0.43+cloud*1.77+p.y*0.37-p.x*0.19;
  col = celFlame(col, heat, v, celSoot(light, w) + 0.013*grit.a);
  col = mix(col, FX_INK, 0.86*ink*(1.0-fade)*(1.0-smoothstep(0.16,0.47,heat)));
}

void shadeBlast(float mode, vec2 p, vec2 data, inout vec3 col, inout float alpha) {
  float age = data.x;
  float seed = data.y;
  if (mode < 40.5) {
    shadeBillow(p, age, seed, col, alpha);
  } else if (mode < 41.5) {
    // Torn leading edge of displaced dust, trailing off into the crater.
    vec4 n = texture(uFxNoise, p * (0.49 + age * 0.27) + seed);
    float d = length(p) - 0.815 + (n.r - 0.5) * 0.32;
    float crest = 1.0 - smoothstep(0.0, 0.055, abs(d));
    float veil = smoothstep(-0.38, -0.06, d) * (1.0 - smoothstep(-0.06, 0.04, d));
    col = mix(col, vec3(0.65, 0.57, 0.53), 0.74 * age) + crest * 0.45;
    alpha *= (crest * 0.7 + veil * 0.46) * min(1.0, n.r + 0.7 * n.g);
  } else if (mode < 42.5) {
    // Tapered incandescent trail, including a rounded white-hot tip.
    float t = p.y * 0.5 + 0.5;
    float d = abs(p.x) / (0.15 + 0.85 * t);
    float core = 1.0 - smoothstep(0.04, 0.35, d);
    alpha *= smoothstep(0.0, 0.77, t) * (1.0 - smoothstep(0.84, 1.0, t)) *
             (0.76 * core + 0.32 * (1.0 - smoothstep(0.0, 1.0, d)));
    col += vec3(0.71) * core * t * t;
  } else if (mode < 44.5) {
    // Broken plate or elongated Vitrix facet. Edge heat dies out in flight.
    float cut = p.x + 0.18 * p.y;
    float side = abs(cut) + abs(p.y + 0.18) * (mode > 43.5 ? 0.72 : 0.41);
    float edge = max(side, max(p.y * 0.96 - p.x * 0.22, -p.y * 1.14 + p.x * 0.23));
    alpha *= 1.0 - smoothstep(0.77, 0.91, edge);
    float bevel = smoothstep(0.55, 0.78, side);
    float facet = step(0.0, cut) * 0.38 + step(0.42, p.y - cut * 0.48) * 0.43;
    if (mode > 43.5) {
      col = col * (0.35 + facet) + (bevel + facet * facet) * vec3(0.55, 0.81, 0.86);
    } else {
      col = vec3(0.06, 0.06, 0.09) + facet * vec3(0.32, 0.35, 0.39) +
            col * (1.0 - age) * (bevel * 1.2 + 0.15);
    }
  } else if (mode < 45.5) {
    // Ionized discharge. Two joined, kinked filaments inside one narrow streak.
    float t = 0.5 + 0.5 * p.y;
    vec2 n = texture(uFxNoise, vec2(seed + t * 0.94, age * 0.72)).ra;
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
    // Streamers left by the initial rupture.
    float t = p.y * 0.5 + 0.5;
    vec4 n = texture(uFxNoise, vec2(p.x * 0.13 + seed, t * 0.51 - age));
    float d = abs(p.x + (n.r - 0.5) * 0.81) / (1.0 - 0.89 * t);
    float heat = (1.0 - d) * 0.77 + n.g * 0.24 + t * 0.7 - age * 0.74;
    col = mix(col * 0.7, sqrt(col), smoothstep(0.1, 0.63, heat)) + max(0.0, heat - 0.68) * 1.9;
    alpha *= (1.0 - smoothstep(0.32, 0.96, d)) * smoothstep(0.0, 0.66, t) * (1.0 - smoothstep(0.91, 1.0, t));
  } else {
    // Low-temperature dust / exhaust. Let the outer whorls go transparent first.
    float r = length(p);
    if (r > 1.0) discard;
    vec4 n = texture(uFxNoise, p * 0.5 + vec2(seed, -age * 0.41));
    float density = 0.42 - r + (n.r * 0.54 + n.g * 0.12) - age * 0.16;
    float w = clamp(fwidth(density), 0.012, 0.085);
    float light = n.r + p.y*0.2 - 0.14*p.x;
    col *= 0.58 + 0.34*smoothstep(0.35-w,0.35+w,light) + 0.44*smoothstep(0.63-w,0.63+w,light);
    col = mix(FX_INK, col, smoothstep(-w, 2.0*w, density));
    alpha *= smoothstep(-w-0.14*age,w+0.18*age,density) * (1.0-smoothstep(0.78,1.0,r));
  }
}

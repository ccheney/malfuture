// The material map is sampled in two different world-space frames so that
// individual deposits don't repeat in lockstep with their rock or grass detail.
uniform sampler2D uTerrainDetail;
uniform vec4 uGroundCover; // secondary pigment + landscape family

vec3 paintGround(vec3 ground, vec4 wash, vec4 scatter, vec4 fine, float wet, float moss, float soil, float shadow) {
  float kind = uGroundCover.w;
  bool ash = kind == 1.0;
  bool shore = kind == 3.0;
  bool urban = kind == 5.0;
  bool garden = kind == 6.0;
  bool dry = kind < 1.5 || urban;
  float relief = wash.r * 0.69 + scatter.r * 0.21 + fine.r * 0.10;
  float ridge = smoothstep(0.474,0.492,relief);
  float ridgeLip = ridge * (1.0 - smoothstep(0.496,0.525,relief));
  float pools = smoothstep(0.624,0.643,relief);
  float growth = clamp(wet * 0.23 + moss * 0.68 + (garden ? 0.14 : 0.0),0.0,0.8);
  float band = (wash.r * 0.48 + scatter.r * 0.41 + fine.r * 0.11) + growth;
  float other = smoothstep(0.51,0.68,band) * 0.63 + smoothstep(0.58,0.60,band) * 0.19;
  float fibers = scatter.a - 0.5;
  float gravel = scatter.b - 0.5;
  float chip = fine.b - 0.5;
  float fault = wash.g - 0.5;

  vec3 pigment = uGroundCover.rgb;
  if (dry && moss > 0.01) pigment = mix(pigment, vec3(0.29,0.421,0.235),moss);
  vec3 loam = mix(ground*vec3(0.79,0.78,0.81),pigment,(urban ? 0.44 : 0.69)*other*shadow);
  loam *= 0.89 + 0.14*ridge + 0.10*pools + 0.08*ridgeLip + 0.36*(scatter.r-0.5);
  // Ochre and pale dust over darker shale, with broken feathers along the contact.
  float deposit = smoothstep(0.27,0.31,0.66*wash.r+0.34*fine.r);
  vec3 talus = mix(vec3(0.255,0.266,0.281),ground*0.64,0.52);
  loam = mix(talus,loam,0.58+0.42*deposit);
  float chips = 1.0 - smoothstep(0.34,0.65,band);
  float tufts = smoothstep(0.36,0.68,band);
  loam *= 1.0 + gravel*(0.55+chips*0.97) + chip*0.46;
  loam += max(gravel,0.0)*mix(vec3(0.20,0.17,0.12),vec3(0.24,0.265,0.26),float(ash || urban))*chips;
  loam *= 1.0 + fibers*tufts*(dry?0.64:1.09);
  loam += max(fibers,0.0)*tufts*(dry?vec3(0.16,0.125,0.055):vec3(0.19,0.26,0.07));
  loam *= 1.0 + fault*(0.36+chips*0.67);
  if(ash)loam+=vec3(0.47,0.127,0.026)*max(-fault,0.0)*pools;
  if(shore)loam+=vec3(0.081,0.074,0.044)*pools;
  return mix(ground,loam,soil*shadow);
}

// Split the vegetation into broad meadows and a cooler, broken understory.
// The same tapered strokes read as straw in sunlight and litter in a wood.
vec3 paintUnderstory(vec3 ground, vec4 wash, vec4 scatter, vec4 fine, float cover, float decay, float marsh) {
  float kind = uGroundCover.w;
  bool ash = kind == 1.0;
  bool dry = kind < 1.5 || kind == 5.0;
  float woods = smoothstep(0.16, 0.72, cover + (scatter.r - 0.50) * 0.28);
  float damp = max(marsh, float(kind == 4.0) * 0.56);
  float toxin = smoothstep(0.11, 0.82, decay + (wash.r - 0.5) * 0.29);
  float drift = wash.r * 0.47 + scatter.r * 0.39 + fine.r * 0.14;
  float lush = drift + 0.19 * woods + 0.11 * damp + (dry ? -0.085 : 0.044);
  float turf = smoothstep(0.398, 0.52, lush);
  float shoots = smoothstep(0.535, 0.563, lush);
  float straw = smoothstep(0.535, 0.592, wash.r * 0.78 + fine.r * 0.22);
  vec3 rye = dry ? mix(uGroundCover.rgb, vec3(0.66, 0.49, 0.19), 0.48)
                 : mix(vec3(0.34, 0.54, 0.23), uGroundCover.rgb, 0.51);
  vec3 prairie = mix(rye, vec3(0.75, 0.61, 0.30), straw * (dry ? 0.55 : 0.40));
  if (ash) prairie = mix(prairie, vec3(0.38, 0.265, 0.15), 0.56);
  vec3 moss = mix(vec3(0.15, 0.31, 0.23), vec3(0.295, 0.465, 0.21), shoots);
  vec3 shade = mix(vec3(0.125, 0.22, 0.18), moss, 0.46 + 0.53 * smoothstep(0.41, 0.52, drift));
  if (dry) shade = mix(shade, ground * vec3(0.96, 0.89, 0.66), 0.42);
  vec3 field = mix(prairie, moss, damp * 0.81);
  vec3 color = mix(field, shade, woods);

  // Dark peat, dry reed mats and sulfurous flecks along the poisoned banks.
  float mat = smoothstep(0.46, 0.49, scatter.r * 0.67 + fine.r * 0.33);
  vec3 peat = mix(vec3(0.17, 0.155, 0.125), vec3(0.36, 0.385, 0.165), mat);
  peat = mix(peat, vec3(0.525, 0.41, 0.21), straw * 0.73);
  color = mix(color, peat, toxin * 0.91);
  float stroke = scatter.a - 0.5 + (fine.a - 0.5) * 0.42;
  float leaf = wash.a - 0.50;
  float drifts = smoothstep(0.453, 0.475, scatter.r * 0.77 + 0.23 * fine.r);
  float light = 0.75 + 0.20 * shoots + 0.095 * drifts + 0.39 * (fine.r - 0.5) + 0.31 * (scatter.r - 0.5);
  color *= light + stroke * 1.19 + 0.61 * leaf + 0.53 * (fine.b - 0.50);
  vec3 highlight = mix(vec3(0.25, 0.30, 0.12), vec3(0.64, 0.39, 0.086), woods);
  highlight = mix(highlight, vec3(0.57, 0.64, 0.12), toxin);
  color += highlight * (max(0.0, leaf) * 1.34 + max(0.0, stroke) * 0.82);
  float layer = max(0.71 * turf, max(woods * 0.88, toxin * 0.78));
  return mix(ground, color, layer * smoothstep(-0.76, -0.11, cover));
}

vec3 weatherPavement(vec3 cement, vec4 wash, vec4 aggregate, vec4 grit, float sol) {
  // Broad bands of worn cement and irregular fracture lines, never tiled joints.
  float exposed = smoothstep(0.38,0.68,wash.r*0.65+aggregate.r*0.35);
  float chips = aggregate.b - 0.50;
  float repair = smoothstep(0.42,0.44,wash.r*0.77+grit.r*0.23);
  vec3 c = cement * (0.84 + 0.16*exposed + 0.066*repair + 0.11*(aggregate.r-0.5));
  c *= 1.0 + (wash.g-0.5)*(0.86-exposed*0.5) + (aggregate.g-0.5)*0.28 + chips*(0.68-0.38*exposed);
  c += mix(vec3(0.02,0.02,0.045),vec3(0.046,0.037,0.013),sol)*(1.0-exposed);
  return c * (1.0 + (grit.b-0.5)*0.24 + (grit.a-0.5)*0.086);
}

// Inclined bedding crosses the facets, with weathered steps running through
// the face and a separate scatter of lichen and shale on upward-facing caps.
vec3 rockSurface(vec3 pos, vec3 normal, vec3 stone) {
  vec2 proj = pos.xz + pos.y * vec2(0.58,0.84);
  vec4 flake = texture(uTerrainDetail, proj * 0.053);
  vec4 grain = texture(uTerrainDetail, (proj.yx + vec2(pos.y,0.0)) * 0.143);
  float cap = smoothstep(0.57,0.93,normal.y);
  float deposit = pos.y*1.08+pos.x*0.068-pos.z*0.087+flake.r*0.66+grain.r*0.13;
  float level = fract(deposit);
  float shadow = 1.0-smoothstep(0.025,0.097,level);
  float rim = smoothstep(0.79,0.96,level);
  float variation = 0.81+flake.r*0.36+(grain.b-.5)*0.40+(flake.g-0.5)*0.96;
  vec3 wall = stone * variation * (1.0 - shadow*0.38 + rim*0.18 + step(.63,level)*.06);
  vec3 summit = stone * variation * (0.97+0.26*(flake.b-.5)+0.11*step(0.54,flake.r));
  float moss = smoothstep(0.416,0.641,flake.r*.82+grain.r*.18);
  summit = mix(summit, uGroundCover.rgb*(1.0+(flake.a-.5)*.92), moss*.76);
  vec3 color = mix(wall,summit,cap);
  color *= 1.0-uWeatherWetness*0.18;
  return mix(color,vec3(.83,.88,.92),clamp(cap*uWeatherSnow*(.74+flake.r*.32),0.0,1.0));
}

// A vent has its own cadence. Hashing the event number as well as the vent
// moves the next bubble and changes its delay, duration and maximum radius.
vec3 ventHash(vec3 seed) {
  vec3 h = fract(seed * vec3(0.1031, 0.1030, 0.0973));
  h += dot(h, h.yxz + 33.33);
  return fract((h.xxy + h.yxx) * h.zyx);
}

// Film, shaded dome and glints. After the film bursts only an expanding
// annulus remains. Keep the entire event inside its cell, including the AA.
vec3 seepBubble(vec2 p, float pixel) {
  vec2 cell = floor(p);
  vec3 vent = ventHash(vec3(cell, 1.73));
  float clock = uTime * (0.125 + 0.11 * vent.x) + vent.y;
  vec3 event = ventHash(vec3(cell, floor(clock)));
  float delay = 0.24 * vent.z + 0.21 * event.x;
  float age = (fract(clock) - delay) / (0.29 + 0.24 * event.z);
  if (age <= 0.0 || age >= 1.0) return vec3(0.0);
  vec2 q = fract(p) - 0.5 - (event.xy - 0.5) * 0.42;
  float grow = smoothstep(0.0, 0.62, age);
  float pop = smoothstep(0.58, 0.68, age);
  float radius = (0.072 + 0.082 * event.z) * (0.22 + 0.78 * grow) + max(0.0, age - 0.59) * 0.190;
  float aa = clamp(pixel * 0.52, 0.004, 0.041);
  float sd = length(q) - radius;
  float film = 1.0 - smoothstep(-aa, aa, sd);
  float inside = 1.0 - smoothstep(-aa, aa, sd + 0.022);
  float light = dot(q, vec2(-0.79, 0.61)) / radius;
  float shade = smoothstep(-0.39, -0.14, light);
  float lip = (1.0 - smoothstep(0.004, 0.010 + aa, abs(sd + 0.027))) * smoothstep(0.31, 0.76, -light);
  float spec = length(q - radius * vec2(-0.36, 0.31));
  float glint = 1.0 - smoothstep(radius * 0.16, radius * 0.30 + aa, spec);
  float fade = smoothstep(0.0, 0.14, age) * (1.0 - smoothstep(0.66, 1.0, age));
  return vec3(film - pop * inside, inside * (0.21 + shade * 0.58) * (1.0 - pop),
              mix(max(glint, lip * 0.86), film - inside, pop)) * fade;
}

vec3 seepSurface(vec2 world, vec2 dx, vec2 dy, float shore, float surge, bool solar, out vec3 glow) {
  // Slow, broad convection folds the smaller, faster scum filaments. Use
  // explicit gradients inside the masked branch for steady distant detail.
  float pixel = max(length(dx), length(dy));
  vec2 current = textureGrad(uPanelInkTex, world * 0.018 + uTime * vec2(0.0073, -0.0049),
                             dx * 0.018, dy * 0.018).ba - vec2(0.5, 0.72);
  vec2 curl = vec2(current.y, -current.x) * vec2(0.21, 0.079);
  vec3 liquid = textureGrad(uNoiseTex, world * 0.039 + curl + uTime * vec2(-0.0109, 0.0067),
                            dx * 0.039, dy * 0.039).rgb;
  float heat = liquid.r + current.x * 0.13 + current.y * 0.22 + 0.032 * surge;
  float aa = 0.006 + min(pixel, 0.35) * 0.054;
  float eddy = smoothstep(0.365 - aa, 0.392 + aa, heat);
  float film = smoothstep(0.505 - aa, 0.515 + aa, heat);
  float oil = smoothstep(0.59 - aa, 0.615 + aa, heat);
  float rim = 1.0 - smoothstep(0.006, 0.012 + aa, abs(heat - 0.492));
  float scum = smoothstep(0.72, 0.88, liquid.g + 0.21 * current.x) * film;
  float pores = smoothstep(0.81, 0.95, liquid.b) * (0.2 + scum * 0.8);
  float foam = smoothstep(0.48, 0.86, shore + 0.29 * (liquid.b - 0.5));
  vec3 well = solar ? vec3(0.04, 0.33, 0.39) : vec3(0.045, 0.315, 0.197);
  vec3 base = solar ? vec3(0.11, 0.62, 0.64) : vec3(0.178, 0.565, 0.227);
  vec3 seep = solar ? vec3(0.32, 0.75, 0.74) : vec3(0.397, 0.767, 0.22);
  vec3 froth = solar ? vec3(0.62, 0.97, 0.94) : vec3(0.84, 0.90, 0.31);
  vec3 color = mix(well, base, eddy);
  color = mix(color, seep, film);
  color = mix(color, froth, clamp(oil * 0.35 + scum * 0.55 + rim * 0.78 + foam * 0.83, 0.0, 1.0));
  color = mix(color, well, pores * 0.79);
  color += current.x * 0.078;

  vec2 vents = mat2(0.86, 0.51, -0.51, 0.86) * world;
  vec3 bubbles = seepBubble(vents * 0.254, pixel * 0.254);
  color = mix(color, well * 0.52, bubbles.x);
  color = mix(color, seep, bubbles.y);
  color = mix(color, mix(froth, vec3(1.0), 0.72), bubbles.z);
  float light = 0.085 + 0.12 * film + 0.105 * oil + 0.24 * rim + 0.13 * foam + 0.08 * scum;
  glow = (seep * light * (1.0 - 0.83 * bubbles.x) + froth * bubbles.z * 0.47) * (1.0 + 0.24 * surge);
  if(surge>.001) {
    // Evaporating tide lines ride the existing warped current, including at distant fords.
    float front=sin(.44*world.x-.31*world.y+current.x*6.+liquid.r*5.-uTime*2.6);
    float vein=1.-smoothstep(.03,.13+aa,abs(front+.42*current.y-.29));
    float boil=smoothstep(.4,.61,liquid.r+current.y*.14+.2*front);
    vec3 edgeCol=solar?vec3(.59,1.04,.87):vec3(.91,1.08,.23);
    color=mix(color,well*.54,surge*(1.-boil)*.63);
    color=mix(color,edgeCol,surge*(.46*vein+.23*boil+.23*foam));
    glow+=edgeCol*surge*(.23*vein+.071*boil);
  }
  return color;
}

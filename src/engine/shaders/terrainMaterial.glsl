// Baked, hand-inked ground art (see terrainInk.ts). Strokes are signed distances to the edge of a pen
// line, so each surface chooses how hard the nib presses. Stones, chips and tone plates are flat paint
// around neutral gray. Every lookup outside the main path passes explicit gradients.
uniform highp sampler2DArray uTerrainDetail;
uniform vec4 uGroundCover; // secondary pigment + landscape family
uniform vec3 uTurf[3];     // shaded, open and sunlit growth

const float INK_GRAIN = 0.0;
const float INK_REGIONS = 1.0;
const float INK_SOIL = 2.0;
const float INK_TURF = 3.0;
const float INK_PAVEMENT = 4.0;
const float INK_ROCK = 5.0;
const float RELIEF_GROUND = 6.0; // slopes of the soil in RG and of the turf in BA (see surfaceRelief.ts)
const float RELIEF_STONE = 7.0;  // slopes of the pavement in RG and of the rock in BA
const float REGION_SPAN = 112.0;
const float REGION_REACH = 8.75; // world units between the two ends of a region distance
const float SOIL_SPAN = 30.0;
const float TURF_SPAN = 24.0;
const float PAVEMENT_SPAN = 40.0;
const float ROCK_SPAN = 22.0;
const float COAT_SPAN = 52.0; // the region map again, drawn smaller on the caps of cliffs
const float STROKE_SLOPE = 42.5; // change in stroke value across one full tile

vec4 grainMask(vec2 uv) {
  return texture(uTerrainDetail, vec3(uv, INK_GRAIN));
}

// Coverage of a pen stroke. Positive pressure thickens the line and negative pressure lifts the nib.
float penLine(float value, float pressure, float aa) {
  return smoothstep(0.5 - aa, 0.5 + aa, value + pressure);
}

// Flat paint: ink and cast shade below neutral, sunlit faces above it.
vec3 paintRelief(vec3 color, float value, vec3 light) {
  float dark = clamp(1.0 - value * 2.0, 0.0, 1.0);
  float lit = clamp(value * 2.0 - 1.0, 0.0, 1.0);
  return mix(color * (1.0 - dark * 0.86), light, lit * 0.72);
}

// Theme grounds are authored dark. Lift them to a middle value and separate their hues, so that dark
// hulls and black outlines read against the land.
vec3 gradeGround(vec3 color, float sol) {
  float value = dot(color, vec3(0.2126, 0.7152, 0.0722));
  vec3 hue = color / max(value, 0.02);
  float lifted = 0.105 + value * 0.95 - value * value * 0.30;
  return max(vec3(0.0), lifted * mix(vec3(1.0), hue, 1.18)) * (1.0 - sol) + color * sol;
}

// The ground never competes with roofs and hulls. Tones above the knee crowd together below `ceiling`
// and gain colour instead, so pale sand and stone turn rich in full sun where they would have glowed.
vec3 calmGround(vec3 color, float ceiling) {
  float value = dot(color, vec3(0.2126, 0.7152, 0.0722));
  float knee = ceiling * 0.56;
  float over = max(value - knee, 0.0);
  float room = ceiling - knee;
  float calm = min(value, knee) + room * (1.0 - exp(-over / room));
  return max(vec3(0.0), mix(vec3(calm), color * (calm / max(value, 0.001)), 1.10 + 0.16 * smoothstep(0.0, room, over)));
}

// Open earth. Two chiselled region maps give three flat tones, with an ink contour that swells and
// lifts along the border and a comb of hatching just inside the shaded side.
vec3 inkSoil(vec3 ground, vec4 region, vec4 art, float hollow, float deposit, float px, float aa, float wet) {
  bool ash = uGroundCover.w == 1.0;
  float press = region.a;
  float low = smoothstep(-px, px, hollow);
  float deep = smoothstep(-px, px, hollow - 1.5 - press);
  float dust = smoothstep(-px, px, deposit) * (1.0 - low * 0.55);
  vec3 pigment = mix(ground, uGroundCover.rgb, 0.48);
  vec3 color = mix(ground, pigment, dust);
  color *= mix(vec3(1.0), vec3(0.72, 0.71, 0.80), low);
  color *= mix(vec3(1.0), vec3(0.84, 0.83, 0.92), deep);
  color *= 1.0 + (art.a - 0.5) * 0.92;
  // The lit lip sits on the high side of the contour.
  float lip = smoothstep(-0.62 - px, -0.42, hollow) * (1.0 - low) * smoothstep(0.42, 0.58, 1.0 - press);
  color *= 1.0 + 0.20 * lip;
  vec3 ink = mix(color * 0.30, uInkColor, 0.42);
  float nib = mix(-0.07, 0.21, press);
  float contour = 1.0 - smoothstep(nib - px * 0.5, nib + px * 0.5 + 0.02, abs(hollow));
  float rim = 1.0 - smoothstep(nib * 0.6 - px * 0.5, nib * 0.6 + px * 0.5 + 0.02, abs(deposit));
  float band = low * (1.0 - smoothstep(1.1, 2.6, hollow));
  float hatch = penLine(art.g, 0.05 - 0.5 * (1.0 - band), aa);
  float crack = penLine(art.r, 0.02 - 0.16 * wet - 0.10 * dust, aa);
  float rill = penLine(region.b, -0.02, max(0.02, px * 0.21));
  float lines = max(max(contour, crack), max(hatch * 0.72, max(rill * 0.55, rim * 0.42)));
  color = mix(color, ink, lines * 0.86);
  color = paintRelief(color, art.b, mix(color, vec3(0.93, 0.87, 0.76), 0.5) * 1.18);
  if (ash) color += vec3(0.42, 0.10, 0.02) * crack * deep;
  return color;
}

// Growth in three flat tones with tufts drawn root to tip.
vec3 inkTurf(vec3 ground, vec4 region, vec4 art, float hollow, float deposit, float woods, float toxin, float px, float aa) {
  float low = smoothstep(-px, px, hollow);
  float high = smoothstep(-px, px, deposit) * (1.0 - low);
  vec3 color = mix(uTurf[1], uTurf[2], high);
  color = mix(color, uTurf[0], max(low, woods * 0.8));
  color = mix(color, ground, 0.16);
  vec3 peat = mix(vec3(0.30, 0.31, 0.17), vec3(0.50, 0.46, 0.22), high);
  color = mix(color, peat, toxin * 0.86);
  color *= 1.0 + (art.a - 0.5) * 0.95;
  float dark = penLine(art.r, 0.02 + 0.03 * low, aa);
  float light = penLine(art.g, -0.01, aa);
  color = mix(color, mix(color * 0.40, uInkColor, 0.18), dark * 0.80);
  color = mix(color, color * 1.32 + vec3(0.05, 0.05, 0.01), light * 0.85);
  float nib = mix(-0.10, 0.13, region.a);
  float contour = 1.0 - smoothstep(nib - px * 0.5, nib + px * 0.5 + 0.02, abs(hollow));
  color = mix(color, color * 0.42, contour * 0.62);
  return paintRelief(color, art.b, color * 1.35 + vec3(0.06, 0.06, 0.02));
}

// Cast slabs: flat worn tones, broken joints, sharp fractures and chips with a lit lip.
vec3 inkPavement(vec3 cement, vec4 region, vec4 art, float seams, float aa, float sol) {
  vec3 color = cement * (1.0 + (art.a - 0.5) * 1.05);
  float press = (region.a - 0.5) * 0.09;
  float fracture = penLine(art.r, press - 0.015, aa);
  float joint = penLine(art.g, press * 0.6 - 0.02, aa) * seams;
  vec3 ink = mix(color * 0.40, uInkColor, 0.30 - 0.18 * sol);
  color = mix(color, ink, max(fracture * 0.88, joint * 0.46));
  return paintRelief(color, art.b, color * 1.24 + 0.05);
}

// Bedding, hatching and cut chips on the faces of a cliff; scree, cracks and growth on its caps.
// `lip` runs from -1 on top of a block, through 0 at its broken edge, to 1 at the foot of the wall.
vec3 rockSurface(vec3 pos, vec3 normal, vec3 stone, float lip, vec3 dx, vec3 dy, float px) {
  vec3 n = normalize(normal);
  bool cap = n.y > 0.62;
  bool alongZ = abs(n.x) > abs(n.z);
  float layer = cap ? INK_SOIL : INK_ROCK;
  float span = cap ? SOIL_SPAN : ROCK_SPAN;
  // Beds dip gently across the map, so neighbouring faces continue one another.
  float dip = pos.x * 0.068 - pos.z * 0.087;
  vec2 uv = cap ? pos.xz : vec2(alongZ ? pos.z : pos.x, pos.y + dip);
  vec2 du = cap ? dx.xz : vec2(alongZ ? dx.z : dx.x, dx.y + dx.x * 0.068 - dx.z * 0.087);
  vec2 dv = cap ? dy.xz : vec2(alongZ ? dy.z : dy.x, dy.y + dy.x * 0.068 - dy.z * 0.087);
  vec4 art = textureGrad(uTerrainDetail, vec3(uv / span, layer), du / span, dv / span);
  vec4 cut = textureGrad(uTerrainDetail, vec3(uv / span, cap ? RELIEF_GROUND : RELIEF_STONE), du / span, dv / span) * 2.0 - 1.0;
  gRelief = cap ? vec3(cut.r, 0.0, cut.g) : (alongZ ? vec3(0.0, cut.a, cut.b) : vec3(cut.b, cut.a, 0.0)) * 0.8;
  gRough = 0.94 - 0.45 * uWeatherWetness;
  gThin = 0.0;
  float aa = max(0.02, px * STROKE_SLOPE / span * 0.55);
  float sunward = dot(n, uSunDir);
  float shade = 1.0 - smoothstep(0.10, 0.42, sunward);
  vec3 color = stone * (1.0 + (art.a - 0.5) * (cap ? 1.3 : 2.5));
  // Pale beds run warm and dark beds run cool.
  if (!cap) color *= mix(vec3(0.94, 0.97, 1.08), vec3(1.05, 1.0, 0.93), smoothstep(0.42, 0.60, art.a));
  vec3 ink = mix(color * 0.26, uInkColor, 0.45);
  float bedding = penLine(art.r, cap ? 0.0 : 0.02, aa);
  float hatch = penLine(art.g, cap ? -0.5 : 0.05 - 0.4 * (1.0 - shade), aa);
  color = mix(color, ink, max(bedding * 0.88, hatch * 0.66));
  color = paintRelief(color, art.b, stone * 1.42 + 0.05);
  // A dry brush of sunlight along every broken edge, then a heavy line where the face turns under.
  float brush = 0.10 + 0.20 * art.a + 0.12 * sin(pos.x * 1.9 + pos.z * 2.3 + pos.y * 3.1);
  // A weathered coat lies on the caps in flat, ragged plates with a light pen line around them.
  if (cap) {
    vec4 coat = textureGrad(uTerrainDetail, vec3(pos.xz / COAT_SPAN, INK_REGIONS), dx.xz / COAT_SPAN, dy.xz / COAT_SPAN);
    float worn = (coat.r - 0.5) * REGION_REACH * (COAT_SPAN / REGION_SPAN);
    float nib = 0.09 * coat.a;
    float stained = smoothstep(-px * 0.5, px * 0.5, worn);
    color = mix(color, color * 0.42 + uGroundCover.rgb * vec3(0.52, 0.46, 0.44), stained * 0.78);
    color = mix(color, ink, 0.55 * (1.0 - smoothstep(nib, nib + px, abs(worn))));
  }
  color = calmGround(color, 0.48);
  float edge = smoothstep(-brush - 0.03, -brush, lip) * (1.0 - smoothstep(0.02, 0.05, lip));
  vec3 bare = stone * vec3(1.62, 1.55, 1.42) + 0.06;
  bare *= min(1.0, 0.86 / max(bare.r, max(bare.g, bare.b)));
  color = mix(color, bare, edge * 0.78);
  float under = smoothstep(0.06, 0.09, lip) * (1.0 - smoothstep(0.10 + brush * 0.25, 0.14 + brush * 0.3, lip));
  color = mix(color, ink, under * 0.6);
  color *= 1.0 - 0.26 * smoothstep(0.62, 0.66, lip);
  color *= 1.0 - uWeatherWetness * 0.18;
  return mix(color, vec3(0.68, 0.78, 0.92), clamp(smoothstep(0.55, 0.62, n.y) * uWeatherSnow * 1.05, 0.0, 1.0));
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

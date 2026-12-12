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

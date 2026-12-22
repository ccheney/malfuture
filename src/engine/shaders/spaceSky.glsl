// The camera and the floating map share a world frame. Project sight lines
// onto separate cloud and star shells behind the fractured world. Nothing
// in this pass samples the live map, fog, lights or the simulation.
const mat2 SKY_TURN = mat2(0.8, 0.6, -0.6, 0.8);
uniform float uPentadAtmosphere;

vec3 skyHash(vec2 p) {
  vec3 q = fract(p.xyx * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yxz + 33.33);
  return fract((q.xxy + q.yzz) * q.zyx);
}

float skyNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  vec4 h = fract(dot(i, vec2(0.06711056, 0.00583715))
    + vec4(0.0, 0.06711056, 0.00583715, 0.07294771));
  h = fract(52.9829189 * h);
  return mix(mix(h.x, h.y, f.x), mix(h.z, h.w, f.x), f.y);
}

float skyVapor(vec2 p) {
  float value = skyNoise(p) * 0.512;
  p = SKY_TURN * p * 2.11;
  value += skyNoise(p) * 0.265;
  p = SKY_TURN * p * 2.13;
  value += skyNoise(p) * 0.146;
  return value + skyNoise(SKY_TURN * p * 2.21) * 0.077;
}

// Stereographic charts keep constellations continuous while orbiting. The
// third coordinate is the local angular scale for sub-pixel star filtering.
vec3 starChart(vec3 eye, vec3 ray, float radius) {
  vec3 origin = eye / radius;
  float t = -dot(origin, ray);
  t += sqrt(max(0.0, 1.0 - dot(origin, origin) + t * t));
  vec3 n = origin + t * ray;
  return vec3(n.xz, t) * (2.0 / max(0.01, 1.0 - n.y));
}

vec3 stars(vec3 chart, float frequency, float size, float pixel) {
  vec2 uv = chart.xy * frequency;
  vec3 h = skyHash(floor(uv));
  vec2 off = fract(uv) - 0.13 - h.xy * 0.74;
  float width = frequency * max(size, pixel * chart.z * 0.59);
  float d = dot(off, off) / (width * width);
  float flux = h.z * h.z * min(1.0, frequency * size / width);
  float body = exp2(-d * 1.17) + 0.092 * exp2(-d * 0.079);
  if (h.z > 0.95 && frequency < 25.0) {
    vec2 axis = abs(off) / width;
    body += 0.26 * exp2(-min(axis.x, axis.y)*4.0 - max(axis.x, axis.y)*0.47);
  }
  return mix(vec3(0.56,0.77,1.0), vec3(1.0,0.85,0.65), h.y) * body * flux;
}

vec3 deepSpace(vec3 eye, vec3 ray, float pixel) {
  vec3 farSky = starChart(eye, ray, 6800.0);
  vec2 q = mat2(0.7071,0.7071,0.7071,-0.7071) * farSky.xy;
  q.y -= 0.768;
  float dust = skyVapor(q * 4.9 + 8.59);
  vec2 warp = vec2(dust,skyVapor(q*3.49+19.882));
  float billow = skyVapor(q*vec2(3.2,6.9) + warp*1.081);
  float filaments = skyVapor(q * 22.0 + warp * 2.73 + billow);
  float lane = abs(q.y - q.x*0.349 + (dust-0.5)*0.429 + (billow-0.5)*0.185);
  float cloud = smoothstep(0.26, 0.78, billow) * (0.49 + filaments) * (0.378 + exp2(-lane*5.9));
  vec3 color = vec3(0.019,0.033,0.081)
    + mix(vec3(0.056,0.253,0.352), vec3(0.284,0.119,0.318), smoothstep(0.373,0.632,dust)) * cloud;
  color += vec3(0.288,0.207,0.235) * smoothstep(0.53,0.84,billow) * filaments * exp2(-lane*3.7);
  color *= 1.0 - 0.55*smoothstep(0.535,0.819,filaments) * exp2(-lane*9.0);
  color += stars(farSky, 75.0, 0.00051, pixel) * (0.51 + 0.66 * cloud);
  color += stars(starChart(eye, ray, 2160.0), 24.0, 0.00089, pixel);
  color += stars(starChart(eye, ray, 877.0), 10.9, 0.00138, pixel) * 1.15;
  return color;
}

vec3 spaceSky(vec2 uv) {
  // Row lengths recover the perspective for both axes including ultrawide
  // views, without an inverse matrix or any extra uniforms.
  mat3 rows = transpose(mat3(uViewProj));
  vec2 focal = max(vec2(length(rows[0]),length(rows[1])),vec2(0.01));
  vec3 ray = normalize(transpose(mat3(uView)) * vec3((uv*2.0-1.0)/focal,-1.0));
  float pixel = 2.0/(uResolution.y*focal.y);
  vec3 eye = uCameraPos - vec3(0.5*uMapWorldSize,0.0,0.5*uMapWorldSize);
  vec3 sky = deepSpace(eye,ray,pixel);
  if (uPentadAtmosphere > 0.) {
    // Start in the same haze as Vesper's distant spires. The stars come
    // through as the city clears the air over the polar sea.
    float clouds = skyVapor(ray.xz * 5.7 + vec2(7.3, 2.1));
    float high = smoothstep(-.65, .25, ray.y + .18 * (clouds - .5));
    vec3 air = mix(vec3(.29, .47, .63), vec3(.043, .113, .248), high);
    sky = mix(sky, air + .073 * (clouds - .5), uPentadAtmosphere);
  }
  return sky;
}

// Orbital Sat-Scan. The rotating fan and contact glints share the same azimuth.
void shadeSatScan(vec2 p, float angle, float age, inout vec3 col, inout float alpha) {
  float r = length(p);
  if (r > 1.0) discard;
  vec2 axis = vec2(cos(angle), sin(angle));
  vec2 local = vec2(dot(p, axis), dot(p, vec2(-axis.y, axis.x)));
  float ahead = smoothstep(0.015, 0.11, local.x);
  float pixel = clamp(fwidth(r), 0.001, 0.018);
  float dist = abs(local.y);
  float line = (1.0 - smoothstep(0.0, pixel*1.68, dist)) * ahead;
  float halo = exp(-dist * 54.0) * ahead;
  float wake = max(-local.y, 0.0) / max(0.08,r);
  float fan = ahead * exp(-wake * 4.8) * (1.0 - smoothstep(-0.014, 0.0, local.y));
  float dotLight = exp(-length(vec2(local.x - 0.985,local.y))*53.0);

  // A single travelling pulse resolves into a soft, segmented horizon.
  float birth = age < 0.0 ? 1.0 : clamp(age / 1.36, 0.0, 1.0);
  float echo = 1.0 - (1.0-birth)*(1.0-birth);
  float delta = r-echo;
  float arrival = (1.0-smoothstep(0.0,0.006+pixel,abs(delta))) * (1.0-smoothstep(0.5,1.0,birth));
  float wash = exp(-abs(delta)*12.0) * (1.0-birth);
  float rim = 1.0 - smoothstep(0.0, 0.002+1.1*pixel, abs(r-0.99));
  float horizon = exp((r-1.0)*26.0);
  float theta = atan(p.y, p.x + 0.000001);
  float segment = smoothstep(0.08,0.14,abs(fract(theta * 1.90986 + 0.5)-0.5));
  float glint = smoothstep(0.80, 0.99, cos(8.0*theta));
  float range = rim*(0.19+0.45*segment+glint*0.34) + horizon*(0.08+glint*0.23);

  // A fine survey lattice only appears under the moving light.
  vec2 cell = abs(fract(p * 13.0 + 0.5) - 0.5);
  float grid = 1.0-smoothstep(0.0,0.018+pixel*10.0,min(cell.x,cell.y));
  float knots = 1.0-smoothstep(0.01,0.048+pixel*8.0,length(cell));
  float lattice = (grid*0.44+knots) * (fan*0.68 + 0.13*horizon + wash);
  float origin = exp(-r*51.0);
  float bright = line * 0.8 + dotLight + arrival * 0.68 + origin + knots * fan;
  float glow = 0.39*halo + fan*0.31 + wash*0.24 + lattice*0.68 + range;
  vec3 teal = mix(vec3(0.04,0.65,0.94),vec3(0.12,1.0,0.84),r);
  col = mix(teal,vec3(0.89,1.0,1.0),clamp(bright+0.31*rim,0.0,1.0));
  alpha *= min(1.0,bright+glow+0.022) * (0.45+0.55*smoothstep(-0.16,0.05,-delta));
}

// Short-lived, fluted light shaft at acquisition. Soft ends hide the billboard.
void shadeDownlink(vec2 uv, float age, inout vec3 col, inout float alpha) {
  float x = abs(uv.x*2.0-1.0);
  float h = uv.y;
  float u = x/(0.52+0.44*h);
  float curtains = 0.55+0.45*cos(22.0*u + 1.7*sin(h*4.0-age*3.0));
  float core = exp(-u*24.0);
  col = mix(vec3(0.08,0.82,1.0), vec3(0.9,1.0,1.0),core);
  alpha *= (core*1.2 + exp(-u*3.0)*curtains*0.53) *
    (1.0-smoothstep(0.04,1.0,h)) * smoothstep(0.0,0.02,h) * (1.0-smoothstep(0.75,1.0,x));
}

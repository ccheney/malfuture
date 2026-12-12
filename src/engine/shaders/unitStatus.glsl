// The luminous parts of a status effect follow the silhouette, leaving
// the centre clear for the model. Phase is supplied by the renderer, so the
// reduced-motion pose has no shader animation, even for a moving camera.
float silk(float distanceToStrand, float width) {
  float d = distanceToStrand / width;
  return 1.0 / (1.0 + d*d);
}

float pinlight(vec2 p) {
  vec2 d = abs(p);
  return silk(length(d),0.042) + 0.58*silk(d.x+0.21*d.y,0.019) + 0.42*silk(d.y+0.33*d.x,0.012);
}

void shadeUnitStatus(float mode,vec2 p,vec2 data,inout vec3 col,inout float alpha) {
  float t = data.x;
  float level = data.y;
  float x = abs(p.x);
  float y = p.y;
  float r = length(p);
  float fade = 1.0-smoothstep(0.73,1.0,max(x,abs(y)));
  if (fade < 0.01) discard;
  vec4 grain = texture(uFxNoise, vec2(p.x*0.45,p.y*0.4 - t*0.077));
  float mist = grain.r - 0.49;
  float phase = t + 3.9*y + 0.34*p.x;
  float sheen = 0.0;
  float wisp = 0.0;
  float points = 0.0;
  vec3 pearl = vec3(1.0,0.97,0.81);
  if (mode < 50.5) {
    // Salvaged plating: one or two liquid-gold ribbons swept back along the flanks.
    float s = (x-0.47)*2.8;
    float dy = y+0.32-s*s*0.36 + 0.09*sin(phase + x*6.0);
    float mask = smoothstep(0.29,0.57,x)*(1.0-smoothstep(0.70,0.99,x));
    float ridge = silk(dy,0.032);
    if (level>1.5) ridge += 0.93*silk(dy-0.17-0.035*sin(x*8.0+t),0.027);
    sheen = ridge*mask;
    wisp = silk(dy,0.2)*mask*(0.48+mist);
    points = pinlight(vec2(x-0.65-0.13*sin(t*1.38),dy))*mask;
  } else if (mode < 51.5) {
    // Bounty: two orbiting amber glints with long, fading comet tails.
    vec2 q = vec2(p.x,p.y*1.35);
    float a = atan(q.y,q.x+0.00001) - t*0.86;
    float dr = length(q)-0.71-0.03*sin(a*3.0+t);
    float trail = pow(max(0.0,0.5+0.5*cos(2.0*a+1.05)),3.0);
    points = pinlight(vec2(sin(a)*0.72,dr));
    sheen = 0.86 * silk(dr,0.021)*trail;
    wisp = silk(dr,0.11)*trail*0.63;
  } else if (mode < 52.5) {
    // Thermal vulnerability: asymmetric heat haze and fine rose-coloured jets.
    float h = (y+0.33)*0.85;
    float drift = 0.082*sin(t*1.8+p.x*4.2-y*6.0)+0.12*mist;
    float dx = x-0.52+drift+h*0.16;
    float flame = smoothstep(-0.09,0.18,h)*(1.0-smoothstep(0.21,1.04,h+mist));
    wisp = flame*silk(dx,0.18)*(0.66+grain.g);
    sheen = flame*(silk(dx,0.035)+0.54*silk(dx-0.09-0.13*h,0.022));
    float spark = fract(h-t*0.52+0.32*p.x);
    points = pinlight(vec2(dx+0.08,spark-0.5))*flame*sin(3.141593*spark);
    pearl = vec3(1.0,0.69,0.31);
  } else if (mode < 53.5 || (mode > 55.5 && mode < 56.5)) {
    // Prey scent and metamorphosis use opposing currents of lilac and mint.
    bool cocoon = mode>55.5;
    float wave = sin(phase);
    float dx = x-(cocoon ? 0.66 : 0.61)+ y*y*(cocoon ? 0.64 : 0.2) + wave*0.10;
    float twist = 0.18*cos(phase*1.37);
    float filaments = silk(dx,0.028) + 0.68*silk(dx+twist,0.018);
    float rise = smoothstep(-0.81,-0.13,y);
    sheen = filaments*(0.35+0.58*rise);
    wisp = silk(dx,0.19)*(0.39+0.52*grain.g+mist);
    if (cocoon) wisp += silk(dx+0.18,0.28)*level*(0.2+0.24*grain.b);
    float spark = fract(y*0.62 - t*0.18+0.37*p.x);
    points = pinlight(vec2(dx,spark-0.5))*rise*sin(3.141593*spark);
    pearl = mix(vec3(0.95,0.73,1.0),vec3(0.55,1.0,0.89),0.5+0.5*wave);
  } else if (mode < 54.5) {
    // EMP: interrupted current just outside the hull.
    float dx = x-0.57 + 0.38*y*y + mist*0.37 + (grain.a-0.5)*0.061;
    float broken = smoothstep(-0.6,0.45,cos(7.3*y-t*2.5+p.x*4.0));
    sheen = (silk(dx,0.026)+0.52*silk(dx+0.12*grain.g,0.024))*broken;
    wisp = silk(dx,0.17)*(0.27+0.43*broken);
    points = pinlight(vec2(dx,y-0.36*sin(t*2.1+p.x*3.0)));
    pearl = vec3(0.72,0.98,1.0);
  } else if (mode < 57.5) {
    // Vitrix exposure and corrosive bile. Each active stack lifts a separate bead.
    float side = x - 0.56 + sin(phase)*0.066 + y*0.1;
    float mask = 1.0-smoothstep(-0.34,0.85,y);
    wisp = silk(side,0.21)*mask*(0.62+grain.g*0.45+mist);
    sheen = silk(side,0.044)*grain.g*mask;
    if (mode<56.0) wisp *= 0.64;
    for (int i=0; i<3; i++) {
      if (float(i) >= level) break;
      float cycle = fract(0.23*t+float(i)*0.336);
      float dx = p.x - 0.57*cos(float(i)*2.40+t*0.74);
      float dy = mode>57.0 ? y-0.39+cycle*1.1 : y+0.59-cycle*1.45;
      points += pinlight(vec2(dx,dy))*sin(3.141593*cycle);
    }
    pearl = vec3(0.83,1.0,0.69);
  } else {
    // Surface interaction: directional light catches at anchor feet or hover jets.
    float a = atan(y,p.x+0.00001);
    float lobes = mode<58.5 ? pow(max(0.0,-cos(4.0*a)),4.0) : 0.4+0.3*cos(3.0*a+t);
    float dr = r - 0.63 - 0.025*sin(t+4.0*a) - mist*0.081;
    sheen = silk(dr,0.024)*lobes;
    wisp = silk(dr,0.18)*(lobes*0.64 + 0.16*grain.g);
    points = silk(dr,0.054)*lobes*grain.g;
    fade *= 1.0-smoothstep(0.8,1.0,r);
  }
  col = mix(vColor,pearl,clamp(0.59*sheen+points*0.95,0.0,1.0));
  alpha *= fade * min(1.0, wisp*0.67 + sheen*0.92 + points);
}

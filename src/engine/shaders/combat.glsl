// The long axis of a ribbon runs from vUv.y = 0 at the tail to 1 at the head.
// The same field is sampled across all sections of a curved wake.
float glowLine(float d, float width) {
  float x = d / width;
  return 1.0 / (1.0+x*x);
}

void shadeCombat(float mode, vec2 uv, vec2 data, inout vec3 col, inout float alpha) {
  vec2 p = uv*2.0-1.0;
  float x = abs(p.x);
  float y = uv.y;
  float t = data.x;
  float detail = data.y;
  float fringe = 1.0-smoothstep(0.73,1.0,x);
  vec3 white = vec3(1.18,1.12,0.99);
  if (mode < 60.5) {
    // Copper tracer with a needle-bright core and a stretched ember at the tip.
    float d = x/(0.42+0.58*y);
    float streak = glowLine(d,0.134);
    float head = glowLine(length(vec2(p.x,(y-0.915)*7.5)),0.34);
    col = mix(col,white,min(1.0,streak*y+head));
    alpha *= fringe*smoothstep(0.0,0.78,y)*(1.0-smoothstep(0.94,1.0,y)) *
             (0.49*glowLine(d,0.52)+streak+head);
  } else if (mode < 61.5) {
    // A hot, short exhaust transitioning into turbulent graphite vapour.
    vec4 n = texture(uFxNoise,vec2(0.25*p.x+t*0.04,0.83*y+t*0.56));
    float drift = (n.r-0.5)*0.85;
    float d = abs(p.x+drift*(1.0-y));
    float plume = 0.47+n.r*0.41+n.g*0.18;
    float heat = y*y * (1.23+n.g*0.23) - d*0.46;
    vec3 exhaust = mix(col,vec3(1.0,0.77,0.19),smoothstep(0.56,0.84,heat));
    col = mix(vec3(0.19,0.18,0.235)+n.r*0.29,exhaust,smoothstep(0.30,0.66,heat));
    col = mix(col,white,smoothstep(0.86,1.24,heat));
    alpha *= fringe*(1.0-smoothstep(0.03,plume,d))*smoothstep(0.0,0.53,y)*(0.39+0.64*y);
  } else if (mode < 62.5) {
    // Flash with a white kernel, a warm corona and fine diffracted rays.
    float r = length(p);
    float axis = min(x,abs(p.y));
    float glint = glowLine(axis,0.026)*(1.0-smoothstep(0.0,0.95,r));
    float inner = glowLine(r,0.15);
    col = mix(col,white,min(1.0,inner*1.82+glint*0.7));
    alpha *= (1.0-smoothstep(0.72,1.0,r))*(inner*1.47+glint*0.72+glowLine(r,0.44)*0.43);
  } else if (mode < 63.5) {
    // Fire curls into a broad, ragged front.
    vec2 q = vec2(p.x*0.29,y*0.83-t*0.99);
    vec4 n = texture(uFxNoise,q);
    vec4 roll = texture(uFxNoise,q.yx*1.67+n.r*0.26);
    float d = abs(p.x+0.39*(n.r-0.5)+0.15*sin(8.0*y-t*4.0));
    float edge = 1.0-d+(roll.r-0.5)*1.09+(n.r-0.5)*0.76-0.18*n.g;
    float heat = edge-0.36*y;
    col = mix(vec3(0.49,0.04,0.08),col,smoothstep(0.02,0.45,heat));
    col = mix(col,vec3(1.1,0.76,0.08),smoothstep(0.4,0.82,heat));
    col = mix(col,white,smoothstep(0.83,1.22,heat));
    alpha *= fringe*smoothstep(0.02,0.45,edge)*smoothstep(0.0,0.17,y)*
      (1.0-smoothstep(0.87,1.02,y+0.085*d-0.05*(n.r-0.5)));
  } else if (mode < 64.5) {
    // Suspended acid beads stretch out of a luminous viscoelastic thread.
    float u = y*5.0+t*1.63;
    float d = abs(p.x+(1.0-y)*0.41*sin(u*2.3));
    float bead = length(vec2(d,fract(u)-0.5));
    float pearl = 1.0-smoothstep(0.12,0.22,bead);
    float vein = glowLine(d,0.12+0.17*y);
    col = mix(col,vec3(0.88,1.0,0.47),clamp(vein*0.8+pearl,0.0,1.0));
    alpha *= fringe*smoothstep(0.0,0.65,y)*(pearl+vein*0.93+0.34*glowLine(d,0.54));
  } else if (mode < 65.5) {
    // Electric filaments split and meet at the tip.
    vec4 n = texture(uFxNoise,vec2(y*0.85,t*0.31));
    float branch = (n.r-0.5)*2.5+(n.a-0.5)*0.18;
    float dx = abs(p.x-branch*sin(y*3.141593));
    float arc = glowLine(dx,0.064)+glowLine(abs(p.x+branch*0.72),0.041)*0.57;
    col = mix(col,vec3(0.74,1.0,1.21),min(1.0,arc));
    alpha *= fringe*smoothstep(0.0,0.55,y)*(arc+0.61*glowLine(x,0.42));
  } else if (mode < 67.5) {
    // Prism light splits at the edges. Rail discharge leaves a coiling blue wake.
    bool rail = mode>66.5;
    float s = y * detail;
    float cycle = s*(rail?3.54:1.21) - t*7.0;
    float v = sin(cycle);
    float envelope = smoothstep(0.0,0.1,y)*(1.0-smoothstep(0.9,1.0,y));
    float separation = (rail?0.51*v:0.18+0.115*sin(cycle*1.75))*envelope;
    float a = glowLine(p.x-separation,0.047);
    float b = glowLine(p.x+separation,0.055);
    float core = glowLine(x,rail?0.08:0.069);
    float caustic = 0.5+0.5*cos(cycle*1.93);
    vec3 fringeColor = rail ? vec3(0.15,0.66,1.0) : mix(vec3(0.09,0.93,1.0),vec3(1.0,0.2,0.76),smoothstep(-0.14,0.14,p.x));
    col = mix(fringeColor,white,min(1.0,core*1.52 + 0.28*a));
    float strands = rail ? (a*(0.37+0.26*cos(cycle))+b*0.21) : (a+b)*0.52;
    alpha *= fringe*(core*1.68 + strands + glowLine(x,0.32)*(0.31+0.28*caustic));
  } else if (mode < 68.5) {
    // The wake remains continuous across adjacent sections on a high arc.
    float u = mix(data.x,data.y,y);
    float plasma = glowLine(x,0.135+u*0.09);
    float sparks = glowLine(abs(x-0.52+0.23*sin(u*20.0)),0.038)*smoothstep(0.6,1.0,sin(u*56.0));
    col = mix(col,white,plasma*u*u);
    alpha *= fringe*smoothstep(0.0,0.83,u)*(plasma*1.3+0.36*glowLine(x,0.61)+sparks*0.69);
  } else if (mode < 69.5) {
    // Disruption sweeps the actual affected area. Leave a quiet rim at full radius.
    float r = length(p);
    if (r>1.0) discard;
    vec4 n = texture(uFxNoise,p*0.54+vec2(t*0.12,-t*0.26));
    float d = r-detail + (n.r-0.5)*0.108;
    float fork = glowLine(d,0.012)+glowLine(d+0.076*n.g,0.007);
    float halo = glowLine(d,0.117);
    col = mix(col,vec3(0.65,0.99,1.12),min(1.0,fork));
    alpha *= (0.55*halo+0.8*fork+0.25*glowLine(1.0-r,0.009)+0.23*n.g*step(r,detail));
  } else if (mode < 70.5) {
    float r = length(p);
    float a = atan(p.y,p.x+0.00001);
    float rays = pow(0.5+0.5*cos(7.0*a+1.82*sin(a*4.0)+detail),6.0);
    float shape = (rays+0.35*glowLine(r,0.22))*(1.0-smoothstep(0.22,0.94,r));
    col = mix(col,white,1.0-smoothstep(0.04,0.36,r));
    alpha *= (shape+glowLine(r,0.28)*(1.0-t))*smoothstep(t*0.43,t*0.43+0.11,r);
  } else if (mode < 71.5) {
    // Swarm drone. A pair of dark swept wings frames a tiny luminous eye.
    float wing = 1.0-smoothstep(0.07,0.21,abs(p.y-0.32+0.68*x));
    float eye = glowLine(length(p),0.24);
    col = mix(vec3(0.034,0.055,0.084),col,min(1.0,eye*2.3));
    alpha *= fringe*(wing+eye*1.6)*(1.0-smoothstep(0.71,0.95,abs(p.y)));
  } else {
    // Ground warning. Four inward travelling notches and a broken, hairline perimeter.
    float r = length(p);
    float a = atan(p.y,p.x+0.00001);
    float pixel = max(0.007,fwidth(r));
    float ticks = smoothstep(0.28,0.78,cos(a*4.0));
    float d = r-0.94 + (detail>0.5 ? abs(sin(2.0*a))*0.36 : 0.0);
    float mask = detail>0.5 ? ticks : (0.36+0.64*smoothstep(-0.35,0.12,cos(a*12.0)));
    alpha *= (glowLine(d,pixel*1.45)+0.23*glowLine(d,0.088))*mask*(1.0-smoothstep(0.965,1.0,r));
    col += vec3(0.34)*ticks*t;
  }
}

// The long axis of a ribbon runs from vUv.y = 0 at the tail to 1 at the head.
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
  float fringe = 1.0-smoothstep(0.78,1.0,x);
  if (mode < 60.5) {
    // Copper tracer with a bright sliver and a pointed tip.
    float d = x/(0.09+0.53*y);
    float head = length(vec2(p.x*1.48,(y-0.87)*7.7));
    float shape = min(max(d,(y-0.74)*6.6),head);
    celStroke(shape,FX_WHITE,col,alpha);
    alpha *= fringe*smoothstep(0.0,0.47,y)*(1.0-smoothstep(0.946,1.0,y));
  } else if (mode < 61.5) {
    // Graphite exhaust breaks into lit lobes behind the flame.
    vec4 n = texture(uFxNoise,vec2(0.25*p.x+t*0.04,0.83*y+t*0.56));
    float drift = (n.r-0.5)*0.85;
    float d = abs(p.x+drift*(1.0-y));
    float edge = 0.33+n.r*0.44+n.g*0.14-d;
    float heat = y*y * (1.18+n.g*0.29)-d*0.47-0.24;
    float w = clamp(fwidth(edge),0.012,0.09);
    col = celFlame(col,heat,clamp(fwidth(heat),0.018,0.07),celSoot(n.r-0.14*p.x,w));
    col = mix(FX_INK,col,smoothstep(-w,2.0*w,edge));
    alpha *= fringe*smoothstep(-w,w,edge)*smoothstep(0.0,0.45,y)*(0.5+0.51*y);
  } else if (mode < 62.5) {
    // A small hand-inked star with long cardinal rays.
    vec2 q = abs(p);
    float d = max(q.x,q.y)+min(q.x,q.y)*4.0;
    float facets = abs(q.x-q.y)*2.9 + (q.x+q.y)*0.65;
    celStroke(min(d,facets*1.52)*1.25,FX_WHITE,col,alpha);
    alpha *= 1.0-smoothstep(0.79,1.0,length(p));
  } else if (mode < 63.5) {
    // Use the same fire palette and line weight as the rolling blast.
    vec2 q = vec2(p.x*0.29,y*0.83-t*0.99);
    vec4 n = texture(uFxNoise,q);
    vec4 roll = texture(uFxNoise,q.yx*1.67+n.r*0.26);
    float d = abs(p.x+0.34*(n.r-0.5)+0.12*sin(8.0*y-t*4.0));
    float cloud = (roll.r-0.5)*0.91+(n.r-0.5)*0.63-0.14*n.g;
    float edge = min(0.78-d+cloud,(1.0-y)*3.5-0.31*d+cloud*0.37);
    float heat = 0.98-d+cloud-0.38*y;
    float w = clamp(fwidth(edge),0.01,0.06);
    col = celFlame(col,heat,clamp(fwidth(heat),0.016,0.064),FX_INK);
    col = mix(FX_INK,col,smoothstep(w*0.35,2.45*w,edge));
    alpha *= fringe*smoothstep(-w,w,edge)*smoothstep(0.0,0.12,y);
  } else if (mode < 64.5) {
    // Suspended beads, with a pale highlight along the illuminated side.
    float u = y*5.0+t*1.63;
    float dx = p.x+(1.0-y)*0.41*sin(u*2.3);
    float bead = length(vec2(dx*0.77,fract(u)-0.5));
    float shape = min(bead*3.42,abs(dx)/(0.08+0.29*y));
    celStroke(shape,vec3(0.88,1.0,0.47),col,alpha);
    alpha *= fringe*smoothstep(0.0,0.37,y);
  } else if (mode < 65.5) {
    // Electric filaments split and meet at the tip.
    vec4 n = texture(uFxNoise,vec2(y*0.85,t*0.31));
    float branch = ((n.r-0.5)*2.5+(n.a-0.5)*0.18)*sin(y*3.141593);
    float d = min(abs(p.x-branch),1.6*abs(p.x+branch*0.72));
    celStroke(d*5.65,vec3(0.74,1.0,1.21),col,alpha);
    alpha *= fringe*smoothstep(0.0,0.47,y);
  } else if (mode < 67.5) {
    // Prism light splits at the edges. Rail discharge leaves a coiling blue wake.
    bool rail = mode>66.5;
    float cycle = y*detail*(rail?3.54:1.21) - t*7.0;
    float envelope = smoothstep(0.0,0.1,y)*(1.0-smoothstep(0.9,1.0,y));
    float separation = (rail?0.51*sin(cycle):0.22+0.115*sin(cycle*1.75))*envelope;
    float nearStrand = abs(p.x-separation);
    float farStrand = abs(p.x+separation);
    float width = rail ? 0.25 : 0.19;
    float d = min(x/width,min(nearStrand,farStrand)/(rail?0.084:0.131));
    col = rail ? vec3(0.11,0.65,1.0) : mix(vec3(0.09,0.93,1.0),vec3(1.0,0.2,0.76),smoothstep(-0.11,0.11,p.x));
    vec3 center = mix(vec3(1.1,1.1,1.0),col,0.77*smoothstep(width*0.5,width,x));
    celStroke(d,center,col,alpha);
    if (rail && x>width) alpha *= 0.68+0.29*cos(cycle)*sign(p.x);
    alpha *= fringe;
  } else if (mode < 68.5) {
    // Continuous flame edge across adjacent sections of an arcing trail.
    float u = mix(data.x,data.y,y);
    float spark = abs(x-0.52+0.23*sin(u*20.0))*17.0+max(0.0,0.93-sin(u*56.0))*4.0;
    float d = min(x/(0.12+0.48*u),spark);
    celStroke(d,mix(vec3(1.0,0.64,0.09),FX_WHITE,u),col,alpha);
    alpha *= fringe*smoothstep(0.0,0.61,u);
  } else if (mode < 69.5) {
    float r = length(p);
    if (r>1.0) discard;
    vec4 n = texture(uFxNoise,p*0.54+vec2(t*0.12,-t*0.26));
    float d = r-detail + (n.r-0.5)*0.108;
    float fork = min(abs(d),abs(d+0.076*n.g)*1.66);
    celStroke(fork*25.0,vec3(0.65,0.99,1.12),col,alpha);
  } else if (mode < 70.5) {
    // Tapered, unequally spaced splinters around a flash.
    float r = length(p);
    float a = atan(p.y,p.x+0.00001);
    float rays = pow(0.5+0.5*cos(7.0*a+1.82*sin(a*4.0)+detail),6.0);
    float edge = 0.22+0.64*rays-r;
    float w = clamp(fwidth(edge),0.014,0.094);
    col = mix(col,FX_WHITE,1.0-smoothstep(0.31-w,0.31+w,r));
    col = mix(FX_INK,col,smoothstep(-w,1.24*w,edge));
    alpha *= smoothstep(-w,w,edge)*smoothstep(t*0.43,t*0.43+0.08,r);
  } else if (mode < 71.5) {
    float wing = 1.0-smoothstep(0.07,0.21,abs(p.y-0.32+0.68*x));
    float eye = glowLine(length(p),0.24);
    col = mix(FX_INK,col,min(1.0,eye*2.3));
    alpha *= fringe*(wing+eye*1.6)*(1.0-smoothstep(0.71,0.95,abs(p.y)));
  } else {
    float r = length(p);
    float a = atan(p.y,p.x+0.00001);
    float pixel = max(0.007,fwidth(r));
    float ticks = smoothstep(0.28,0.78,cos(a*4.0));
    float d = r-0.94 + (detail>0.5 ? abs(sin(2.0*a))*0.36 : 0.0);
    float mask = detail>0.5 ? ticks : smoothstep(0.02,0.84,cos(a*12.0));
    alpha *= (glowLine(d,pixel*1.45)+0.23*glowLine(d,0.088))*mask*(1.0-smoothstep(0.965,1.0,r));
    col += vec3(0.34)*ticks*t;
  }
}

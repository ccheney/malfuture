// The long axis of a ribbon runs from vUv.y = 0 at the tail to 1 at the head.
// Every width comes from gPx, so no branch takes a derivative of its own.
float glowLine(float d, float width) {
  float x = d / width;
  return 1.0 / (1.0+x*x);
}

float spike(float angle, float at, float wide, float len, float curve) {
  return len*pow(max(0.0,1.0-abs(abs(angle)-at)/wide),curve);
}

// A muzzle flash drawn in one stroke, seen from the side of the barrel. The mount sits at the origin.
// The faction decides how many tongues it has and how they end.
void shadeMuzzle(vec2 uv, float age, float style, inout vec3 col, inout float alpha) {
  vec2 q = vec2((uv.x*2.0-1.0)*1.3,uv.y*2.7);
  float px = 0.5*(gPx.x*1.3+gPx.y*1.35);
  float r = length(q);
  float a = atan(q.x,q.y+0.0001);
  float reach;
  if (style < 0.5) {
    reach = max(spike(a,0.0,0.5,2.55,1.5),spike(a,0.92,0.5,1.3,1.4));
  } else if (style < 1.5) {
    reach = max(spike(a,0.0,0.2,2.6,0.9),max(spike(a,0.5,0.17,1.7,0.9),spike(a,1.12,0.2,1.05,0.9)));
  } else if (style < 2.5) {
    reach = max(spike(a,0.0,0.62,2.0,0.55),spike(a,0.86,0.42,1.35,0.5));
  } else if (style < 3.5) {
    reach = max(spike(a,0.0,0.24,2.55,1.0),(0.72+0.78*pow(abs(cos(a*4.5)),5.0))*step(abs(a),1.75));
  } else {
    float torn = fxNoise(vec2(a*0.9,age*0.4+0.3),0.6).r;
    reach = max(spike(a,0.0,0.8,2.9,1.3),spike(a,1.0,0.6,1.7,1.2))*(0.5+0.95*torn);
  }
  reach = max(reach,0.24)*(0.72+0.42*sqrt(age));
  float edge = reach-r;
  float w = px*1.3+0.006;
  float heat = 1.0-r/reach-0.55*age;
  vec3 hot = mix(col,sqrt(col)+vec3(0.08,0.19,0.01),smoothstep(0.24,0.28,heat));
  hot = mix(hot,FX_WHITE,smoothstep(0.42,0.46,heat));
  col = mix(FX_INK,hot,smoothstep(w*0.7,w*2.4,edge));
  float hole = smoothstep(0.35,1.0,age)*1.7;
  alpha *= smoothstep(-w,w,edge)*smoothstep(hole-w,hole+w,r+0.001);
}

// A dart with a painted band, pushed along by a white-hot flame.
void shadeRocket(vec2 uv, inout vec3 col, inout float alpha) {
  float x = abs(uv.x*2.0-1.0);
  float y = uv.y;
  float px = gPx.x;
  float fins = 1.0-smoothstep(0.42,0.62,y);
  float body = (0.44+0.46*fins)*smoothstep(1.0,0.76,y)*step(0.4,y);
  float hull = body-x;
  float burn = 0.62*smoothstep(0.0,0.36,y)*(1.0-smoothstep(0.42,0.5,y))-x;
  vec3 metal = mix(vec3(0.86,0.87,0.9),vec3(0.47,0.48,0.56),step(0.0,uv.x-0.56));
  metal = mix(metal,col,step(0.64,y)*step(y,0.78));
  vec3 fire = mix(col,FX_WHITE,smoothstep(0.12,0.2,burn));
  vec3 dart = mix(FX_INK,metal,smoothstep(0.08,0.12+px,hull));
  float solid = smoothstep(-px,px*0.5,hull);
  col = mix(mix(FX_INK,fire,smoothstep(0.0,0.08+px,burn)),dart,solid);
  alpha *= max(solid,smoothstep(-px,px*0.5,burn));
}

// Head of a shot: a hard bead with a white heart, cut to the shape of its faction.
void shadeBead(vec2 p, float phase, float style, inout vec3 col, inout float alpha) {
  float px = 0.5*(gPx.x+gPx.y);
  vec2 q = abs(p);
  float d = length(p);
  if (style > 0.5 && style < 1.5) d = max(q.x+q.y*0.62,q.y);
  else if (style > 1.5 && style < 2.5) d *= 1.0+0.07*sin(atan(p.y,p.x+0.0001)*3.0+phase*9.0);
  else if (style > 2.5 && style < 3.5) d = min(d*1.75,(q.x+q.y)+3.4*min(q.x,q.y));
  else if (style > 3.5) d *= 1.0+0.16*sin(atan(p.y,p.x+0.0001)*5.0+phase*14.0);
  float w = px+0.02;
  vec3 hot = mix(col,FX_WHITE,1.0-smoothstep(0.54-w,0.54+w,d));
  col = mix(hot,FX_INK,smoothstep(0.8-w,0.8+w,d));
  alpha *= 1.0-smoothstep(0.96-w,0.96+w,d);
}

// Acid bursts into a crown. Fat drops tear loose on thinning necks and shrink as they fly.
void shadeSplat(vec2 p, float age, float seed, inout vec3 col, inout float alpha) {
  float px = 0.5*(gPx.x+gPx.y);
  float r = length(p);
  float a = atan(p.y,p.x+0.0001)*0.15915494;
  float cells = 9.0;
  float turn = a*cells+seed;
  float cell = mod(floor(turn),cells);
  float u = fract(cell*0.618034+seed*0.37);
  float side = abs(fract(turn)-0.5)*6.2831853*r/cells;
  float out_ = mix(0.3,0.62+0.3*u,1.0-pow(1.0-age,2.4));
  float drop = (0.1+0.09*u)*(1.0-0.75*age);
  float edge = drop-length(vec2(side,r-out_));
  float neck = min(drop*0.55*(1.0-age*2.4)*smoothstep(0.0,out_,r)-side,out_-r);
  float body = 0.4*(1.0-age*0.85)+0.07*sin(a*37.7+seed)-r;
  edge = max(max(edge,neck),body);
  float w = px+0.008;
  vec3 lit = mix(col*0.55,col,smoothstep(0.03,0.05,edge+p.y*0.05));
  lit = mix(lit,vec3(0.93,1.05,0.55),smoothstep(0.12,0.14,edge+p.y*0.1-p.x*0.06));
  col = mix(FX_INK,lit,smoothstep(w*0.6,w*2.4,edge));
  alpha *= smoothstep(-w,w,edge);
}

void shadeCombat(float mode, vec2 uv, vec2 data, float shape, inout vec3 col, inout float alpha) {
  vec2 p = uv*2.0-1.0;
  float x = abs(p.x);
  float y = uv.y;
  float t = data.x;
  float detail = data.y;
  float px = gPx.x;
  float fringe = 1.0-smoothstep(0.78,1.0,x);
  if (mode < 60.5) {
    // A bolt: blunt white head, coloured band, long tapered tail.
    float cap = clamp((y-0.86)/0.14,0.0,1.0);
    float h = max(0.04,(0.12+0.84*smoothstep(0.0,0.86,y))*sqrt(1.0-cap*cap));
    celStroke(x/h,px/h,FX_WHITE,col,alpha);
    alpha *= smoothstep(0.0,0.3,y);
  } else if (mode < 61.5) {
    // Rocket smoke: a rope of inked puffs that swell, part and pinch shut toward the tail.
    float run = y*7.0+t*9.0;
    float edge = -1.0;
    float light = 0.0;
    float near = 0.0;
    for (float i=0.0; i<2.0; i++) {
      float lane = floor(run-0.5)+i;
      float u = fract(lane*0.618034);
      float cy = (lane+0.5-t*9.0)/7.0;
      float size = (0.66+0.34*u)*smoothstep(-0.12,0.42,cy)*(1.0-0.3*smoothstep(0.7,1.0,cy));
      vec2 d = vec2(p.x+(u-0.5)*0.55*(1.0-cy),(run-lane-0.5)*1.15);
      float e = size-length(d);
      if (e>edge) {
        edge = e;
        light = 0.46+0.34*d.y-0.34*d.x+0.2*(u-0.5);
        near = length(d);
      }
    }
    float heat = 2.3*y-1.42-0.5*near;
    vec3 puff = celFlame(col,heat,0.05,celSmoke(vec3(0.33,0.33,0.4),light,0.05));
    float w = clamp(px,0.02,0.4);
    col = mix(FX_INK,puff,smoothstep(w*0.5,w*1.6+0.09,edge));
    alpha *= smoothstep(-w,w,edge);
  } else if (mode < 62.5) {
    // A small hand-inked star with long cardinal rays.
    vec2 q = abs(p);
    float d = max(q.x,q.y)+min(q.x,q.y)*4.0;
    float facets = abs(q.x-q.y)*2.9 + (q.x+q.y)*0.65;
    celStroke(min(d,facets*1.52)*1.25,0.5*(gPx.x+gPx.y)*3.6,FX_WHITE,col,alpha);
    alpha *= 1.0-smoothstep(0.79,1.0,length(p));
  } else if (mode < 63.5) {
    // Use the same fire palette and line weight as the rolling blast.
    vec2 q = vec2(p.x*0.29,y*0.83-t*0.99);
    vec4 n = fxNoise(q,0.42);
    vec4 roll = fxNoise(q.yx*1.67+n.r*0.26,0.7);
    float d = abs(p.x+0.34*(n.r-0.5)+0.12*sin(8.0*y-t*4.0));
    float cloud = (roll.r-0.5)*0.91+(n.r-0.5)*0.63-0.14*n.g;
    float edge = min(0.78-d+cloud,(1.0-y)*3.5-0.31*d+cloud*0.37);
    float heat = 0.98-d*1.15+cloud-0.38*y;
    float w = clamp(px*1.6,0.012,0.09);
    col = celFlame(col,heat,clamp(px*1.6,0.016,0.07),FX_INK);
    col = mix(FX_INK,col,smoothstep(w*0.35,2.6*w,edge));
    alpha *= fringe*smoothstep(-w,w,edge)*smoothstep(0.0,0.12,y);
  } else if (mode < 64.5) {
    // Suspended beads, with a pale highlight along the illuminated side.
    float u = y*5.0+t*1.63;
    float dx = p.x+(1.0-y)*0.41*sin(u*2.3);
    float bead = length(vec2(dx*0.77,fract(u)-0.5));
    float h = 0.08+0.29*y;
    float d = min(bead*3.1,abs(dx)/h);
    celStroke(d,px/max(h,0.3),vec3(0.88,1.0,0.47),col,alpha);
    alpha *= fringe*smoothstep(0.0,0.37,y);
  } else if (mode < 65.5) {
    // Electric filaments split and meet at the tip.
    vec4 n = fxNoise(vec2(y*0.85,t*0.31),0.45);
    float branch = ((n.r-0.5)*2.5+(n.a-0.5)*0.18)*sin(y*3.141593);
    float d = min(abs(p.x-branch),1.6*abs(p.x+branch*0.72));
    celStroke(d*4.7,px*5.2,vec3(0.74,1.0,1.21),col,alpha);
    alpha *= fringe*smoothstep(0.0,0.47,y);
  } else if (mode < 67.5) {
    // `shape` is the age of the beam. A solid lance first, then only the coil around it remains.
    bool rail = mode>66.5;
    float age = clamp(shape,0.0,1.0);
    col = vColor;
    float run = y*detail;
    float cycle = run*(rail?3.1:1.5)-t*7.0;
    float ends = smoothstep(0.0,0.06,y)*(1.0-smoothstep(0.94,1.0,y));
    float swing = (rail?0.62:0.4)*(0.45+0.55*sqrt(age))*ends;
    float width = max(0.0,(rail?0.36:0.33)*(1.0-age*1.35)*(0.55+0.45*smoothstep(0.0,0.16,y)));
    vec3 pale = vec3(0.78,1.02,1.1);
    vec3 left = rail ? col : vec3(0.05,0.82,1.0);
    vec3 right = rail ? col : vec3(1.0,0.2,0.76);
    vec3 band = mix(left,right,smoothstep(-0.05-px,0.05+px,p.x));
    float s = sin(cycle);
    float strandWide = (rail?0.11:0.09)*(1.0-age*0.7);
    float gone = smoothstep(0.0,0.1,fract(run*0.41+0.3*s)-age*1.2+0.62);
    float a1 = abs(p.x-swing*s), a2 = abs(p.x+swing*s);
    float strand = min(a1,a2);
    float w = px*0.75+0.015;
    float strandInk = (1.0-smoothstep(strandWide+0.05,strandWide+0.05+w*2.0,strand))*gone;
    float strandFill = (1.0-smoothstep(strandWide-w,strandWide+w,strand))*gone;
    vec3 strandCol = rail ? mix(col,pale,0.35) : (a1<a2?right:left);
    vec3 paint = mix(FX_INK,strandCol,strandFill);
    float rim = 0.07*smoothstep(0.02,0.12,width);
    float beamInk = 1.0-smoothstep(width+rim,width+rim+w*2.0,x);
    float beamFill = (1.0-smoothstep(width-w,width+w,x))*step(0.02,width);
    float beamCore = (1.0-smoothstep(width*0.55-w,width*0.55+w,x))*step(0.03,width);
    vec3 lance = mix(mix(FX_INK,band,beamFill),vec3(1.12,1.12,1.02),beamCore);
    beamInk *= smoothstep(0.02,0.08,width);
    col = mix(paint,lance,beamInk);
    alpha *= max(strandInk,beamInk)*fringe;
  } else if (mode < 68.5) {
    // One stroke across the joined sections of an arc. The tail tears into dashes.
    float u = mix(data.x,data.y,y);
    float h = 0.16+0.84*smoothstep(0.0,1.0,u);
    float torn = smoothstep(0.0,0.1,u*1.7+0.34-fract(u*7.0));
    vec3 heart = mix(col,FX_WHITE,smoothstep(0.35,0.6,u));
    celStroke(x/h,px/h,heart,col,alpha);
    // The contour opens at the head, where the stroke runs into the bead.
    alpha *= torn*smoothstep(0.0,0.12,u)*(1.0-smoothstep(0.93,0.97,u)*smoothstep(0.7,0.8,x/h));
  } else if (mode < 69.5) {
    float r = length(p);
    if (r>1.0) discard;
    vec4 n = fxNoise(p*0.54+vec2(t*0.12,-t*0.26),0.54);
    float d = r-detail + (n.r-0.5)*0.108;
    float fork = min(abs(d),abs(d+0.076*n.g)*1.66);
    celStroke(fork*20.0,0.5*(gPx.x+gPx.y)*22.0,vec3(0.65,0.99,1.12),col,alpha);
  } else if (mode < 70.5) {
    // Tapered, unequally spaced splinters around a flash.
    float r = length(p);
    float a = atan(p.y,p.x+0.00001);
    float rays = pow(0.5+0.5*cos(7.0*a+1.82*sin(a*4.0)+detail),6.0);
    float edge = 0.22+0.64*rays-r;
    float w = clamp(0.5*(gPx.x+gPx.y)*2.0,0.014,0.094);
    col = mix(col,FX_WHITE,1.0-smoothstep(0.31-w,0.31+w,r));
    col = mix(FX_INK,col,smoothstep(-w,1.24*w,edge));
    alpha *= smoothstep(-w,w,edge)*smoothstep(t*0.43,t*0.43+0.08,r);
  } else if (mode < 71.5) {
    float wing = 1.0-smoothstep(0.07,0.21,abs(p.y-0.32+0.68*x));
    float eye = glowLine(length(p),0.24);
    col = mix(FX_INK,col,min(1.0,eye*2.3));
    alpha *= fringe*(wing+eye*1.6)*(1.0-smoothstep(0.71,0.95,abs(p.y)));
  } else if (mode < 72.5) {
    float r = length(p);
    float a = atan(p.y,p.x+0.00001);
    float pixel = max(0.007,0.5*(gPx.x+gPx.y));
    float ticks = smoothstep(0.28,0.78,cos(a*4.0));
    float d = r-0.94 + (detail>0.5 ? abs(sin(2.0*a))*0.36 : 0.0);
    float mask = detail>0.5 ? ticks : smoothstep(0.02,0.84,cos(a*12.0));
    alpha *= (glowLine(d,pixel*1.45)+0.23*glowLine(d,0.088))*mask*(1.0-smoothstep(0.965,1.0,r));
    col += vec3(0.34)*ticks*t;
  } else if (mode < 90.5) {
    shadeMuzzle(uv,t,detail,col,alpha);
  } else if (mode < 91.5) {
    shadeRocket(uv,col,alpha);
  } else if (mode < 92.5) {
    shadeBead(p,t,detail,col,alpha);
  } else {
    shadeSplat(p,t,detail,col,alpha);
  }
}

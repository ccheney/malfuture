// Local clocks and a stable seed keep the masks attached to their world-space sources.
void cataclysm(float kind,vec2 p,vec2 data,inout vec3 rgb,inout float alpha){
  float age=data.x, seed=data.y;
  float r=length(p);
  vec2 uv=p*.39+vec2(seed,-age*.47+seed*1.61);
  vec3 n=fxNoise(uv,.39).rgb;
  vec3 curl=fxNoise(uv.yx*1.73+n.rg*.19+vec2(age*.17,.0),.68).rgb;
  float cells=(n.r-.5)*.47+(curl.r-.5)*.36+(n.g-.5)*.12;
  if(kind<80.5){
    // A rolling boil with a torn soot cap, a copper edge and hot pockets below.
    // A fading cloud loses its lobes from the rim inward. It never turns to glass.
    float edge=.721-r+cells-(1.-alpha)*.62;
    float w=clamp(gPx.x+gPx.y,.009,.052);
    float heat=.86-r*.78+cells*1.36+.18*curl.g-p.y*.29-age*1.03;
    vec3 soot=celSoot(.46+cells*1.64+p.y*.32-p.x*.24,w);
    rgb=celFlame(rgb,heat,w,soot);
    rgb=mix(FX_INK,rgb,smoothstep(-w,w*2.7,edge));
    alpha=smoothstep(-w,w,edge)*(1.-smoothstep(.91,1.,r));
  }else if(kind<81.5){
    // Pressurised acid. A narrowing stem branches into a lobed crown.
    float y=p.y*.5+.5;
    float jet=abs(p.x+sin(y*7.+seed+age*3.)*.124+cells*.48);
    float edge=.11+.42*pow(y,4.)+.24*(1.-smoothstep(.0,.13,y))-jet;
    edge=max(edge,.43-length(vec2(p.x,(p.y-.47)*.88))+cells*.8);
    edge=min(edge,.81+cells-p.y);
    float light=.37+edge+.36*curl.g+cells*1.7;
    vec3 body=mix(rgb*.32,rgb,smoothstep(.41,.46,light));
    body=mix(body,vec3(1.07,1.11,.66),smoothstep(.69,.74,light));
    rgb=mix(vec3(.035,.15,.16),body,smoothstep(.0,.064,edge));
    alpha*=smoothstep(-.02,.015,edge)*smoothstep(.0,.08,y)*(1.-smoothstep(.86,1.,y));
  }else if(kind<82.5){
    // Lensed accretion disk bent up behind the occluding dark horizon.
    vec2 q=mat2(.96,.28,-.28,.96)*p;
    float lens=.38*exp(-abs(q.x)*4.3);
    float horizon=length(q*vec2(1.,1.07))-.31;
    float top=q.y-lens-.025;
    float lane=min(abs(q.y+.06+lens*.38),abs(top));
    float swirl=sin(lane*86.+q.x*13.-age*9.+cells*5.);
    float disk=(1.-smoothstep(.018,.147,lane))*(1.-smoothstep(.61,1.,r));
    float rim=1.-smoothstep(.0,.056,abs(horizon));
    float band=step(.08,swirl)*disk;
    vec3 cloud=mix(vec3(.055,.023,.12),vec3(.33,.127,.67),clamp(1.-r+cells*2.,.0,1.));
    rgb=mix(cloud,vec3(.25,.8,1.18),disk*.77+band*.2);
    rgb+=vec3(.67,.36,.77)*(band+rim);
    rgb=mix(vec3(.01,.003,.034),rgb,smoothstep(-.05,.003,horizon));
    rgb+=vec3(.99,.87,1.)*max(rim*.8,1.-smoothstep(.003,.018,lane))*(1.-smoothstep(.67,1.,r));
    alpha*=max(disk,max(1.-smoothstep(.34,.405,r),(.45+.4*cells)*(1.-smoothstep(.33,.98,r))));
  }else if(kind<83.5){
    // Vapor lit from below. The lower boundary splits into long auroral curtains.
    float edge=.7-r+cells;
    float lip=abs(edge-.086);
    float curtain=.5+.5*sin(p.x*36.+p.y*4.+cells*7.+seed);
    rgb=mix(rgb*.23,rgb,smoothstep(.28,.34,.39+cells*1.71-p.y*.25));
    rgb+=vec3(.26,.45,.58)*(1.-smoothstep(.0,.066,lip))*(.23+.77*curtain);
    alpha*=smoothstep(.0,.11,edge)*(1.-smoothstep(.76,1.,r));
  }else if(kind<84.5){
    // Incandescent ribbon. Narrow at the tail, bright at the source.
    float a=.5+.5*p.y;
    float side=abs(p.x+cells*.52*(1.-a))/(.26+.69*a);
    float heat=.82-side+cells*.79-.28*(1.-a);
    rgb=celFlame(rgb,heat,.05,FX_INK);
    alpha*=smoothstep(.0,.39,a)*(1.-smoothstep(.7,1.,side));
  }else{
    // Impact footprint in fractured, tapered veins. No hard circular border.
    float d=length(p*vec2(.94,1.07))+cells*.52;
    float vein=1.-smoothstep(.0,.048,abs(curl.r+n.r*.5-.731));
    rgb=mix(rgb*.24,rgb,.45+vein*.55);
    alpha*=clamp(.32+vein*.88,.0,1.)*(1.-smoothstep(.41,.98,d));
  }
}

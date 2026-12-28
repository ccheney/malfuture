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

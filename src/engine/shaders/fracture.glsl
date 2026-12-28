// Keep discoloration in mesh space so it follows each plate as it spins.
// IDs are the FINISH values from game/destructionStyle.ts.
void shadeFracture(vec2 state, vec3 p, inout vec3 color, inout vec3 emission) {
  float age = state.y;
  int kind = int(state.x+0.5);
  vec2 uv = vec2(p.x+0.39*p.y,p.z-0.73*p.y);
  float broad = texture(uPanelInkTex,uv*0.16+vec2(0.21,0.37)).b;
  float fine = texture(uPanelInkTex,uv*0.57+vec2(broad*0.21,age*0.061)).b;
  float vein = (broad-0.5)*1.8+(fine-0.5)*0.92;
  float energy = smoothstep(0.0,0.15,age)*(1.0-smoothstep(0.56,0.98,age));
  float mask = 0.0;
  vec3 tint = vec3(1.0,0.27,0.05);
  if (kind==1 || kind==3) {
    // A spectral rim races downwards ahead of the incandescent melt.
    float flow = 0.42+0.56*vein+0.07*min(p.y,3.0)+age*0.69;
    float front = flow + 0.66*age - 0.68;
    mask = smoothstep(-0.07,0.1,front);
    tint = mix(vec3(0.64,0.065,0.013),vec3(1.0,0.29,0.018),smoothstep(0.38,0.44,front));
    tint = mix(tint,vec3(1.04,0.82,0.18),smoothstep(0.66,0.73,front));
    if(kind==1){
      vec3 edge=mix(vec3(0.09,0.87,1.0),vec3(0.96,0.16,0.63),smoothstep(0.02,0.09,front));
      tint=mix(edge,tint,smoothstep(0.1,0.19,front+age*0.14));
    }
    tint=mix(tint,vec3(1.13,1.04,0.73),1.0-smoothstep(0.0,0.052,abs(front-0.23)));
  } else if(kind==2){
    float cut = abs(fract(dot(p,vec3(0.22,0.64,-0.37))+0.023*vein)-0.5);
    mask=1.0-smoothstep(0.012,0.046,cut);
    tint=vec3(0.28,0.86,1.0);
  } else if(kind==4 || kind==8){
    float cracks=abs(vein+0.06*sin(19.0*age));
    mask=1.0-smoothstep(0.01,0.078,cracks);
    tint=kind==4?vec3(0.21,0.54,1.0):vec3(0.19,1.0,0.59);
  } else if(kind==5){
    float edge=vein+0.79-age*1.48;
    if(edge<0.0&&age>0.14) discard;
    mask=1.0-smoothstep(0.06,0.21,edge);
    tint=vec3(0.67,1.0,0.08);
  } else if(kind==10){
    // Tides tear it open along its panels. The plates darken against the light behind them, their seams glow
    // violet, then gold, and only the last stretch burns white all over.
    float crack=abs(vein+0.05*sin(7.0*age+p.y));
    float reach=mix(0.03,0.30,smoothstep(0.16,0.86,age));
    float white=smoothstep(0.80,0.98,age);
    mask=max(1.0-smoothstep(reach*0.35,reach,crack),white*0.85);
    energy=smoothstep(0.08,0.26,age);
    tint=mix(vec3(0.52,0.17,1.02),vec3(1.0,0.36,0.24),smoothstep(0.42,0.66,age-crack*0.6));
    tint=mix(tint,vec3(1.12,0.86,0.50),max(white,smoothstep(0.72,0.90,age-crack*0.9)));
    color*=mix(vec3(1.0),vec3(0.80,0.66,1.12),smoothstep(0.05,0.5,age));
  } else if(kind==6){
    mask=smoothstep(0.70,0.82,fine);
    tint=vec3(1.0,0.62,0.16);
  } else {
    mask=smoothstep(0.39,0.61,vein)*(kind==7?0.83:0.43);
  }
  float heat=energy*mask;
  color=mix(color,color*vec3(0.27,0.19,0.24),smoothstep(0.12,0.95,age));
  color=mix(color,tint,heat*0.88);
  emission=emission*(1.0-age)+tint*(heat*0.33);
}

// The cut face takes only sky light. Neither the player light list nor
// exploration-dependent terrain decals project below the playable surface.
void shadeWorldRim(vec3 viewN, float depth, vec3 dx, vec3 dy, float px) {
  vec3 n = safeNormalize(vWorldNormal);
  float buried = smoothstep(0.65, 10.0, -vWorldPos.y);
  vec2 fog = sampleFogMasks(vec3(vWorldPos.x, max(0.0, vWorldPos.y), vWorldPos.z));
  vec2 plane = vec2(vWorldPos.x + vWorldPos.z, vWorldPos.y);
  // Broad slopes are mapped from above, since the side view would smear along them.
  bool slope = n.y > 0.45;
  vec4 grit = textureGrad(uTerrainDetail,
    vec3(slope ? vWorldPos.xz * 0.052 : plane * vec2(0.031, 0.064), INK_GRAIN),
    slope ? dx.xz * 0.052 : vec2(dx.x + dx.z, dx.y) * vec2(0.031, 0.064),
    slope ? dy.xz * 0.052 : vec2(dy.x + dy.z, dy.y) * vec2(0.031, 0.064));
  float grain = texture(uPanelInkTex, plane * vec2(0.017, 0.039)).b;
  float layer = plane.y * 0.69 + 0.08 * plane.x + 0.47 * grit.r + 0.35 * grain;
  // One hard vein of ore, broken wherever the rock around it holds none.
  float quartz = 1.0 - smoothstep(0.014, 0.018 + px * 0.05, abs(fract(layer * 0.22) - 0.5));
  float deposit = smoothstep(0.56, 0.62, grain + (grit.r - 0.5) * 0.51);
  float key = dot(n, uSunDir) * 0.53 + n.y * 0.47;
  float face = 0.57 + 0.22 * smoothstep(-0.19, -0.11, key) + 0.29 * smoothstep(0.25, 0.32, key);
  vec3 glow = vec3(0.0);
  vec3 color = vColor;
  if (vFlags.x == -2.0) {
    float pulse = buried * smoothstep(0.81, 0.99, sin(uTime * 2.23 + plane.x * 0.32));
    if (uSolarpunkMode > .5) color = vFlags.y > .5 ? vec3(1.,.78,.34) : vec3(.49,.55,.41);
    glow = color * vFlags.y * (1.04 + 0.64 * pulse);
  } else if (vFlags.x == -4.0) {
    color += vec3(0.49, 0.73, 0.72) * smoothstep(0.31, 0.88, grain);
  } else {
    color = rockSurface(vWorldPos, n, vColor, -1.0, dx, dy, px);
    vec3 vein = mix(vec3(0.54, 0.34, 0.23), vec3(0.10, 0.65, 0.74), buried);
    color = mix(color, vein, quartz * deposit * 0.85);
    glow = vein * (0.54 * quartz * deposit * buried);
    // Heat seeps through broken strata in pockets below the cooler crust.
    float fault = abs(fract(layer * 0.18 + 0.25 * grit.r + 0.22 * grain) - 0.5);
    float heat = smoothstep(0.43, 0.69, grit.r + 0.23 * (grain - 0.5)) * buried;
    float core = 1.0 - smoothstep(0.004, 0.029, fault);
    float halo = 1.0 - smoothstep(0.012, 0.093, fault);
    if(uSolarpunkMode > .5) {
      vec3 chalk = mix(vec3(.83,.745,.532),vec3(.18,.327,.314),buried);
      color = mix(color,chalk*(.55+1.1*dot(color,vec3(.333))),.46);
      float vine = (1.-smoothstep(1.4,5.3,-plane.y))*smoothstep(.615,.63,grit.r+.06*grain);
      color = mix(color,mix(vec3(.13,.29,.18),vec3(.30,.44,.22),step(.645,grit.r)),vine*.8);
      glow += vec3(.12,.63,.52)*core*heat;
    }else glow += heat * (core * vec3(1.06, 0.35, 0.035) + halo * vec3(0.31, 0.043, 0.014));
  }
  float rim = 1.0 - abs(dot(n, safeNormalize(uCameraPos - vWorldPos)));
  color *= face * (1.0 - uWeatherNight * 0.36) * (1.0 - buried * 0.16);
  color += vec3(0.058, 0.129, 0.225) * (0.27 + 0.74 * buried) * (0.4 + 0.76 * rim - 0.26 * n.y);
  color += glow;
  glow *= fog.x * mix(0.45, 1.0, fog.y);
  color = applyExploredTwilight(color, fog.y);
  if (fog.x < 0.999) {
    vec3 cloud = vec3(0.0);
    vec3 veil = sampleFogCloud(vWorldPos, cloud);
    vec3 obscure = mix(veil, vec3(0.086, 0.123, 0.204) * (0.42 + 0.73 * face), buried);
    color = mix(obscure, color, fog.x);
    glow += cloud * ((1.0 - fog.x) * (1.0 - buried));
  }
  // The newly torn rock is backlit by the break below it. This is confined
  // to the cut face below the board and independent of the surface fog.
  if (uPentadLift.y > 0.) {
    float lift = uPentadLift.x;
    float flare = smoothstep(0., .11, lift) * (1. - smoothstep(.22, .95, lift));
    float edge = smoothstep(2.5, 13., -plane.y + 3. * grit.r);
    vec3 light = vec3(1., .35, .07) * flare * edge * (.23 + grit.r * .74);
    color += light;
    glow += light;
  }
  outColor = vec4(clamp(color, 0.0, 1.0), 1.0);
  outNormalDepthId = fogMaskedNormalDepth(viewN, depth, vWorldPos, 0.0, max(fog.x, buried));
  outEmissive = vec4(glow, 0.0);
}

// The parent world and all of its broken interior are a separate mesh.
// Their lighting is fixed in space, independent of the playable area's sun.
void shadeHomeworld(vec3 viewN, vec3 worldPosDx, vec3 worldPosDy){
  vec3 n=normalize(vWorldNormal);
  bool garden=uSolarpunkMode>.5;
  vec3 sun=normalize(garden?vec3(-.56,.78,-.33):vec3(-.58,.34,-.64));
  float light=dot(n,sun);
  vec3 p=vWorldPos;
  vec2 loc=vec2(p.x+.373*p.z, p.z-.373*p.x)+vec2(.63,.97)*p.y;
  vec4 strata=grainMask(loc*.00051);
  vec4 chips=grainMask(loc*.00192);
  vec4 grains=grainMask(loc*.00616);
  float mineral=.57*strata.r+.27*chips.r+.16*grains.r;
  float mist=smoothstep(.52,.69,mineral);
  float opening=uPentadLift.y*smoothstep(0.,.12,uPentadLift.x);
  vec3 color=vec3(0.),glow=vec3(0.);
  if(vFlags.x == -7.0){
    float ground=length(p);
    float horizon=1.-max(0.,dot(normalize(-vViewPos),viewN));
    vec3 rel=normalize(p);
    vec3 N=normalize(rel+vec3(chips.b-.5,(ground-833.)*.027,grains.r-.5)*.52);
    float angle=dot(N,sun);
    float daylight=.57*smoothstep(-.036,.69,angle)+.27*smoothstep(.05,.13,angle)+.16*smoothstep(.43,.49,angle);
    float rock=smoothstep(.31,.51,mineral);
    vec3 continent=mix(vec3(.021,.081,.105),vec3(.248,.224,.211),rock);
    continent=mix(continent,vec3(.158,.194,.208),smoothstep(.46,.59,strata.r)*.47);
    continent=mix(continent,vec3(.608,.561,.496),smoothstep(.548,.688,mineral));
    float rugged=.72+.41*chips.r+.41*(grains.g-.5)+.429*(grains.b-.5);
    continent=mix(continent,uHomeworldStone*(.29+.48*rock),.42);
    color=mix(vec3(.018,.023,.039),continent*rugged,daylight);
    // Warm pinpoints in inhabited valleys. Branching fracture masks bring
    // electricity to a handful of cold white urban cores between dark tracts.
    float zone=grainMask(loc*.000817+strata.rg*.042).r;
    float district=grainMask(loc*.000963+vec2(.419,.078)).r;
    float avenue=exp2(-136.*abs(.54-zone));
    float artery=exp2(-163.*abs(.464-district));
    float power=smoothstep(.25,.52,district*.62+chips.r*.38)*(1.-smoothstep(.71,.88,zone));
    float windows2=grainMask(loc*.00394+vec2(.79,.102)).b;
    float road=1.-smoothstep(.029,.071,abs((chips.r*.66+zone*.34)-.481));

    float glare=grainMask(loc*.0019+vec2(.17,.72)).r;
    float windows=clamp((grains.b-.505)*11.,0.,1.);
    float veins=power*(avenue*.71+artery*.65+road*.16);
    float wards=power*(.037+windows*1.54*glare+max(windows2-.5,0.)*1.14)+veins;
    // A second, much finer scale of activity follows the arterial fringe.
    float fringe=smoothstep(.52,.62,grains.a)*(.12+veins)*1.21;
    wards+=fringe;
    color*=1.0-.48*power;
    vec3 city=mix(vec3(1.,.512,.226),vec3(.6,.91,1.),smoothstep(.45,.75,strata.r));
    float warmth=smoothstep(-.05,.15,uHomeworldStone.r-uHomeworldStone.b);
    city=mix(city,mix(vec3(.48,.808,.99),vec3(1.,.59,.254),warmth),.22);
    glow=city*wards*(1.24-daylight*.48);
    if(garden){
      // Helios grows out from turquoise canals. Pale stone quays interrupt
      // the green canopy and a second network carries the warm tram lights.
      float channel=abs(district*.84+chips.g*.16-.48);
      float canal=1.-smoothstep(.009,.021,channel);
      float bank=1.-smoothstep(.019,.034,channel);
      float forest=smoothstep(.418,.545,zone+grains.r*.068);
      vec3 meadow=mix(vec3(.218,.423,.242),vec3(.79,.834,.383),smoothstep(.38,.58,mineral));
      vec3 grove=mix(vec3(.047,.226,.139),vec3(.259,.561,.181),smoothstep(.464,.55,grains.g));
      color=mix(meadow,grove,forest)*(.48+.58*chips.b);
      color=mix(color,vec3(.898,.823,.631),max(bank*.81,road*.38));
      color=mix(color,mix(vec3(.05,.395,.5),vec3(.129,.782,.784),grains.r),canal);
      color*=.22+.59*daylight;
      glow=vec3(1.,.812,.472)*(.61*avenue+.83*windows*glare+.19*fringe)*(1.-canal);
    }
    color+=glow;
    color+=vec3(.087,.075,.041)*smoothstep(.69,.92,mineral)*daylight;
    float clouds=grainMask(loc*vec2(.000423,.000747)+vec2(uTime*.00035,0.)).r;
    float vapor=smoothstep(.524,.757,clouds*.79+chips.r*.21);
    color=mix(color,vec3(.457,.491,.535)*(.16+daylight*.84),vapor*.68);
    color=mix(color,vec3(.247,.235,.221),horizon*horizon*(.04+.63*daylight));
    if(opening>0.){
      // The very first latitude is the actual jagged three-way lip. Light
      // it even where a near wall hides the lower strata from this angle.
      float lip=exp2(-vUv.x*134.);
      vec3 heat=vec3(1.,.38,.08)*lip*opening*(.49+.82*chips.r);
      vec3 air=vec3(.17,.53,.86)*horizon*horizon*horizon*opening;
      color+=heat+air;
      glow+=heat+air*.43;
    }
  }else if(vFlags.x == -11.0){
    // Tangential tower neighborhoods stand clear of the excavated pole.
    vec3 face = safeNormalize(cross(worldPosDx, worldPosDy));
    float top = smoothstep(.73,.94,dot(face,n));
    float room = vUv.x/vUv.y;
    float side = dot(face,sun);
    float seam = smoothstep(.16,.25,room)*(1.-smoothstep(.31,.42,room));
    float crown = smoothstep(.69,.72,room)*(1.-smoothstep(.78,.83,room));
    float strip = .15+smoothstep(.579,.683,grains.b);
    float alive = vFlags.y;
    color = mix(vec3(.092,.096,.126),vec3(.239,.222,.178),vFlags.z);
    color *= .42+.69*max(0.,side)+.26*top;
    glow = vColor * alive * ((1.-top)*(seam*.41+crown*.89+.33*strip)
                     +top*(.046+step(.875,vFlags.z)*.48));
    if(garden){
      vec3 porcelain=mix(vec3(.679,.676,.581),vec3(.985,.931,.749),vFlags.z);
      float terrace=max(seam,top)*step(.16,vFlags.z);
      vec3 leaves=mix(vec3(.063,.275,.152),vec3(.497,.671,.259),vFlags.z);
      if(vFlags.z>.9)leaves=vec3(.943,.5,.565);
      float sunlight=.36+.35*step(.18,side)+.15*top;
      color=mix(porcelain,leaves,terrace)*sunlight*(.48+.52*smoothstep(-.22,.34,dot(sun,n)));
      color=mix(color,vec3(.062,.351,.346),crown*(1.-top));
      glow=vec3(1.,.802,.387)*(.55+.58*alive)*(crown*.93+.14*strip)*(1.-top);
    }else{
      color+=uHomeworldStone*(.021+.146*top);
      color*=.86+.165*step(.12,side);
    }
    color += glow*1.13 + vec3(.018,.024,.047);
  }else if(vFlags.x == -8.0){
    float depth=clamp((833.-length(p))/236.,0.,1.);
    float stratum=fract(p.y*.078+chips.r*.95+.24*grains.r);
    float occ=.22+.78*(1.-depth);
    vec3 bedrock=mix(vColor,uHomeworldStone*(vColor.g*2.35),.57);
    color=bedrock*(.66+.12*step(.12,light)+.44*light+.66*chips.r)*(.6+.51*stratum)*occ;
    color*= .75+.23*step(.19,stratum)+.19*step(.72,stratum);
    color+=vec3(.29,.209,.138)*exp2(-abs(stratum-.62)*38.)*occ*mineral;
    color+=vec3(.044,.059,.088)*(.42+mist*.86);
    float seam=exp2(-abs(stratum-.46)*23.)*smoothstep(.616,.82,chips.r);
    glow=(vFlags.y*vColor+vec3(.947,.296,.077)*seam*.76)*(.53+grains.r*.62);
    if(garden){
      // Hedges spill over limestone shelves. The deep aquifer reflects
      // shafts of sunlight passing through the break.
      float vines=smoothstep(.45,.59,grains.r+.06*chips.r+stratum*.063-depth*.195);
      vec3 chalk=mix(vec3(.332,.346,.294),vec3(.917,.836,.654),stratum*.64+.34*chips.g);
      vec3 leaves=mix(vec3(.058,.264,.15),vec3(.423,.69,.223),stratum);
      color=mix(chalk,leaves,vines)*(.73+.38*light)*occ;
      float river=smoothstep(.44,.81,depth);
      color=mix(color,vec3(.027,.174,.216)*(.46+chips.r*.74),river);
      float fall=1.-smoothstep(.011,.043,abs(chips.g*.73+strata.r*.27-.443));
      float flow=fall*(.47+.53*sin(p.y*.18+uTime*2.4))*(1.-river);
      glow=vec3(.159,.737,.736)*(.327*flow+.72*vFlags.y+.39*seam);
    }else if(depth>.7){
      float ember=pow(max(0.0,(chips.r-.35)*1.45),2.)*smoothstep(.71,.95,depth);
      float deepHeat=smoothstep(.70,.92,depth)*smoothstep(.437,.672,mineral);
      glow+=vec3(.49,.141,.049)*ember;
      color+=vec3(.095,.029,.026)*deepHeat;
      glow+=vec3(1.,.405,.12)*deepHeat*(1.-smoothstep(.012,.063,abs(chips.g-.21)));
    }
    if(opening>0.){
      // Light comes through the lower ledges and falls off up the walls.
      // Retain individual bands of dark stone against the molten shelf.
      float firing=1.-smoothstep(.18,.78,uPentadLift.x);
      float hot=smoothstep(.05,.87,depth)*(.53+.41*chips.r+.28*stratum);
      float ledge=exp2(-abs(depth-.19)*21.);
      vec3 lava=mix(vec3(1.,.16,.035),vec3(1.,.74,.29),hot*hot);
      glow+=opening*lava*(hot+.37*ledge)*(.88+.46*firing);
    }
    color+=glow;
  }else{
    if(vFlags.x == -9.0)light=dot(safeNormalize(cross(worldPosDx, worldPosDy)),sun);
    color=vColor*(.313+max(0.,light)*.887)+vec3(.022,.027,.041);
    if(vFlags.x == -9.0 && vFlags.y<.01){
      float window=(1.-smoothstep(.017,.07,abs(fract(p.y*.23)-.53)));
      color+=vec3(.63,.324,.133)*window*step(.54,grains.r);
    }
    if(vFlags.x == -10.0)color+=vec3(.37,.226,.135)*pow(max(0.,dot(n,vec3(.456,-.841,.292))),3.);

    if(vFlags.x == -12.0){
      color=mix(vColor,uHomeworldStone*.48,.24)*(.47+.26*step(.01,light)+.31*step(.47,light));
    }
    glow=vColor*vFlags.y;
    if(garden){
      if(vFlags.x == -9.0) {
        float tier=fract(length(p)*.087);
        vec3 marble=mix(vec3(.913,.839,.645),vec3(.124,.463,.286),step(.71,tier));
        color=marble*(.54+.32*step(.07,light)+.19*light);
      }else if(vFlags.x == -12.0){
        vec3 rock=mix(vec3(.097,.158,.176),vec3(.775,.712,.544),smoothstep(.065,.386,vColor.g));
        float lichen=smoothstep(.43,.6,grains.r+chips.g*.11);
        color=mix(rock,vec3(.189,.452,.182),lichen*step(.54,n.y));
        color*=(.51+.37*max(0.,light)+.14*step(.28,light))*(.57+.78*chips.r);
        if(vFlags.y>.0)color=vec3(.04,.296,.25);
      }else color=mix(color,vec3(.62,.631,.488),.42);
      glow=vec3(1.,.816,.388)*vFlags.y*(vFlags.x == -12.0?.51:1.);
    }
    color+=glow;
  }
  // Air between the shelf and the distant neighborhoods is thickest
  // along the limb. Leave the open fault and the nearer fragments clear.
  if(uPentadLift.y>0. && uPentadLift.x<.32 && (vFlags.x==-7. || vFlags.x==-9. || vFlags.x==-11.)){
    float limb=1.-max(0.,dot(normalize(-vViewPos),viewN));
    float haze=(1.-smoothstep(.02,.32,uPentadLift.x))*(.13+.72*smoothstep(.16,.96,limb));
    color=mix(color,vec3(.29,.47,.63),haze);
    glow*=1.-haze;
  }
  outColor=vec4(clamp(color,0.,1.),1.);
  outNormalDepthId=vec4(viewN.xy*.5+.5,1.,0.);
  outEmissive=vec4(glow*.46,0.);
}

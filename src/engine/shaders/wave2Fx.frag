#version 300 es
precision highp float;

// @include ./commonUbo.glsl

in vec2 vUv;
in vec3 vColor;
in vec3 vFlags;
in float vLinearDepth;
in float vSkipDepth;
in vec2 vRadarParam;
in vec3 vWorldPos;

uniform sampler2D uDepthTex;
uniform sampler2D uFogTex;
uniform vec2 uResolution;
uniform float uSkipDepthTest;

out vec4 outColor;

const mat3 SRGB_TO_P3 = mat3(
  0.8224621, 0.0331941, 0.0170827,
  0.1775380, 0.9668058, 0.0723974,
  0.0000000, 0.0000000, 0.9105199
);

vec3 srgbToLinear(vec3 c) {
  vec3 x = clamp(c, vec3(0.0), vec3(1.0));
  vec3 lo = x / 12.92;
  vec3 hi = pow(max((x + 0.055) / 1.055, vec3(1e-5)), vec3(2.4));
  vec3 base = mix(lo, hi, step(vec3(0.04045), x));
  return base + max(c - vec3(1.0), vec3(0.0)) * 2.275;
}

// @include ./groundMarkers.glsl
// @include ./celEffects.glsl

void main() {
  gPx = 2.0 * fwidth(vUv);
  if (uSkipDepthTest < 0.5 && vSkipDepth < 0.5) {
    vec2 screenUv = gl_FragCoord.xy / max(uResolution, vec2(1.0));
    vec2 depthAndId = texture(uDepthTex, screenUv).zw;
    // Only terrain has ID zero. Ground tracks must not project through a
    // chassis, even when the surface is inside the depth bias for ordinary FX.
    bool tread = vFlags.z >= 7.5 && vFlags.z < 8.5;
    if ((tread && depthAndId.y > 0.0) || vLinearDepth > depthAndId.x + 0.0045) {
      discard;
    }
  }

  float emissive = vFlags.x;
  float alpha = vFlags.y;
  float mode = vFlags.z;
  vec3 col = vColor * (1.0 + emissive * 0.65);

  if (mode > 0.5 && mode < 1.5) {
    // Mode 1: soft radial glow / spark core
    float d = length(vUv - vec2(0.5)) * 2.0;
    alpha *= smoothstep(1.0, 0.15, d);
  } else if (mode >= 1.5 && mode < 2.5) {
    // Low-health exhaust: three overlapping lobes, the same inked cloud as the smoke of a blast.
    vec2 p = vUv*2.0 - 1.0;
    float w = clamp(0.5*(gPx.x+gPx.y),0.012,0.13);
    vec3 a = vec3(p-vec2(-0.3,-0.2),0.52);
    vec3 b = vec3(p-vec2(0.36,-0.08),0.45);
    vec3 c = vec3(p-vec2(-0.02,0.34),0.5);
    float da = a.z-length(a.xy), db = b.z-length(b.xy), dc = c.z-length(c.xy);
    float edge = da;
    vec3 lobe = a;
    if (db > 0.0) { edge = db; lobe = b; }
    if (dc > 0.0) { edge = dc; lobe = c; }
    float rim = max(da,max(db,dc));
    float light = 0.46 + (0.34*lobe.y - 0.24*lobe.x)/lobe.z;
    col = mix(FX_INK,celSmoke(mix(col,FX_SOOT,0.4),light,w),smoothstep(0.02,0.05+w,edge));
    col = mix(FX_INK,col,smoothstep(0.05,0.08+w,rim));
    alpha = min(1.0,alpha*1.5)*smoothstep(-w,w,rim);
  } else if (mode >= 2.5 && mode < 3.5) {
    shadeGroundMarker(vUv,col,alpha);
  } else if (mode >= 3.5 && mode < 4.5) {
    // Mode 4: subtle organic bioluminescent illumination field
    vec2 p = vUv * 2.0 - 1.0;
    float d = length(p);
    if (d > 1.0) discard;
    float ang = atan(p.y, p.x);
    float wave1 = 0.5 + 0.5 * sin(ang * 5.0 - d * 7.5 + uTime * 1.15);
    float wave2 = 0.5 + 0.5 * cos(ang * 3.0 + d * 6.0 - uTime * 0.82);
    float caustic = pow(max(wave1 * wave2, 1e-5), 1.35);
    float slowPulse = 0.88 + 0.12 * sin(uTime * 1.9 - d * 3.8);
    float bodyGlow = pow(max(clamp(1.0 - d, 0.0, 1.0), 1e-5), 1.85) * (0.68 + caustic * 0.45);
    float midVeil = smoothstep(0.18, 0.52, d) * (1.0 - smoothstep(0.55, 0.99, d)) * (0.20 + caustic * 0.48);
    float wispEdge = smoothstep(0.86, 0.955, d) * (1.0 - smoothstep(0.955, 1.0, d)) * (0.36 + 0.28 * wave1);
    vec3 outerCol = mix(vColor, vec3(0.16, 0.46, 0.96), 0.42);
    vec3 coreCol = mix(vColor, vec3(0.55, 1.0, 0.95), 0.45);
    col = mix(outerCol, coreCol, clamp(bodyGlow * 0.65 + caustic * 0.35, 0.0, 1.0)) * (1.0 + emissive * 0.55);
    alpha *= clamp((bodyGlow * 0.72 + midVeil * 0.46 + wispEdge * 0.42) * slowPulse, 0.0, 1.0);
  } else if (mode >= 7.5 && mode < 8.5) {
    // Mode 8: persistent vehicle tire / tread track decal (shroud-gated in fog)
    if (uIgnoreFog < 0.5 && uMapWorldSize > 0.0) {
      vec2 fuv = clamp(vWorldPos.xz / uMapWorldSize, 0.002, 0.998);
      float fGround = texture(uFogTex, fuv).r;
      if (smoothstep(0.06, 0.32, fGround) < 0.01) discard;
    }
    float edgeFade = smoothstep(0.0, 0.18, vUv.y) * (1.0 - smoothstep(0.82, 1.0, vUv.y));
    float sideFade = smoothstep(0.04, 0.22, vUv.x) * (1.0 - smoothstep(0.78, 0.96, vUv.x));
    float lug = 0.55 + 0.45 * step(0.42, fract(vUv.y * 5.0));
    alpha *= edgeFade * sideFade * lug;
  } else if (mode >= 8.5 && mode < 9.5) {
    // Mode 9: subtle atmospheric daytime sunbeam shaft (soft Gaussian cross-profile, zero hard cigar silhouette)
    float crossFade = 1.0 - smoothstep(0.0, 1.0, abs(vUv.x - 0.5) * 2.0);
    crossFade = pow(max(crossFade, 1e-5), 2.25);
    float lengthFade = smoothstep(0.0, 0.28, vUv.y) * (1.0 - smoothstep(0.46, 1.0, vUv.y));
    float mote = 0.90 + 0.10 * sin(vUv.y * 14.0 - uTime * 1.1 + vUv.x * 7.0);
    alpha *= crossFade * lengthFade * mote;
  } else if (mode >= 9.5 && mode < 10.5) {
    // One continuous spill. Fractured edges, pale ice shelves and thin
    // dark cuts meet the ground without a circular edge or concentric pool.
    vec2 p = 2.*vUv-1.;
    float t = vRadarParam.x;
    float seed = vRadarParam.y;
    vec2 axis = vec2(cos(seed),sin(seed));
    p = mat2(axis,vec2(-axis.y,axis.x))*p;
    vec2 flow = p+vec2(.09*sin(9.*p.y+.4),.072*sin(13.*p.x-6.*p.y));
    float edge = .729-length(flow*vec2(.91,1.24));
    edge = max(edge,.235-length((p-vec2(.39,-.45))*vec2(.75,1.)));
    edge -= .041*abs(cos(p.x*33.-p.y*9.));
    float aa=clamp(.6*(gPx.x+gPx.y),.011,.08);
    float wet=smoothstep(-aa,aa,edge);
    float ink=1.-smoothstep(.0,.025+aa,edge);
    float rime=1.-smoothstep(.013,.112,edge);
    vec2 grid=abs(fract(mat2(3.1,-3.4,4.6,2.1)*p+.18*sin(flow.yx*8.))-.5);
    float cracks=1.-smoothstep(.0,.044,min(grid.x,grid.y));
    float sheen=smoothstep(.67,.81,sin(25.*p.x-7.*p.y+.6*sin(flow.y*7.)-1.12*t));
    vec3 pool=mix(vec3(.044,.265,.338),vec3(.16,.56,.64),smoothstep(.16,.24,edge));
    pool=mix(pool,vec3(.68,.943,.978),rime*.85+sheen*.14);
    col=mix(pool,uInkColor,ink*.79+cracks*.22);
    alpha*=wet*clamp(.39+cracks*.29+sheen*.18+rime*.43,0.,1.);
  } else if (mode >= 10.5 && mode < 11.5) {
    // Broken shafts of light under the canopy slide over moss and soil.
    vec2 p=vUv*2.-1.;
    float seed=vRadarParam.y;
    float phase=vRadarParam.x*.39+seed;
    vec2 dapple=mat2(.753,-.659,.659,.753)*p;
    dapple.x+=.058*cos(p.y*8.+phase);
    float leaves=sin(dapple.y*27.+seed)*cos(dapple.x*14.+phase);
    float shade=sin(dapple.x*19.+sin(dapple.y*6.+phase))*.5+.5;
    float cover=1.-smoothstep(.35,.99,length(p)+.12*leaves);
    float slit=smoothstep(.69,.87,shade+leaves*.15);
    col=mix(vec3(.034,.153,.142),vec3(.521,.828,.402),slit);
    alpha*=cover*(.31+.34*slit+.17*leaves);
  } else if (mode >= 15.5 && mode < 16.5) {
    // Focused or actively discharging sites only. Narrow broken ticks
    // terminate at the actual influence radius. The middle remains clear.
    vec2 p = vUv*2.-1.;
    vec2 q=abs(p);
    float d=length(p);
    float tick=min(min(q.x,q.y),abs(q.x-q.y)*.707);
    float aa=clamp(.5*(gPx.x+gPx.y),.004,.04);
    float flank=1.-smoothstep(.072,.128,tick);
    float shaft=1.-smoothstep(.002,.009+aa,tick);
    float cap=1.-smoothstep(.001,.008+aa,abs(d-.965+.19*tick));
    float span=smoothstep(.87,.91,d)*(1.-smoothstep(.961,.965+aa,d));
    float tip = cap*flank;
    col=mix(vColor,vec3(.91,1.,.95),.63*shaft);
    alpha*=max(tip,shaft*span);
  } else if (mode >= 16.5 && mode < 17.5) {
    // A folded leaf catches light on one side of its midrib.
    vec2 p=vUv*2.-1.;
    p.y+=.41*p.x;
    float d=abs(p.y+.25*p.x*p.x)+.65*p.x*p.x;
    float aa=clamp(gPx.x+gPx.y,.009,.52);
    vec3 leaf=mix(vColor*.58,vColor*1.24,smoothstep(-.1,.11,p.y));
    col=mix(leaf,FX_INK,smoothstep(.36,.57,d)*.78);
    alpha*=1.-smoothstep(.56-aa,.56+aa,d);
  } else if (mode >= 17.5 && mode < 18.5) {
    // Scanning fins contained inside the portal jambs.
    vec2 p=vUv*2.-1.;
    float shutter=fract(vUv.y*6.-uTime*.57);
    float line=1.-smoothstep(.03,.16,shutter);
    float lens=1.-smoothstep(.0,.27,abs(abs(p.x)-.84));
    col=mix(vColor,vec3(.82,.64,1.),smoothstep(.06,.91,vUv.y));
    alpha*=(.14+.45*line+.58*lens)*(1.-smoothstep(.9,1.,abs(p.y)));
  } else if (mode >= 18.5 && mode < 19.5) {
    // Steam tears away in inked, pressure-driven curls.
    vec2 p=vec2(vUv.x*2.-1.,vUv.y);
    float steam=sin(p.y*15.-uTime*4.)*.17+cos(p.y*26.+p.x*6.-uTime*6.)*.09;
    float span=.24+.51*p.y;
    float d=abs(p.x+steam*p.y*1.12)-span-.10*sin(p.y*25.-uTime*8.+p.x*5.);
    float w=clamp(gPx.x*1.4,.012,.32);
    vec3 vapor=mix(vec3(.49,.58,.64),vec3(.84,.92,.96),smoothstep(-.22,-.17,d));
    col=mix(vColor*1.38,vapor,smoothstep(.09,.38,p.y+steam*.37));
    col=mix(col,FX_INK,smoothstep(-w,.01,d)*.48);
    alpha*=(1.-smoothstep(-w,w,d))*(1.-smoothstep(.25,1.,p.y))*(.92+.34*steam);
  } else if (mode >= 19.5 && mode < 20.5) {
    // Discharge runs along (not across) the span between two terminals.
    float h=vUv.y;
    float taper=4.*h*(1.-h);
    float arc=abs(fract(4.*h+.51*sin(uTime*5.41))-.5)-.25;
    float branch=abs(fract(7.*h-.31*cos(uTime*3.55))-.5)-.25;
    float d=abs(vUv.x*2.-1.+(1.61*arc+.79*branch)*taper);
    celStroke(d/(.13+.092*taper),2.*gPx.x/(.13+.092*taper),vec3(.92,.99,1.),col,alpha);
  } else if (mode >= 11.5 && mode < 12.5) {
    // Mode 12: high-voltage electrical spark / arc
    float taper = 1.0-abs(vUv.x*2.0-1.0);
    float d = abs(vUv.y-0.5)*2.0+0.16*abs(sin(vUv.x*8.0));
    celStroke(d/(0.17+0.36*taper),gPx.y/(0.17+0.36*taper),vec3(0.92,0.99,1.0),col,alpha);
    alpha *= smoothstep(0.0,0.4,taper);
  } else if (mode >= 13.5 && mode < 14.5) {
    // Mode 14: searchlight volumetric beam cone (vUv.y = 0 at the lamp -> 1 at the ground)
    // Soft Gaussian cross profile, a hot core, brightest near the lamp and fading with distance,
    // with slow drifting dust density so the shaft reads as lit haze rather than a flat plank.
    float crossD = abs(vUv.x - 0.5) * 2.0;
    float along = vUv.y;
    float seed = vRadarParam.x;
    float body = exp(-crossD * crossD * 2.4);
    float core = exp(-crossD * crossD * 18.0) * (1.0 - along * 0.6);
    float nearBoost = mix(1.0, 0.55, pow(max(along, 1e-5), 0.9));
    // Runs right down into the ground pool instead of fading out short of it
    float ends = smoothstep(0.0, 0.035, along) * (1.0 - smoothstep(0.93, 1.0, along));
    float haze = 0.8 + 0.2 * sin(along * 26.0 - uTime * 1.3 + seed) * sin(crossD * 7.0 + along * 9.0 + uTime * 0.7 + seed * 1.7);
    col = mix(col, vec3(1.0, 0.99, 0.96) * (1.0 + emissive * 0.4), core * 0.55);
    alpha *= clamp((body * 0.8 + core * 0.6) * nearBoost * ends * haze, 0.0, 1.0);
  } else if (mode >= 14.5 && mode < 15.5) {
    // Mode 15: searchlight ground pool, an ellipse stretched away from the lamp (+X).
    // Smooth radial falloff, a hot core on the lamp side, slight lens unevenness and flicker.
    vec2 p = vUv * 2.0 - 1.0;
    float d = length(p);
    if (d > 1.0) discard;
    float seed = vRadarParam.x;
    float falloff = pow(max(clamp(1.0 - d, 0.0, 1.0), 1e-5), 1.3);
    vec2 hp = (p - vec2(-0.22, 0.0)) * vec2(1.0, 1.25);
    float hot = exp(-dot(hp, hp) * 7.0);
    float ang = atan(p.y, p.x);
    float lens = 0.9 + 0.1 * sin(ang * 3.0 + seed);
    float flick = 0.93 + 0.07 * sin(uTime * 7.3 + seed * 3.1) * sin(uTime * 2.1 + seed);
    col = mix(col, vec3(1.0, 0.99, 0.95), hot * 0.45) * (1.0 + hot * 0.3);
    alpha *= clamp((falloff * 0.8 + hot * 0.45) * lens * flick, 0.0, 1.0);
  } else if (mode >= 12.5 && mode < 13.5) {
    // Mode 13: wispy flash-boil cryo steam & waterfall mist veil
    vec2 p = vUv * 2.0 - 1.0;
    float d = length(p);
    if (d > 1.0) discard;
    float swirl = 0.5 + 0.5 * sin(p.x * 4.5 + uTime * 0.85) * cos(p.y * 4.5 - uTime * 0.72);
    float edgeMask = 1.0 - smoothstep(0.28, 0.98, d);
    col = mix(col, col * 1.2 + vec3(0.08, 0.14, 0.16), swirl * 0.42);
    alpha *= clamp(edgeMask * (0.34 + swirl * 0.36), 0.0, 0.72);
  } else if (mode >= 5.5 && mode < 6.5) {
    // Mode 6: vertical column / geyser / wonder beacon
    float horiz = 1.0 - smoothstep(0.05, 1.0, abs(vUv.x - 0.5) * 2.0);
    float vertFade = smoothstep(0.0, 0.08, vUv.y) * (1.0 - smoothstep(0.72, 1.0, vUv.y));
    alpha *= horiz * vertFade;
  }

  if (alpha < 0.01) discard;
  if (uHdrEnabled > 0.5) {
    col = srgbToLinear(max(col, vec3(0.0)));
    if (uHdrP3 > 0.5) {
      col = max(vec3(0.0), SRGB_TO_P3 * col);
    }
  }
  outColor = vec4(col, clamp(alpha, 0.0, 1.0));
}

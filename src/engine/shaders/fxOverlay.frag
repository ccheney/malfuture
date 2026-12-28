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
flat in vec3 vCentre;
flat in vec2 vHalf;

uniform sampler2D uDepthTex;
uniform sampler2D uFxNoise;
uniform vec2 uResolution;

out vec4 outColor;

// @include ./displayLight.glsl
// @include ./overlayLight.glsl

// ---- Site marking helpers (modes 18+): thin anti-aliased paint strokes in marking space [-1, 1] ----
float mkLine(float d, float w) {
  float aa = max(fwidth(d), 1e-4);
  return 1.0 - smoothstep(w - aa, w + aa, d);
}

float mkSeg(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
  return length(pa - ba * h);
}

float mkDash(float t, float count, float duty) {
  float f = fract(t * count);
  float aa = max(fwidth(t * count), 1e-4);
  return smoothstep(0.0, aa, f) * (1.0 - smoothstep(duty - aa, duty, f));
}

// The material next to a site describes its purpose. Service runs, loading
// tracks and vegetation lead into the geometry, leaving the rest unmarked.
float mkHash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(.1031,.1030,.0973));
  q += dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}

float mkRun(vec2 p, vec2 a, vec2 b, float w) {
  return mkLine(mkSeg(p,a,b),w);
}

float siteMarkingPaint(int kind, vec2 p, float variant) {
  vec2 q = abs(p);
  float s = 0.0;
  if (kind == 0) {
    // Parallel loader tread imprints, interrupted at the bay threshold.
    float tyre = mkRun(vec2(p.x,q.y),vec2(-.32,.29),vec2(.86,.34),.055);
    s = tyre*(.26+.74*mkDash(p.x+q.y*.3,7.,.62));
  } else if (kind == 1) {
    // Insulated cable trench splits into two channels at the cabinet.
    s = mkRun(p,vec2(-.85,.22),vec2(-.48,.22),.036);
    s = max(s,mkRun(p,vec2(-.48,.22),vec2(-.12,-.14),.036));
    s = max(s,mkRun(p,vec2(-.75,.11),vec2(-.4,.11),.017));
  } else if (kind == 2 || kind == 3) {
    // Tripod anchors or long antenna stays with bolt plates.
    vec2 a = kind == 2 ? vec2(.47,.43) : vec2(.23,.71);
    vec2 side = vec2(q.x,p.y);
    s = mkRun(side,a*.33,a,.015);
    s = max(s,mkRun(side,a-vec2(.065,-.024),a+vec2(.065,-.024),.04));
    s = max(s,mkRun(p,vec2(.0,-.08),vec2(-.14,-.61),.024));
  } else if (kind == 4) {
    // Sliding rails with stops at the maintenance gantry entrance.
    s = mkRun(vec2(p.x,q.y),vec2(-.21,.52),vec2(.69,.52),.021);
    s = max(s,mkRun(vec2(p.x,q.y),vec2(.66,.46),vec2(.66,.58),.038));
  } else if (kind == 5) {
    // Runway lead-in lights, interrupted by the skydrop platform.
    s = mkRun(vec2(p.x,q.y),vec2(.34,.24),vec2(.88,.36),.044)*mkDash(p.x,5.5,.51);
  } else if (kind == 6) {
    // Heat-darkened expansion joints under the intake.
    s = mkRun(p,vec2(-.41,-.5),vec2(.39,-.5),.079)*mkDash(p.x,7.,.55);
  } else if (kind == 7) {
    // Recessed footplates at the bunker door.
    s = mkRun(p,vec2(.48,-.28),vec2(.48,.27),.032);
    s = max(s,mkRun(p,vec2(.57,-.2),vec2(.57,.19),.025));
    s = max(s,mkRun(p,vec2(.66,-.13),vec2(.66,.12),.02));
  } else if (kind == 8) {
    // Tactile platform strip.
    s = mkRun(p,vec2(-.74,-.48),vec2(.78,-.48),.019);
    s = max(s,mkRun(p,vec2(-.74,-.57),vec2(.78,-.57),.033)*mkDash(p.x,8.5,.4));
  } else if (kind == 9) {
    // Road paint stops at a broken bridge.
    s = mkRun(p,vec2(-.77,0.),vec2(.77,0.),.023)*mkDash(p.x,3.5,.61);
    if (variant > .5) s *= smoothstep(.23,.36,q.x);
  } else if (kind == 10) {
    // Worn traction strips under a choke. Broken slabs disrupt the track.
    s = mkRun(q,vec2(.16,.38),vec2(.79,.43),.041)*mkDash(q.x+q.y*.29,5.,.54);
    if (variant > .5) s *= .34;
  } else if (kind == 11) {
    // Frost cuts along the pump pipe while leaking.
    s = mkRun(p,vec2(-.15,-.24),vec2(.62,-.24),.03);
    s = max(s,mkRun(p,vec2(.62,-.24),vec2(.8,-.06),.03));
    if (variant < .5) s = max(s,mkRun(p,vec2(.41,-.41),vec2(.74,-.12),.055)*mkDash(p.y,10.,.62));
  } else if (kind == 12) {
    // Small leaves in the lee of the trunk.
    vec2 cell = floor(p*6.);
    vec2 leaf = fract(p*6.) - vec2(.32,.37);
    leaf.x += leaf.y*.73;
    s = mkLine(abs(leaf.x)+.65*abs(leaf.y),.151)*step(.66,mkHash(cell))*(1.-smoothstep(.36,.89,length(p)));
  } else if (kind == 13) {
    // Shattered channels under a free-standing socket.
    vec2 shard = vec2(p.x,q.y);
    s = mkRun(shard,vec2(-.12,.24),vec2(-.47,.39),.022);
    s = max(s,mkRun(shard,vec2(-.47,.39),vec2(-.6,.67),.017));
  } else if (kind == 14) {
    // Counterweight tracks. Opening the vault exposes more of each rail.
    s = mkRun(vec2(p.x,q.y),vec2(-.3,.35),vec2(.53+variant*.26,.35),.043);
    s *= mkDash(p.x+q.y*.6,5.,.56);
  } else if (kind == 15) {
    // Two uneven drag marks left at touchdown.
    s = mkRun(p,vec2(.15,.09),vec2(.56,.27),.043);
    s = max(s,mkRun(p,vec2(.16,-.06),vec2(.72,.18),.024));
  } else {
    // Fractured stone radiating from the tuning forks.
    s = mkRun(p,vec2(-.61,.24),vec2(.41,-.21),.02);
    s = max(s,mkRun(p,vec2(.41,-.21),vec2(.59,-.56),.017));
    s = max(s,mkRun(p,vec2(-.27,.09),vec2(-.38,.53),.015));
  }
  return s;
}

// @include ./celEffects.glsl

// Explicit level of detail, because the per-mode branches must not take implicit derivatives.
// `scale` is the number of noise tiles per card unit.
vec4 fxNoise(vec2 uv, float scale) {
  return textureLod(uFxNoise, uv, max(0.0, log2(max(gPx.x, gPx.y) * scale * 128.0)));
}

// @include ./blast.glsl
// @include ./cataclysm.glsl
// @include ./singularity.glsl
// @include ./liquid.glsl
// @include ./satScan.glsl
// @include ./unitStatus.glsl
// @include ./combat.glsl

// @include ./groundMarkers.glsl

// Cut a rounded volume where it meets the scene and ink the line of contact.
void settle(float lift, float sceneDepth, inout vec3 col) {
  float gap = (sceneDepth - vLinearDepth) * 160.0 + lift;
  if (gap < 0.0) discard;
  if (lift > 0.0) col = mix(FX_INK, col, smoothstep(0.03, 0.09, gap));
}

// Modes 120 and up are bodies in the world, not pictures on a card. They measure the scene behind them on their own.
void shadeBody(float mode, float emissive, inout vec3 col, inout float alpha) {
  float sceneDist = texelFetch(uDepthTex, ivec2(gl_FragCoord.xy * vec2(textureSize(uDepthTex, 0)) / uResolution), 0).z * 160.0;
  vec2 p = vUv * 2.0 - 1.0;
  if (mode < 120.5) {
    vec3 light;
    float cover;
    singularity(p, vColor, emissive, vRadarParam, distance(vCentre, uCameraPos), sceneDist, vHalf.x / HOLE_CARD, light, cover);
    col = light;
    alpha *= cover;
  } else if (mode < 121.5 || mode > 124.5) {
    vec3 surface = uCameraPos + normalize(vWorldPos - uCameraPos) * sceneDist;
    if (sceneDist > 159.0) alpha = 0.0;
    else if (mode < 121.5) inflow(surface, vCentre, vHalf.x / 1.45, emissive, vRadarParam, col, alpha);
    else acidPool(surface, vCentre, vHalf.x, vRadarParam, col, alpha);
  } else if (mode < 122.5) {
    collapseFlash(p, vRadarParam, col, alpha);
  } else if (mode < 123.5) {
    acidJet(vCentre, vHalf.x, emissive, vRadarParam, sceneDist, col, alpha);
  } else {
    if (distance(vCentre, uCameraPos) > sceneDist + 0.3) discard;
    acidDrop(p, col, alpha);
  }
}

void main() {
  gPx = 2.0 * fwidth(vUv);
  float emissive = vFlags.x;
  float alpha = vFlags.y;
  float mode = vFlags.z;
  if (mode > 119.5) {
    vec3 body = vColor;
    shadeBody(mode, emissive, body, alpha);
    if (alpha < 0.01) discard;
    outColor = vec4(onScreen(body, mode < 122.5 ? 1.0 : 0.35), clamp(alpha, 0.0, 1.0));
    return;
  }
  // Billows bulge toward the camera, so they need the whole radius of slack until the shape is known.
  bool billow = (mode > 39.5 && mode < 40.5) || (mode > 88.5 && mode < 89.5);
  // Light and shock fronts wash over the rim of a fresh crater.
  bool wash = (mode > 40.5 && mode < 41.5) || (mode > 87.5 && mode < 88.5);
  float reach = billow ? mod(emissive + 0.01, 64.0) : wash ? 1.3 : 0.0;
  float sceneDepth = 2.0;
  if (vSkipDepth < 0.5) {
    vec4 scene = texelFetch(uDepthTex, ivec2(gl_FragCoord.xy * vec2(textureSize(uDepthTex, 0)) / uResolution), 0);
    sceneDepth = scene.z;
    if (vLinearDepth > sceneDepth + 0.0045 + reach / 160.0) {
      discard;
    }
    // The slack is for uneven ground. A selection ring must not climb the tracks of the unit that stands in it.
    if (mode > 36.5 && mode < 37.5 && scene.w > 0.001 && vLinearDepth > sceneDepth) discard;
  }

  vec3 col = vColor * (1.0 + (billow ? 0.0 : emissive * 0.65));

  if(mode>79.5 && mode<85.5) {
    cataclysm(mode,vUv*2.0-1.0,vRadarParam,col,alpha);
  } else if (mode > 77.5 && mode < 78.5) {
    // Mode 78: frothy water splash plume / breaking foam droplet cluster (zero hard edges or sparks)
    vec2 p = vUv * 2.0 - 1.0;
    float d = length(p);
    float age = vRadarParam.x;
    float seed = vRadarParam.y;
    vec4 n1 = texture(uFxNoise, vUv * 1.25 + vec2(seed * 0.37, age * 0.28));
    vec4 n2 = texture(uFxNoise, vUv * 2.85 - vec2(seed * 0.61, age * 0.54));
    float fbm = n1.r * 0.56 + n2.g * 0.44;
    // Break the plume into crisp frothy spray sub-droplets as it expands.
    float erode = mix(0.24, 0.58, age);
    float billow = smoothstep(erode, erode + 0.32, (1.0 - d) + (fbm - 0.46) * 0.68);
    float droplet = smoothstep(0.60, 0.86, n2.r + (0.65 - d) * 0.52) * smoothstep(0.98, 0.48, d);
    float mask = clamp(billow * 0.82 + droplet * 0.72, 0.0, 1.0) * smoothstep(1.0, 0.76, d);
    float foamBright = smoothstep(0.36, 0.76, fbm + (0.45 - d) * 0.35);
    col = mix(vColor, vec3(0.96, 0.995, 1.0), clamp(foamBright * 0.84 + droplet * 0.35, 0.0, 0.96));
    alpha *= mask;
  } else if (mode > 76.5 && mode < 77.5) {
    // Mode 77: smooth optical light halo with zero circular cutoff edge
    float d = length(vUv - vec2(0.5)) * 2.0;
    float falloff = exp(-5.4 * d * d) * smoothstep(1.0, 0.52, d);
    alpha *= falloff;
  } else if(mode>75.5 && mode<76.5) {
    vec2 local=vUv*2.0-1.0;
    vec4 metal=texture(uFxNoise,local*0.63+vRadarParam.y);
    float edge=0.64-length(local)+(metal.r-0.5)*0.68;
    float heat=edge+metal.g*0.38-vRadarParam.x*0.33;
    col=celFlame(vColor,heat,0.045,vec3(0.075,0.052,0.094));
    alpha*=smoothstep(0.0,0.05,edge);
  } else if (mode > 74.5 && mode < 75.5) {
    float h = vUv.y;
    float d = abs(2.0*vUv.x-1.0) / (0.53 + 0.095*sin(21.0*h+vRadarParam.x*9.0));
    col = vec3(0.14,0.97,0.86);
    celStroke(d, gPx.x*2.0, vec3(0.88,1.16,1.08),col,alpha);
    alpha *= smoothstep(0.0,0.025,h)*(1.0-smoothstep(0.72,1.0,h));
  } else if (mode > 73.5 && mode < 74.5) {
    // The dedicated Starshield contact echo belongs to the orbital swath.
    float d = length(vUv - vec2(0.5)) * 2.0;
    alpha *= smoothstep(0.68, 0.78, d) * (1.0 - smoothstep(0.90, 1.0, d));
  } else if (mode > 72.5 && mode < 73.5) {
    // Brief alert: three drifting sparks with a soft tail, no ground stamp.
    vec2 p = vUv*2.0 - 1.0;
    float age = vRadarParam.x;
    float light = 0.0;
    for (int i=0; i<3; ++i) {
      float lane = float(i)-1.0;
      float dx = p.x - lane*(0.38+age*0.21) - 0.1*sin(vRadarParam.y+lane*3.4+age*2.4);
      float dy = p.y - (age-0.5)*(0.81+lane*0.19) + lane*lane*0.19;
      float head = glowLine(length(vec2(dx,dy*1.4)),0.075);
      float tail = glowLine(dx,0.043)*smoothstep(-0.38,-0.02,dy)*(1.0-smoothstep(0.0,0.08,dy));
      light += (head+tail*0.62)*(1.0-0.33*abs(lane));
    }
    col = mix(vColor, vec3(1.0), clamp(light*0.45,0.0,0.66));
    alpha *= min(1.0,light)*(1.0-smoothstep(0.7,1.0,max(abs(p.x),abs(p.y))));
  } else if ((mode > 59.5 && mode < 72.5) || mode > 89.5) {
    shadeCombat(mode,vUv,vRadarParam,emissive,col,alpha);
  } else if (mode > 49.5 && mode < 59.5) {
    shadeUnitStatus(mode,vUv * 2.0 - 1.0,vRadarParam,col,alpha);
  } else if (mode > 48.5 && mode < 49.5) {
    shadeDownlink(vUv, vRadarParam.x, col, alpha);
  } else if (mode > 39.5 && mode < 48.5) {
    float bulge = shadeBlast(mode, vUv * 2.0 - 1.0, vRadarParam, emissive, col, alpha);
    if (billow) settle(bulge * reach, sceneDepth, col);
  } else if (mode > 85.5 && mode < 89.5) {
    float bulge = shadeAftermath(mode, vUv * 2.0 - 1.0, vRadarParam, emissive, col, alpha);
    if (billow) settle(bulge * reach, sceneDepth, col);
  } else if (mode > 0.5 && mode < 1.5) {
    // Mode 1: soft radial glow / spark / blast core
    float d = length(vUv - vec2(0.5)) * 2.0;
    float mask = smoothstep(1.0, 0.15, d);
    alpha *= mask;
  } else if (mode >= 1.5 && mode < 2.5) {
    // Mode 2: inked comic smoke / spore puff
    float d = length(vUv - vec2(0.5)) * 2.0;
    if (d > 1.0) discard;
    float inkBorder = smoothstep(0.76, 0.90, d);
    col = mix(col, uInkColor, inkBorder);
    alpha *= smoothstep(1.0, 0.88, d);
  } else if (mode >= 2.5 && mode < 3.5) {
    shadeGroundMarker(vUv,col,alpha);
  } else if (mode >= 3.5 && mode < 4.5) {
    // Mode 4: placement footprint tile cell (border + diagonal hatch fill)
    vec2 edge = min(vUv, 1.0 - vUv);
    float border = 1.0 - smoothstep(0.05, 0.11, min(edge.x, edge.y));
    float stripe = step(0.5, fract((vUv.x + vUv.y) * 3.0));
    alpha *= mix(0.22 + stripe * 0.16, 0.92, border);
  } else if (mode >= 4.5 && mode < 5.5) {
    // Mode 5: crisp comic ground drop-shadow oval (hovering gunship)
    float d = length(vUv - vec2(0.5)) * 2.0;
    if (d > 1.0) discard;
    alpha *= smoothstep(1.0, 0.68, d);
  } else if (mode >= 5.5 && mode < 6.5) {
    // Mode 6: vertical orbital beam column (catalyst_beam)
    float horiz = 1.0 - smoothstep(0.05, 1.0, abs(vUv.x - 0.5) * 2.0);
    float vertFade = smoothstep(0.0, 0.08, vUv.y) * (1.0 - smoothstep(0.72, 1.0, vUv.y));
    alpha *= horiz * vertFade;
  } else if (mode >= 6.5 && mode < 7.5) {
    shadeSatScan(vUv * 2.0 - 1.0, vRadarParam.x, vRadarParam.y, col, alpha);
  } else if (mode >= 7.5 && mode < 8.5) {
    // Mode 8. Chiselled, two-tone shards and the star of the emitter.
    vec2 q = abs(vUv*2.-1.);
    float d = q.x+q.y;
    vec3 white = vec3(1.11,1.12,.99);
    if (vRadarParam.x > .5) {
      float ray = q.y*(1.+q.x*6.) + q.x*q.x;
      float flare = 1.-smoothstep(.07,.24,ray);
      float light = 1.-smoothstep(0.,1.,d);
      col = mix(vColor,white,.35+.65*flare);
      alpha *= clamp(flare+light*.61,0.,1.);
    } else {
      col = mix(vColor*.82,white,step(.47,vUv.x+.13*vUv.y));
      alpha *= mkLine(d,.74);
    }
  } else if (mode >= 8.5 && mode < 9.5) {
    // Mode 9. Phase-separated filaments travel along the aperture's axis.
    // The socket funnels a wide helix into a focused lance. A resonator
    // produces shorter, paired standing waves. Loose cores breathe slowly.
    float style = vRadarParam.x;
    float clock = vRadarParam.y<0. ? 0. : uTime;
    float seed = abs(vRadarParam.y);
    float x = vUv.x*2.-1., h = vUv.y;
    float t = clock*(style==1.?3.2:1.9)+seed;
    float spread = min(1.,5.*h)*(1.-smoothstep(.39,.95,h));
    float a = h*10.-t;
    float b = h*14.+t*.89;
    float bend = .055*sin(b*.72)*spread;
    float chord = .44*sin(a);
    float echo = .38*sin(b);
    if(style==3.){
      chord = .52*sin(7.9*h)*(.86+.12*cos(t));
      echo = -.88*chord;
      bend *= .26;
    } else if(style==2.){
      chord = .56*sin(a*1.33);
      echo = -.71*chord;
      bend *= .52;
    }
    float aa = clamp(fwidth(x),.012,.19);
    float d = abs(x-bend);
    float filament = min(abs(x-chord*spread),abs(x-echo*spread));
    float strand = (1.-smoothstep(.013,.031+aa,filament))*spread;
    float coreWide = .018 + .041*pow(1.-h,3.);
    float core = 1.-smoothstep(coreWide*.6,coreWide+aa,d);
    float plume = (1.-smoothstep(.0,.34,d))*exp2(-2.4*h);
    float crest = fract(t*.29-h*1.8);
    float charge = smoothstep(.22,.91,crest)*(1.-smoothstep(.91,.985,crest));
    float envelope = smoothstep(0.,.032,h)*(1.-smoothstep(.64,1.,h));
    float intensity = (style==3.?.47:.72)*core + .82*strand + .4*plume;
    vec3 ice = vec3(.2,.88,1.);
    vec3 rim = mix(vColor,ice,style==2.?.31:.18);
    vec3 strandTint = style==3.?vec3(.38,.96,.87):ice;
    rim = mix(rim,strandTint,.63*strand);
    col = mix(rim,vec3(1.16,1.12,.94),clamp(.64*core+.48*charge,0.,1.));
    alpha *= clamp(intensity*(.79+.53*charge),0.,1.)*envelope;
  } else if (mode >= 9.5 && mode < 10.5) {
    // Mode 10: Supply Cache / Drop-Pod — 4 inward diagonal drop-zone chevrons
    vec2 p = vUv * 2.0 - 1.0;
    float falling = vRadarParam.x;
    float seed = vRadarParam.y;
    vec2 q = abs(p);
    vec2 d45 = vec2(q.x + q.y, abs(q.x - q.y)) * 0.70710678;
    float bob = sin(uTime * (falling > 0.5 ? 8.5 : 3.2) + seed) * 0.055;
    float apex = 0.78 - bob;
    float chev = (1.0 - smoothstep(0.025, 0.055, abs((d45.x + d45.y * 0.95) - apex)))
      * (1.0 - smoothstep(0.18, 0.24, d45.y));

    float crossH = (1.0 - smoothstep(0.018, 0.036, abs(p.y))) * (1.0 - smoothstep(0.12, 0.16, abs(p.x)));
    float crossV = (1.0 - smoothstep(0.018, 0.036, abs(p.x))) * (1.0 - smoothstep(0.12, 0.16, abs(p.y)));
    float centerCross = max(crossH, crossV) * 0.75;
    float pad = exp(-length(p) * 3.8) * 0.16;

    float shape = clamp(chev * 0.95 + centerCross + pad, 0.0, 1.0);
    col = mix(col, vec3(0.96, 1.0, 0.92), centerCross * 0.55);
    alpha *= shape;
  } else if (mode >= 13.5 && mode < 14.5) {
    // Mode 14: Architectural / Industrial Corner Ticks (Scrap Fields, Tiered Yards & Ironbloom Thermal Frames)
    vec2 p = vUv * 2.0 - 1.0;
    vec2 q = abs(p);
    float style = vRadarParam.x;
    float detail = vRadarParam.y;
    if (style >= 1.5) {
      // Ironbloom Industrial Foundry Thermal Frames (footprint-hugging, crisp forged steel + molten ember vents)
      float boxD = max(q.x, q.y);
      float ang = atan(p.y, p.x) * 0.15915494 + 0.5;
      float edgeFade = 1.0 - smoothstep(0.955, 1.0, boxD);
      if (style < 1.85) {
        // Blast-Stack ambient under-slab ember bleed + recessed perimeter grate ticks
        float rimBand = exp(-abs(boxD - 0.88) * 14.0) * 0.52;
        float seam = (1.0 - smoothstep(0.008, 0.022, abs(boxD - 0.91))) * 0.65;
        float cornerStud = (1.0 - smoothstep(0.022, 0.052, length(q - vec2(0.91)))) * 0.85;
        float pulse = 0.78 + 0.22 * sin(uTime * 2.6 + detail * 6.2831853);
        float shape = clamp((rimBand + seam + cornerStud) * edgeFade * pulse, 0.0, 1.0);
        col = mix(col, vec3(1.0, 0.86, 0.44), clamp(cornerStud * 0.65 + seam * 0.35, 0.0, 0.85));
        alpha *= shape;
      } else if (style >= 3.1) {
        // Redline Overpressure outer vent wave: crisp outer corner pressure brackets + mid-edge exhaust ticks
        float ins = 0.92;
        float arm = 0.26;
        float th = 0.022;
        float bH = (1.0 - smoothstep(th - 0.008, th + 0.008, abs(q.y - ins)))
          * smoothstep(ins - arm - 0.012, ins - arm + 0.012, q.x)
          * (1.0 - smoothstep(ins + 0.012, ins + 0.026, q.x));
        float bV = (1.0 - smoothstep(th - 0.008, th + 0.008, abs(q.x - ins)))
          * smoothstep(ins - arm - 0.012, ins - arm + 0.012, q.y)
          * (1.0 - smoothstep(ins + 0.012, ins + 0.026, q.y));
        float chev = max(bH, bV);
        float midTickH = (1.0 - smoothstep(0.008, 0.020, abs(q.y - ins)))
          * (1.0 - smoothstep(0.10, 0.14, q.x)) * 0.72;
        float midTickV = (1.0 - smoothstep(0.008, 0.020, abs(q.x - ins)))
          * (1.0 - smoothstep(0.10, 0.14, q.y)) * 0.72;
        float glow = exp(-abs(boxD - ins) * 26.0) * 0.22;
        float shape = clamp((chev * 0.95 + max(midTickH, midTickV) + glow) * edgeFade, 0.0, 1.0);
        col = mix(col, vec3(1.0, 0.90, 0.52), clamp(chev * 0.55, 0.0, 0.75));
        alpha *= shape;
      } else {
        // Stoked (style ~ 2.0) or Redline Overpressure (style ~ 3.0) forged perimeter thermal rail
        bool redline = style >= 2.5;
        float ins = redline ? 0.91 : 0.90;
        float frameD = abs(boxD - ins);
        float rail = 1.0 - smoothstep(0.007, 0.019, frameD);
        float underBleed = exp(-frameD * (redline ? 20.0 : 26.0)) * (redline ? 0.36 : 0.24);

        // Forged 90-degree corner clamps hugging the concrete pad corners
        float arm = redline ? 0.25 : 0.21;
        float cThick = redline ? 0.028 : 0.024;
        float cH = (1.0 - smoothstep(cThick - 0.008, cThick + 0.008, abs(q.y - ins)))
          * smoothstep(ins - arm - 0.012, ins - arm + 0.012, q.x)
          * (1.0 - smoothstep(ins + 0.016, ins + 0.030, q.x));
        float cV = (1.0 - smoothstep(cThick - 0.008, cThick + 0.008, abs(q.x - ins)))
          * smoothstep(ins - arm - 0.012, ins - arm + 0.012, q.y)
          * (1.0 - smoothstep(ins + 0.016, ins + 0.030, q.y));
        float clamps = max(cH, cV);
        float cornerStud = 1.0 - smoothstep(0.024, 0.052, length(q - vec2(ins)));

        // Slotted industrial furnace grates along mid-edges
        float slotMaskH = (1.0 - smoothstep(0.008, 0.022, abs(q.y - (ins - 0.045))))
          * (1.0 - smoothstep(0.28, 0.32, q.x))
          * smoothstep(0.32, 0.52, abs(fract(p.x * 5.0) - 0.5) * 2.0);
        float slotMaskV = (1.0 - smoothstep(0.008, 0.022, abs(q.x - (ins - 0.045))))
          * (1.0 - smoothstep(0.28, 0.32, q.y))
          * smoothstep(0.32, 0.52, abs(fract(p.y * 5.0) - 0.5) * 2.0);
        float vents = max(slotMaskH, slotMaskV) * (redline ? 0.85 : 0.62);

        // Redline secondary inner thermal duct rail
        float innerRail = 0.0;
        if (redline) {
          float innerD = abs(boxD - 0.825);
          innerRail = (1.0 - smoothstep(0.006, 0.016, innerD)) * 0.68
            + exp(-innerD * 30.0) * 0.16;
        }

        // Travelling molten thermal surge gliding around the rectangular perimeter
        float surgePhase = (ang - fract(uTime * (redline ? 0.42 : 0.24) + detail)) * 6.2831853;
        float surgeWave = redline
          ? pow(max(0.0, 0.5 + 0.5 * cos(surgePhase * 2.0)), 6.0)
          : pow(max(0.0, 0.5 + 0.5 * cos(surgePhase)), 8.0);
        float surgeOnRail = surgeWave * (rail * 0.9 + clamps * 0.6 + exp(-frameD * 18.0) * 0.45);

        float shape = clamp(
          (rail * 0.72 + underBleed + clamps * 0.92 + cornerStud * 0.96 + vents + innerRail + surgeOnRail * 0.75) * edgeFade,
          0.0,
          1.0
        );
        vec3 hotCore = redline ? vec3(1.0, 0.96, 0.74) : vec3(1.0, 0.90, 0.52);
        col = mix(col, hotCore, clamp(cornerStud * 0.75 + surgeOnRail * 0.85 + clamps * 0.22, 0.0, 0.92));
        alpha *= shape;
      }
    } else {
      float inset = style >= 0.5 ? 0.88 : 0.82;
      float armLen = style >= 0.5 ? 0.24 : 0.26;
      float thick = style >= 0.5 ? 0.034 : 0.040;

      float hSeg = (1.0 - smoothstep(thick - 0.012, thick + 0.012, abs(q.y - inset)))
        * smoothstep(inset - armLen - 0.015, inset - armLen + 0.015, q.x)
        * (1.0 - smoothstep(inset + thick * 0.6, inset + thick * 1.2, q.x));
      float vSeg = (1.0 - smoothstep(thick - 0.012, thick + 0.012, abs(q.x - inset)))
        * smoothstep(inset - armLen - 0.015, inset - armLen + 0.015, q.y)
        * (1.0 - smoothstep(inset + thick * 0.6, inset + thick * 1.2, q.y));
      float outerBrackets = max(hSeg, vSeg);

      float innerBrackets = 0.0;
      if (style >= 0.5 && detail >= 0.65) {
        float ins2 = 0.74;
        float arm2 = 0.16;
        float h2 = (1.0 - smoothstep(0.014, 0.032, abs(q.y - ins2)))
          * smoothstep(ins2 - arm2, ins2 - arm2 + 0.02, q.x)
          * (1.0 - smoothstep(ins2 + 0.02, ins2 + 0.04, q.x));
        float v2 = (1.0 - smoothstep(0.014, 0.032, abs(q.x - ins2)))
          * smoothstep(ins2 - arm2, ins2 - arm2 + 0.02, q.y)
          * (1.0 - smoothstep(ins2 + 0.02, ins2 + 0.04, q.y));
        innerBrackets = max(h2, v2) * 0.72;
      } else if (style < 0.5) {
        float coreDot = (1.0 - smoothstep(0.05, 0.14, abs(p.x) + abs(p.y))) * 0.55;
        innerBrackets = coreDot;
      }

      float shape = clamp(outerBrackets + innerBrackets, 0.0, 1.0);
      alpha *= shape;
    }
  } else if (mode >= 14.5 && mode < 15.5) {
    // Mode 15: LEO Starshield Phased-Array SAR Ground Swath
    vec2 p = vUv * 2.0 - 1.0;
    vec2 q = abs(p);
    float edgeFade = clamp(vRadarParam.y, 0.0, 1.0);

    // Soft chamfered footprint mask (clean aerospace swath silhouette)
    float boxD = max(q.x, q.y);
    float bevelD = (q.x + q.y) * 0.538;
    float footprint = 1.0 - smoothstep(0.955, 1.0, max(boxD, bevelD));
    if (footprint < 0.005) discard;

    // Cross-track lateral taper so edges feather softly onto terrain
    float crossMask = 1.0 - smoothstep(0.76, 0.985, q.x);
    float alongMask = smoothstep(0.0, 0.12, vUv.y) * (1.0 - smoothstep(0.92, 1.0, vUv.y));

    // Ultra-subtle translucent atmospheric tint (never obscures terrain/units)
    float baseTint = (0.028 + 0.022 * (1.0 - q.x)) * crossMask * alongMask;

    // Primary leading SAR laser bar near front edge (vUv.y ~ 0.88) + exponential wake
    float leadY = 0.88;
    float distBehindLead = max(0.0, leadY - vUv.y);
    float distAheadLead = max(0.0, vUv.y - leadY);
    float leadCore = (1.0 - smoothstep(0.0, 0.018, abs(vUv.y - leadY))) * smoothstep(0.98, 0.80, q.x);
    float leadHalo = exp(-abs(vUv.y - leadY) * 28.0) * 0.42 * crossMask;
    float trailWake = (vUv.y <= leadY ? exp(-distBehindLead * 5.2) : exp(-distAheadLead * 22.0)) * 0.16 * crossMask * alongMask;

    // Secondary phased-array sub-sweep illuminating a delicate cell interference lattice only inside its wave
    float subPos = fract(uTime * 0.52);
    float subBand = exp(-abs(vUv.y - subPos) * 14.0) * smoothstep(0.03, 0.18, subPos) * (1.0 - smoothstep(0.84, 0.99, subPos));
    vec2 cellUv = vec2(p.x * 9.0, vUv.y * 12.0);
    vec2 cellF = abs(fract(cellUv) - 0.5);
    float hexLine = 1.0 - smoothstep(0.41, 0.47, max(cellF.x, cellF.y));
    float phasedArray = subBand * (0.35 + 0.65 * (1.0 - hexLine)) * 0.28 * crossMask;

    // Subtle aerospace corner L-brackets at the 4 swath corners
    float cIn = 0.92;
    float cArm = 0.17;
    float cThick = 0.014;
    float bH = (1.0 - smoothstep(cThick, cThick + 0.010, abs(q.y - cIn)))
      * smoothstep(cIn - cArm - 0.01, cIn - cArm + 0.01, q.x)
      * (1.0 - smoothstep(cIn + 0.008, cIn + 0.020, q.x));
    float bV = (1.0 - smoothstep(cThick, cThick + 0.010, abs(q.x - cIn)))
      * smoothstep(cIn - cArm - 0.01, cIn - cArm + 0.01, q.y)
      * (1.0 - smoothstep(cIn + 0.008, cIn + 0.020, q.y));
    float brackets = max(bH, bV) * 0.88;

    // Delicate cross-track ruler ticks along left & right margins
    float tickPhase = abs(fract(vUv.y * 14.0) - 0.5);
    float sideTicks = (1.0 - smoothstep(0.06, 0.13, tickPhase))
      * smoothstep(0.875, 0.89, q.x) * (1.0 - smoothstep(0.92, 0.935, q.x))
      * smoothstep(0.14, 0.22, q.y) * (1.0 - smoothstep(0.82, 0.90, q.y)) * 0.52;

    // Faint dashed orbital ground-track spine + crisp center nadir lock diamond
    float spineDash = smoothstep(0.32, 0.48, fract(vUv.y * 10.0));
    float spine = (1.0 - smoothstep(0.003, 0.009, q.x)) * spineDash * alongMask * 0.24;
    float manh = q.x + q.y;
    float nadirDiamond = (1.0 - smoothstep(0.048, 0.062, manh)) * smoothstep(0.026, 0.038, manh) * 0.72;
    float nadirCore = (1.0 - smoothstep(0.010, 0.020, length(p))) * 0.85;

    float swathShape = clamp(
      baseTint + trailWake + leadHalo + phasedArray
      + leadCore * 0.96 + brackets + sideTicks + spine + nadirDiamond + nadirCore,
      0.0, 0.96
    );
    vec3 iceWhite = vec3(0.86, 0.99, 1.0);
    vec3 skyCyan = mix(vColor, vec3(0.32, 0.88, 1.0), 0.35);
    col = mix(
      skyCyan,
      iceWhite,
      clamp(leadCore * 0.92 + nadirCore * 0.9 + brackets * 0.38 + phasedArray * 0.55, 0.0, 1.0)
    ) * (1.0 + emissive * 0.28 + leadCore * 0.42);
    alpha *= swathShape * footprint * edgeFade;
  } else if (mode >= 15.5 && mode < 16.5) {
    // Mode 16: Orbital Downlink Atmospheric Beam Curtain (from space to ground scan bar)
    float horizEnv = smoothstep(0.0, 0.18, vUv.x) * (1.0 - smoothstep(0.82, 1.0, vUv.x));
    float vertEnv = smoothstep(0.0, 0.07, vUv.y) * pow(max(1e-5, 1.0 - vUv.y), 1.45);
    float f1Base = 0.5 + 0.5 * sin(vUv.x * 22.0 + uTime * 1.3);
    float f1Sq = f1Base * f1Base;
    float fil1 = f1Sq * f1Sq;
    float f2Base = 0.5 + 0.5 * sin(vUv.x * 37.0 - uTime * 1.9 + 1.4);
    float f2Sq = f2Base * f2Base;
    float fil2 = f2Sq * f2Sq * f2Base;
    float curtain = horizEnv * vertEnv * (0.28 + 0.52 * fil1 + 0.38 * fil2);
    col = mix(vColor, vec3(0.84, 0.98, 1.0), clamp(fil1 * 0.45 + (1.0 - vUv.y) * 0.35, 0.0, 1.0)) * (1.0 + emissive * 0.35);
    alpha *= curtain;
  } else if (mode >= 35.5 && mode < 36.5) {
    // Mode 36: Ethereal Bio-Pheromone Mist & Swirling Mycelial Tendrils (replaces flat ground rings)
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    if (r > 1.0) discard;
    float ang = atan(p.y, p.x);
    float style = vRadarParam.x;
    float seed = vRadarParam.y;
    float t = uTime;

    // Organic radial warp so the silhouette breathes like drifting vapor rather than a geometric circle
    float warp = 0.085 * sin(ang * 3.0 + t * 1.15 + seed) + 0.055 * cos(ang * 5.0 - t * 1.65 + seed * 1.7);
    float rw = r + warp;

    // 3 primary spiraling ethereal tendrils + 5 counter-drifting gossamer filaments
    float sp1 = 0.5 + 0.5 * sin(ang * 3.0 - t * 1.55 + rw * 6.8 + seed);
    float sp2 = 0.5 + 0.5 * sin(ang * 5.0 + t * 1.05 - rw * 8.2 - seed * 1.3);
    float sp1Sq = sp1 * sp1;
    float tendril1 = sp1Sq * sp1Sq * sp1;
    float sp2Sq = sp2 * sp2;
    float tendril2 = sp2Sq * sp2Sq;

    // Feathered ringless band + wispy interior mist
    float bandEnv = smoothstep(0.18, 0.50, rw) * (1.0 - smoothstep(0.64, 0.98, rw));
    float outerWisp = smoothstep(0.42, 0.72, rw) * (1.0 - smoothstep(0.76, 1.0, rw));
    float vapor = exp(-rw * rw * 2.9) * (0.14 + 0.14 * sp1) * (1.0 - smoothstep(0.72, 0.98, rw));

    // Drifting bioluminescent spore motes riding the spiral arms
    float moteWave = 0.5 + 0.5 * sin(ang * 6.0 - t * 2.3 + seed * 2.1);
    float moteBand = exp(-pow((rw - (0.58 + 0.10 * sin(t * 1.8 + ang * 2.0 + seed))) * 7.5, 2.0));
    float motes = pow(moteWave, 10.0) * moteBand * 0.95;

    float filaments = (tendril1 * 0.62 + tendril2 * 0.32) * bandEnv + tendril1 * 0.28 * outerWisp;
    float shape = clamp(vapor + filaments + motes, 0.0, 0.96);

    // Iridescent spectral tint: shifts from deep orchid/acid base toward pale opalescent violet or bio-mint
    vec3 highlightCol = style >= 1.5 ? vec3(0.78, 1.0, 0.76) : vec3(0.95, 0.84, 1.0);
    vec3 accentCol = style >= 1.5 ? vec3(0.86, 0.52, 1.0) : vec3(0.62, 1.0, 0.78);
    vec3 blended = mix(vColor, accentCol, clamp(tendril2 * 0.45, 0.0, 0.55));
    col = mix(blended, highlightCol, clamp(motes * 0.85 + tendril1 * 0.34, 0.0, 0.88))
      * (1.0 + emissive * 0.48 + motes * 0.38);
    alpha *= shape;
  } else if (mode >= 36.5 && mode < 37.5) {
    // Mode 37: selection ring (render/selectionMark.ts). Bright paint between two dark edges stands out on
    // grass, sand, snow and asphalt alike. The strokes never get thinner than a pixel or so when zoomed out.
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    float px = length(p * gPx) / max(r, 1e-3);
    float d = abs(r - 0.8);
    float line = max(0.065, px * 1.1);
    float edge = line + max(0.05, px);
    float paint = 1.0 - smoothstep(line - px * 0.5, line + px * 0.5, d);
    float ink = 1.0 - smoothstep(edge - px * 0.5, edge + px * 0.5, d);
    float fill = 0.17 * (1.0 - smoothstep(0.78, 0.82, r));
    col = mix(mix(col, FX_INK, ink), col, paint);
    alpha *= max(fill, ink * mix(0.72, 1.0, paint));
  } else if (mode >= 17.5) {
    // Modes 18+: per-type site marking painted on the ground (see render/siteMarkings.ts).
    // paramZ = layer * 2 + emphasis (layer 0 paint, 1 owner inlay, 2 capture bar); paramY = variant or progress.
    vec2 p = vUv * 2.0 - 1.0;
    int kind = int(floor(mode - 17.5));
    float layer = floor(vRadarParam.y * 0.5 + 0.001);
    float emph = clamp(vRadarParam.y - layer * 2.0, 0.0, 1.0);
    float edgeFade = 1.0 - smoothstep(0.94, 1.0, max(abs(p.x), abs(p.y)));
    float shape = 0.0;
    if (layer < 0.5) {
      shape = siteMarkingPaint(kind, p, vRadarParam.x);
      // Hard flecks of worn enamel over a contact-darkened edge.
      float fleck = mkHash(floor(p*34.) + float(kind)*3.17);
      float wear = .42+.58*smoothstep(.12,.88,fleck);
      shape *= wear * (.36+.61*emph);
      col = mix(vColor*.62,col,.32+.54*emph);
    } else if (layer < 1.5) {
      // Slim, split ownership lights sit on the access side of the site.
      vec2 rail = vec2(p.x,abs(p.y));
      shape = mkRun(rail,vec2(.81,.034),vec2(.81,.27),.029);
      shape = max(shape,mkRun(rail,vec2(.81,.33),vec2(.81,.38),.018));
    } else {
      // Capture bar along the near edge: filled part solid, the rest a faint track
      float prog = clamp(vRadarParam.x, 0.0, 1.0);
      float bar = mkLine(mkSeg(p, vec2(-0.7, -0.92), vec2(0.7, -0.92)), 0.03);
      float filled = 1.0 - step(-0.7 + 1.4 * prog, p.x);
      shape = bar * mix(0.22, 1.0, filled);
    }
    alpha *= shape * edgeFade;
  } else if (mode >= 16.5 && mode < 17.5) {
    // Mode 17: Ethereal Shimmering Nanite Repair Cone (vUv.y = 0 drone emitter -> 1 hull weld target)
    float crossDist = abs(vUv.x - 0.5) * 2.0;
    float radial = exp(-crossDist * crossDist * 2.1) * (1.0 - smoothstep(0.78, 1.0, crossDist));
    float endFade = smoothstep(0.0, 0.08, vUv.y) * (1.0 - smoothstep(0.88, 1.0, vUv.y));
    float wavePhase = vRadarParam.x * 6.2831853;
    float naniteWave1 = 0.5 + 0.5 * sin(vUv.y * 22.0 - uTime * 10.5 + wavePhase);
    float naniteWave2 = 0.5 + 0.5 * sin(vUv.y * 37.0 - uTime * 16.0 - wavePhase * 1.7 + crossDist * 5.0);
    float nw2Sq = naniteWave2 * naniteWave2;
    float shimmer = 0.48 + 0.38 * (naniteWave1 * naniteWave1) + 0.28 * (nw2Sq * naniteWave2);
    float filament = exp(-crossDist * crossDist * 7.5) * (0.55 + 0.45 * naniteWave1);
    vec3 spectralIce = vec3(0.84, 1.0, 0.97);
    col = mix(vColor, spectralIce, clamp(filament * 0.8 + 0.16, 0.0, 1.0)) * (1.0 + emissive * 0.55 + filament * 0.45);
    alpha *= clamp((radial * shimmer * 0.9 + filament * 0.65) * endFade, 0.0, 0.95);
  }

  if (alpha < 0.01) discard;
  // Fire, tracers, beams and lightning are light. Smoke, bars, marks and selection stay paint, and so do the soft
  // halos (1 and 77): they lie over units, which must not drown in them.
  bool hot = (mode > 39.5 && mode < 49.5) || (mode > 59.5 && mode < 76.5) || mode > 79.5;
  bool warm = (mode > 5.5 && mode < 6.5) || (mode > 7.5 && mode < 9.5) || (mode > 15.5 && mode < 17.5);
  col = onScreen(col, hot ? 1.0 : warm ? 0.7 : 0.0);
  outColor = vec4(col, clamp(alpha, 0.0, 1.0));
}

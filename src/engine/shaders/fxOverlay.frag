#version 300 es
precision highp float;

in vec2 vUv;
in vec3 vColor;
in vec3 vFlags;
in float vLinearDepth;
in float vSkipDepth;
in vec2 vRadarParam;

uniform sampler2D uDepthTex;
uniform vec2 uResolution;
uniform vec3 uInkColor;
uniform float uTime;
uniform float uHdrEnabled;
uniform float uHdrP3;

out vec4 outColor;

const mat3 SRGB_TO_P3 = mat3(
  0.8224621, 0.0331941, 0.0170827,
  0.1775380, 0.9668058, 0.0723974,
  0.0000000, 0.0000000, 0.9105199
);

vec3 srgbToLinear(vec3 c) {
  return pow(max(c, vec3(0.0)), vec3(2.2));
}

void main() {
  if (vSkipDepth < 0.5) {
    vec2 screenUv = gl_FragCoord.xy / uResolution;
    float sceneDepth = texture(uDepthTex, screenUv).z;
    if (vLinearDepth > sceneDepth + 0.0045) {
      discard;
    }
  }

  float emissive = vFlags.x;
  float alpha = vFlags.y;
  float mode = vFlags.z;
  vec3 col = vColor * (1.0 + emissive * 0.65);

  if (mode > 0.5 && mode < 1.5) {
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
    // Mode 3: sharp ring / ripple / target reticle
    float d = length(vUv - vec2(0.5)) * 2.0;
    float ring = smoothstep(0.68, 0.78, d) * (1.0 - smoothstep(0.90, 1.0, d));
    alpha *= ring;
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
    // Mode 7: military sci-fi tactical phosphor radar disc
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    if (r > 1.0) discard;

    float ang = atan(p.y, p.x); // 0=+X (East), +PI/2=+Z (South), increasing rotates clockwise
    float sweepSpeed = max(0.2, vRadarParam.x);
    float sweepAngle = uTime * sweepSpeed + vRadarParam.y;
    float delta = mod(sweepAngle - ang, 6.2831853);

    // Subtle phosphor disc scope tint + polar scanline shimmer
    float baseFill = (0.065 + 0.035 * (1.0 - r)) * (1.0 - smoothstep(0.95, 1.0, r));
    float scanline = 0.92 + 0.08 * sin(r * 92.0 - uTime * 3.2);

    // True single-radius rotating scan beam (0 -> R) + ~72 deg exponential phosphor afterglow wedge
    float beamWidth = mix(0.055, 0.017, clamp(r, 0.0, 1.0));
    float rayDist = min(delta, 6.2831853 - delta);
    float leadingRay = (1.0 - smoothstep(0.0, beamWidth, rayDist))
      * smoothstep(0.035, 0.075, r)
      * (1.0 - smoothstep(0.955, 0.985, r));
    float wedgeMask = exp(-delta * 3.15)
      * (1.0 - smoothstep(1.12, 1.30, delta))
      * smoothstep(0.035, 0.085, r)
      * (1.0 - smoothstep(0.952, 0.982, r));

    // Concentric range rings at r = 0.33, 0.66 (dashed) and 0.96 (solid outer perimeter)
    float outerRing = smoothstep(0.944, 0.955, r) * (1.0 - smoothstep(0.968, 0.982, r));
    float midDash = mix(0.28, 1.0, smoothstep(0.22, 0.32, fract(ang * 16.0 / 6.2831853)));
    float midRing = smoothstep(0.649, 0.656, r) * (1.0 - smoothstep(0.666, 0.674, r)) * midDash;
    float innerDash = mix(0.25, 1.0, smoothstep(0.24, 0.34, fract(ang * 8.0 / 6.2831853)));
    float innerRing = smoothstep(0.319, 0.326, r) * (1.0 - smoothstep(0.336, 0.344, r)) * innerDash;

    // Compass perimeter degree ticks (15 deg short ticks + 45 deg tall cardinal/intercardinal ticks)
    float tick15Phase = abs(fract(ang * 24.0 / 6.2831853 + 0.5) - 0.5);
    float tick15 = (1.0 - smoothstep(0.04, 0.085, tick15Phase))
      * smoothstep(0.912, 0.920, r) * (1.0 - smoothstep(0.958, 0.966, r));
    float tick45Phase = abs(fract(ang * 8.0 / 6.2831853 + 0.5) - 0.5);
    float tick45 = (1.0 - smoothstep(0.024, 0.052, tick45Phase))
      * smoothstep(0.865, 0.876, r) * (1.0 - smoothstep(0.962, 0.974, r));
    float ticks = max(tick15 * 0.65, tick45);

    // Ultra-thin tactical crosshair (+) with center aperture gap + center lock diamond & dot
    float crossX = (1.0 - smoothstep(0.0035, 0.010, abs(p.y)))
      * smoothstep(0.085, 0.11, abs(p.x)) * (1.0 - smoothstep(0.935, 0.96, r));
    float crossY = (1.0 - smoothstep(0.0035, 0.010, abs(p.x)))
      * smoothstep(0.085, 0.11, abs(p.y)) * (1.0 - smoothstep(0.935, 0.96, r));
    float crosshair = max(crossX, crossY) * 0.36;
    float manh = abs(p.x) + abs(p.y);
    float centerDiamond = (1.0 - smoothstep(0.044, 0.056, manh)) * smoothstep(0.025, 0.036, manh);
    float centerDot = 1.0 - smoothstep(0.012, 0.022, r);

    // Gentle expanding sonar ping wave
    float pingR = fract(uTime * 0.36 + vRadarParam.y * 0.15915);
    float pingRing = smoothstep(pingR - 0.026, pingR - 0.005, r)
      * (1.0 - smoothstep(pingR + 0.004, pingR + 0.022, r))
      * (1.0 - pingR) * 0.52;

    float lines = clamp(
      outerRing * 0.95 + midRing * 0.58 + innerRing * 0.52 + ticks * 0.88
      + crosshair + centerDiamond * 0.85 + centerDot + pingRing,
      0.0, 1.0
    );
    float phosphorBoost = 1.0 + wedgeMask * 0.68;
    float discAlpha = clamp(baseFill + wedgeMask * 0.48 + lines * 0.82 * phosphorBoost + leadingRay * 0.98, 0.0, 0.98);
    vec3 phosphorWhite = vec3(0.84, 0.99, 1.0);
    vec3 radarCol = mix(
      vColor * 0.88,
      phosphorWhite,
      clamp(leadingRay * 0.92 + centerDot * 0.85 + outerRing * 0.32 + wedgeMask * 0.34, 0.0, 1.0)
    );
    col = radarCol * scanline * (1.0 + emissive * 0.35 + leadingRay * 0.45);
    alpha *= discAlpha;
  } else if (mode >= 7.5 && mode < 8.5) {
    // Mode 8: Salvage Relay — 4 industrial corner capture brackets (L-chevrons, no circle)
    vec2 p = vUv * 2.0 - 1.0;
    vec2 q = abs(p);
    float prog = clamp(vRadarParam.x, 0.0, 1.0);
    float owned = vRadarParam.y;
    float pulse = sin(uTime * 3.2) * (owned > 0.5 ? 0.012 : 0.032);
    float inset = mix(0.84, 0.77, prog) + pulse;
    float armLen = 0.34;
    float thick = 0.048;

    float hSeg = (1.0 - smoothstep(thick - 0.015, thick + 0.015, abs(q.y - inset)))
      * smoothstep(inset - armLen - 0.02, inset - armLen + 0.02, q.x)
      * (1.0 - smoothstep(inset + thick * 0.7, inset + thick * 1.4, q.x));
    float vSeg = (1.0 - smoothstep(thick - 0.015, thick + 0.015, abs(q.x - inset)))
      * smoothstep(inset - armLen - 0.02, inset - armLen + 0.02, q.y)
      * (1.0 - smoothstep(inset + thick * 0.7, inset + thick * 1.4, q.y));
    float brackets = clamp(max(hSeg, vSeg), 0.0, 1.0);

    // Corner inner anchor studs
    float cornerDist = length(q - vec2(inset - 0.09, inset - 0.09));
    float cornerDots = 1.0 - smoothstep(0.032, 0.056, cornerDist);

    // Capture progress inner square perimeter bar (clockwise fill while contesting/capturing)
    float progBar = 0.0;
    if (prog > 0.005 && owned < 0.5) {
      float sq = max(q.x, q.y);
      float barBand = (1.0 - smoothstep(0.018, 0.036, abs(sq - 0.56)));
      float angFrac = fract((atan(p.y, p.x) + 3.14159265) / 6.2831853);
      float barSweep = step(angFrac, prog);
      progBar = barBand * barSweep * 0.85;
    }

    float padGlow = exp(-max(0.0, max(q.x, q.y) - (inset - 0.14)) * 9.0) * 0.12;
    float shape = clamp(brackets * 0.96 + cornerDots * 0.9 + progBar + padGlow, 0.0, 1.0);
    col = mix(col, vec3(1.0, 0.98, 0.86), clamp(cornerDots * 0.55 + progBar * 0.35, 0.0, 0.8));
    alpha *= shape;
  } else if (mode >= 8.5 && mode < 9.5) {
    // Mode 9: Singularity Relic — rotating diamond energy sigil & counter-rotating crystal frame
    vec2 p = vUv * 2.0 - 1.0;
    float carried = vRadarParam.x;
    float seed = vRadarParam.y;
    float rot1 = uTime * (carried > 0.5 ? 1.55 : 0.72) + seed;
    float c1 = cos(rot1), s1 = sin(rot1);
    vec2 p1 = vec2(p.x * c1 - p.y * s1, p.x * s1 + p.y * c1);
    float d1 = abs(p1.x) + abs(p1.y);
    float outerDiamond = (1.0 - smoothstep(0.022, 0.052, abs(d1 - 0.78))) * 0.95;

    // 4 crystal tip flares at diamond vertices
    float tipDist = min(
      min(length(p1 - vec2(0.78, 0.0)), length(p1 - vec2(-0.78, 0.0))),
      min(length(p1 - vec2(0.0, 0.78)), length(p1 - vec2(0.0, -0.78)))
    );
    float tips = 1.0 - smoothstep(0.035, 0.11, tipDist);

    // Counter-rotating inner crystal rhombus
    float rot2 = -uTime * 1.05 + 0.785398 + seed * 0.5;
    float c2 = cos(rot2), s2 = sin(rot2);
    vec2 p2 = vec2(p.x * c2 - p.y * s2, p.x * s2 + p.y * c2);
    float d2 = abs(p2.x) + abs(p2.y);
    float innerDiamond = (1.0 - smoothstep(0.018, 0.044, abs(d2 - 0.48))) * 0.82;

    float coreGlow = exp(-d1 * 3.8) * 0.24;
    float shape = clamp(outerDiamond + innerDiamond + tips * 0.92 + coreGlow, 0.0, 1.0);
    col = mix(col, vec3(0.86, 0.99, 1.0), clamp(tips * 0.65 + innerDiamond * 0.35, 0.0, 0.85));
    alpha *= shape;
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
  } else if (mode >= 10.5 && mode < 11.5) {
    // Mode 11: Guarded Corporate Vault — armored hexagonal security perimeter
    vec2 p = vUv * 2.0 - 1.0;
    float locked = vRadarParam.x;
    float seed = vRadarParam.y;
    float rot = uTime * (locked > 0.5 ? 0.22 : 0.48) + seed;
    float cr = cos(rot), sr = sin(rot);
    vec2 rp = vec2(p.x * cr - p.y * sr, p.x * sr + p.y * cr);
    vec2 q = abs(rp);
    float hexD = max(q.x * 0.8660254 + q.y * 0.5, q.y);

    float ang = atan(rp.y, rp.x);
    float sec6 = fract(ang * 3.0 / 3.14159265 + 0.5);
    float shape = 0.0;
    if (locked > 0.5) {
      float segMask = smoothstep(0.08, 0.14, abs(sec6 - 0.5));
      float outerWall = (1.0 - smoothstep(0.022, 0.052, abs(hexD - 0.79))) * segMask;
      float innerWall = (1.0 - smoothstep(0.015, 0.036, abs(hexD - 0.63))) * (0.45 + 0.55 * segMask);
      float scan = 0.5 + 0.5 * sin((rp.x + rp.y) * 18.0 - uTime * 4.5);
      float fill = (1.0 - smoothstep(0.62, 0.78, hexD)) * (0.08 + 0.10 * scan);
      shape = clamp(outerWall * 0.98 + innerWall * 0.72 + fill, 0.0, 1.0);
    } else {
      float openCorner = 1.0 - smoothstep(0.16, 0.22, abs(sec6 - 0.5));
      float hexEdges = (1.0 - smoothstep(0.022, 0.052, abs(hexD - 0.76))) * openCorner;
      float innerPulse = (1.0 - smoothstep(0.016, 0.038, abs(hexD - 0.52))) * (0.55 + 0.35 * sin(uTime * 4.0));
      shape = clamp(hexEdges + innerPulse * 0.68, 0.0, 1.0);
    }
    col = mix(col, vec3(1.0, 0.94, 0.82), clamp(shape * 0.25, 0.0, 0.4));
    alpha *= shape;
  } else if (mode >= 11.5 && mode < 12.5) {
    // Mode 12: Tech Landmark — rotating 3-node holographic triad
    vec2 p = vUv * 2.0 - 1.0;
    float owned = vRadarParam.x;
    float seed = vRadarParam.y;
    float rot = uTime * (owned > 0.5 ? 0.55 : 0.34) + seed;
    float cr = cos(rot), sr = sin(rot);
    vec2 rp = vec2(p.x * cr - p.y * sr, p.x * sr + p.y * cr);

    // Equilateral triangle SDF around origin (height = 1.247, circumradius = 0.831)
    const float k = 1.7320508;
    vec2 tp = rp;
    tp.x = abs(tp.x) - 0.72;
    tp.y = tp.y + 0.4157;
    if (tp.x + k * tp.y > 0.0) tp = vec2(tp.x - k * tp.y, -k * tp.x - tp.y) * 0.5;
    tp.x -= clamp(tp.x, -1.44, 0.0);
    float triDist = -length(tp) * sign(tp.y);
    float outerTri = 1.0 - smoothstep(0.020, 0.048, abs(triDist));

    // Inverted inner triad edge trace
    vec2 ip = -rp * 1.9;
    ip.x = abs(ip.x) - 0.72;
    ip.y = ip.y + 0.4157;
    if (ip.x + k * ip.y > 0.0) ip = vec2(ip.x - k * ip.y, -k * ip.x - ip.y) * 0.5;
    ip.x -= clamp(ip.x, -1.44, 0.0);
    float innerTriDist = (-length(ip) * sign(ip.y)) / 1.9;
    float innerTri = (1.0 - smoothstep(0.015, 0.036, abs(innerTriDist))) * 0.62;

    // 3 vertex node beacons
    float nodeD = min(
      length(rp - vec2(0.0, 0.831)),
      min(length(rp - vec2(0.72, -0.4157)), length(rp - vec2(-0.72, -0.4157)))
    );
    float nodes = 1.0 - smoothstep(0.042, 0.115, nodeD);
    float core = exp(-length(rp) * 4.2) * 0.16;

    float shape = clamp(outerTri * 0.94 + innerTri + nodes * 0.96 + core, 0.0, 1.0);
    col = mix(col, vec3(0.84, 0.99, 1.0), clamp(nodes * 0.62 + outerTri * 0.2, 0.0, 0.8));
    alpha *= shape;
  } else if (mode >= 12.5 && mode < 13.5) {
    // Mode 13: Sacred Resonator — 8-point celestial monolith star rune
    vec2 p = vUv * 2.0 - 1.0;
    float owned = vRadarParam.x;
    float seed = vRadarParam.y;
    float rot1 = uTime * (owned > 0.5 ? 0.48 : 0.25) + seed;
    float c1 = cos(rot1), s1 = sin(rot1);
    vec2 p1 = vec2(p.x * c1 - p.y * s1, p.x * s1 + p.y * c1);
    float star1 = pow(max(abs(p1.x), 0.0005), 0.68) + pow(max(abs(p1.y), 0.0005), 0.68);
    float rune1 = 1.0 - smoothstep(0.022, 0.056, abs(star1 - 0.84));

    float rot2 = -uTime * 0.34 + 0.785398 + seed;
    float c2 = cos(rot2), s2 = sin(rot2);
    vec2 p2 = vec2(p.x * c2 - p.y * s2, p.x * s2 + p.y * c2);
    float star2 = pow(max(abs(p2.x), 0.0005), 0.68) + pow(max(abs(p2.y), 0.0005), 0.68);
    float rune2 = (1.0 - smoothstep(0.018, 0.046, abs(star2 - 0.64))) * 0.78;

    float coreGlow = exp(-length(p) * 3.4) * 0.26;
    float shape = clamp(rune1 * 0.96 + rune2 + coreGlow, 0.0, 1.0);
    col = mix(col, vec3(1.0, 0.98, 0.90), clamp(coreGlow * 1.4 + rune1 * 0.3, 0.0, 0.8));
    alpha *= shape;
  } else if (mode >= 13.5 && mode < 14.5) {
    // Mode 14: Architectural / Industrial Corner Ticks (Scrap Fields & Tiered Yards)
    vec2 p = vUv * 2.0 - 1.0;
    vec2 q = abs(p);
    float style = vRadarParam.x;
    float detail = vRadarParam.y;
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
  } else if (mode >= 14.5 && mode < 15.5) {
    // Mode 15: LEO Starlink Phased-Array SAR Ground Swath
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
    float vertEnv = smoothstep(0.0, 0.07, vUv.y) * pow(max(0.0, 1.0 - vUv.y), 1.45);
    float f1Base = 0.5 + 0.5 * sin(vUv.x * 22.0 + uTime * 1.3);
    float f1Sq = f1Base * f1Base;
    float fil1 = f1Sq * f1Sq;
    float f2Base = 0.5 + 0.5 * sin(vUv.x * 37.0 - uTime * 1.9 + 1.4);
    float f2Sq = f2Base * f2Base;
    float fil2 = f2Sq * f2Sq * f2Base;
    float curtain = horizEnv * vertEnv * (0.28 + 0.52 * fil1 + 0.38 * fil2);
    col = mix(vColor, vec3(0.84, 0.98, 1.0), clamp(fil1 * 0.45 + (1.0 - vUv.y) * 0.35, 0.0, 1.0)) * (1.0 + emissive * 0.35);
    alpha *= curtain;
  } else if (mode >= 16.5) {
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
  if (uHdrEnabled > 0.5) {
    col = srgbToLinear(max(col, vec3(0.0)));
    if (uHdrP3 > 0.5) {
      col = max(vec3(0.0), SRGB_TO_P3 * col);
    }
  }
  outColor = vec4(col, clamp(alpha, 0.0, 1.0));
}

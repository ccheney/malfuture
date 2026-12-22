// Shared palette for fire, smoke and energy. The transitions are sized in
// screen pixels, keeping the ink fine even on a close-up or a high-DPI display.
const vec3 FX_INK = vec3(0.045, 0.033, 0.062);
const vec3 FX_WHITE = vec3(1.13, 1.06, 0.83);
const vec3 FX_SOOT = vec3(0.19, 0.19, 0.25);

// Size of one screen pixel in [-1, 1] card units. Each main() sets it before its first branch:
// Metal has crashed on screen derivatives taken inside the per-mode branches.
vec2 gPx = vec2(0.02);

vec3 celSoot(float light, float w) {
  vec3 soot = mix(vec3(0.075,0.075,0.118), vec3(0.18,0.19,0.25), smoothstep(0.31-w,0.31+w,light));
  return mix(soot, vec3(0.34,0.36,0.43), smoothstep(0.62-w,0.62+w,light));
}

// Three flat planes of smoke around one mid tone.
vec3 celSmoke(vec3 mid, float light, float w) {
  vec3 tone = mix(mid*0.46, mid, smoothstep(0.3-w,0.3+w,light));
  return mix(tone, mid*1.5+0.05, smoothstep(0.61-w,0.61+w,light));
}

vec3 celFlame(vec3 tint, float heat, float v, vec3 soot) {
  vec3 flame = mix(tint*tint*0.77, tint, smoothstep(0.11-v,0.11+v,heat));
  flame = mix(flame, sqrt(tint) + vec3(0.08,0.19,0.01), smoothstep(0.34-v,0.34+v,heat));
  flame = mix(flame, FX_WHITE, smoothstep(0.67-v,0.67+v,heat));
  return mix(soot, flame, smoothstep(-0.015-v,0.005+v,heat));
}

// d runs from zero along a light source to one at its edge, and grows by `slope` per pixel.
// Thin, distant streaks retain a luminous centre when the contour would be subpixel.
void celStroke(float d, float slope, vec3 hot, inout vec3 col, inout float alpha) {
  float w = clamp(slope*0.55,0.026,0.68);
  float core = 1.0-smoothstep(0.36-w,0.36+w,d);
  float band = 1.0-smoothstep(0.81-w,0.81+w,d);
  float edge = 1.0-smoothstep(1.0-w,1.0+w,d);
  float ink = (edge-band)*(1.0-smoothstep(0.14,0.53,w));
  col = mix(mix(col,hot,core),FX_INK,ink);
  alpha *= min(1.0,edge+0.07/(1.0+d*d*0.42));
}

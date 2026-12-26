// How light becomes a picture. Paint is drawn in display colours, and lamps, fire and glow are light on top of it.
// The curve between them is the ACES 2.0 tone scale: a soft toe, and a long shoulder that never quite reaches the top.

// Linear Rec.709 (sRGB) -> Linear Display P3 (D65)
const mat3 SRGB_TO_P3 = mat3(
  0.8224621, 0.0331941, 0.0170827,
  0.1775380, 0.9668058, 0.0723974,
  0.0000000, 0.0000000, 0.9105199
);

// The curve for a screen that tops out at paper white: scale and midpoint, from filmStock(1) in filmCurve.ts.
const vec2 PAPER_STOCK = vec2(1.0471, 0.9198);

// sRGB decode, carried on in a straight line above paper white.
vec3 srgbToLinear(vec3 c) {
  vec3 x = clamp(c, vec3(0.0), vec3(1.0));
  vec3 lo = x / 12.92;
  vec3 hi = pow(max((x + 0.055) / 1.055, vec3(1e-5)), vec3(2.4));
  return mix(lo, hi, step(vec3(0.04045), x)) + max(c - vec3(1.0), vec3(0.0)) * 2.275;
}

vec3 linearToSrgb(vec3 c) {
  vec3 x = max(c, vec3(0.0));
  return mix(x * 12.92, 1.055 * pow(max(x, vec3(1e-5)), vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), x));
}

// Scene light in, screen light out.
vec3 film(vec3 light, vec2 stock) {
  vec3 f = stock.x * pow(max(light / (light + stock.y), vec3(1e-6)), vec3(1.15));
  return f * f / (f + 0.04);
}

// The scene light that PAPER_STOCK prints as this colour.
vec3 unfilm(vec3 shown) {
  vec3 f = 0.5 * (shown + sqrt(shown * (shown + 0.16)));
  vec3 r = pow(f / PAPER_STOCK.x, vec3(1.0 / 1.15));
  return PAPER_STOCK.y * r / (1.0 - r);
}

// Glow is painted like any other colour. As light it grows with the square, so twice the paint is four times as bright.
vec3 glowLight(vec3 glow) {
  return 3.2 * glow * glow;
}

// Light added on top of finished paint. Paint without light on it comes out exactly as it went in,
// and one light on another settles toward the top of the screen's range instead of clipping.
vec3 lightOverPaint(vec3 paint, vec3 light, vec2 stock) {
  // The curve fills the weaker channels as light gets brighter. Hold them back, so red neon stays red.
  light = max(light - (max(light.r, max(light.g, light.b)) - light) * 0.038, vec3(0.0));
  vec3 under = unfilm(min(paint, vec3(0.85)));
  return paint + film(under + light, stock) - film(under, stock);
}

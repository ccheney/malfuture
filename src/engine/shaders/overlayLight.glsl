// Effects, shields and outlines are drawn straight onto the finished picture, so each of them meets the screen here.
// On an HDR screen fire, beams and sparks go above paper white. `shine` says how much of a light this drawing is,
// and 0 keeps marks, bars and outlines at the brightness of paint.
vec3 onScreen(vec3 col, float shine) {
  if (uHdrEnabled < 0.5) return col;
  vec3 light = srgbToLinear(max(col, vec3(0.0)));
  float top = max(col.r, max(col.g, col.b));
  float hue = (top - min(col.r, min(col.g, col.b))) / max(top, 1e-3);
  // Pale smoke and steam are lit, not burning. Only strong colour, or white painted past the paper, is hot.
  float heat = smoothstep(0.72, 1.05, top) * max(smoothstep(0.25, 0.60, hue), smoothstep(1.0, 1.10, top));
  light *= 1.0 + (uHdrEnabled - 1.0) * 0.4 * shine * heat;
  // Stop below the top of the screen with every channel in step. Clipping would turn a green flash white.
  float most = mix(1.0, uHdrEnabled, 0.55 * shine);
  light *= min(1.0, most / max(max(light.r, max(light.g, light.b)), 1e-3));
  return uHdrP3 > 0.5 ? max(vec3(0.0), SRGB_TO_P3 * light) : light;
}

uniform vec4 uLens; // middle of the black hole, radius of its dark disc in picture heights, aspect. No aspect: no hole
uniform float uLensDepth; // distance to the hole, on the scale of the depth texture

// A black hole bends the picture behind it: each pixel shows what lies closer to the middle than itself, and next to
// the rim it shows the far side. The turning space drags the picture round as well.
vec2 bendLight(vec2 uv) {
  if (uLens.w <= 0.0) return uv;
  vec2 d = (uv - uLens.xy) * vec2(uLens.w, 1.0);
  float r = length(d) / uLens.z;
  if (r > 7.0) return uv;
  // Whatever stands between the hole and the viewer keeps its shape.
  float behind = smoothstep(-0.03, 0.02, textureLod(uNormalDepthIdTex, uv, 0.0).z - uLensDepth);
  float hold = behind * (1.0 - smoothstep(1.4, 7.0, r));
  float near = max(r, 0.6);
  float turn = 0.62 * hold * hold / near;
  float s = sin(turn), c = cos(turn);
  d = mat2(c, s, -s, c) * d * (1.0 - 1.65 * hold / (near * near));
  return uLens.xy + d / vec2(uLens.w, 1.0);
}

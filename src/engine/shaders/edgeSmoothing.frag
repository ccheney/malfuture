#version 300 es
precision highp float;

// Smooths stair-steps on ink lines and silhouettes. Flat paint passes through untouched.
in vec2 vUv;

uniform sampler2D uTex;
uniform vec2 uTexelSize;
uniform float uLinearInput;

out vec4 outColor;

float tone(vec3 c) {
  float luma = dot(c, vec3(0.299, 0.587, 0.114));
  return uLinearInput > 0.5 ? sqrt(clamp(luma, 0.0, 1.0)) : luma;
}

float toneAt(vec2 uv) {
  return tone(textureLod(uTex, uv, 0.0).rgb);
}

void main() {
  vec3 center = textureLod(uTex, vUv, 0.0).rgb;
  float m = tone(center);
  float n = toneAt(vUv + vec2(0.0, uTexelSize.y));
  float s = toneAt(vUv - vec2(0.0, uTexelSize.y));
  float e = toneAt(vUv + vec2(uTexelSize.x, 0.0));
  float w = toneAt(vUv - vec2(uTexelSize.x, 0.0));
  float high = max(m, max(max(n, s), max(e, w)));
  float low = min(m, min(min(n, s), min(e, w)));
  float range = high - low;
  outColor = vec4(center, 1.0);
  if (range < max(0.045, high * 0.115)) return;

  float ne = toneAt(vUv + uTexelSize);
  float sw = toneAt(vUv - uTexelSize);
  float nw = toneAt(vUv + vec2(-uTexelSize.x, uTexelSize.y));
  float se = toneAt(vUv + vec2(uTexelSize.x, -uTexelSize.y));

  float across = abs(nw + sw - 2.0 * w) + 2.0 * abs(n + s - 2.0 * m) + abs(ne + se - 2.0 * e);
  float down = abs(nw + ne - 2.0 * n) + 2.0 * abs(w + e - 2.0 * m) + abs(sw + se - 2.0 * s);
  bool level = across >= down;

  float before = level ? s : w;
  float after = level ? n : e;
  float dBefore = abs(before - m);
  float dAfter = abs(after - m);
  float stepSign = dBefore >= dAfter ? -1.0 : 1.0;
  float slope = max(dBefore, dAfter) * 0.25;
  float middle = 0.5 * (m + (dBefore >= dAfter ? before : after));

  vec2 normalStep = (level ? vec2(0.0, uTexelSize.y) : vec2(uTexelSize.x, 0.0)) * stepSign;
  vec2 along = level ? vec2(uTexelSize.x, 0.0) : vec2(0.0, uTexelSize.y);
  vec2 start = vUv + normalStep * 0.5;

  // Walk both ways along the edge until it ends.
  float reach[7] = float[7](1.0, 2.0, 3.5, 5.5, 7.5, 11.5, 17.5);
  float left = reach[6];
  float right = reach[6];
  float endLeft = 0.0;
  float endRight = 0.0;
  bool foundLeft = false;
  bool foundRight = false;
  for (int i = 0; i < 7 && !(foundLeft && foundRight); i++) {
    if (!foundLeft) {
      endLeft = toneAt(start - along * reach[i]) - middle;
      if (abs(endLeft) >= slope) {
        foundLeft = true;
        left = reach[i];
      }
    }
    if (!foundRight) {
      endRight = toneAt(start + along * reach[i]) - middle;
      if (abs(endRight) >= slope) {
        foundRight = true;
        right = reach[i];
      }
    }
  }
  float nearEnd = left < right ? endLeft : endRight;
  bool useful = (nearEnd < 0.0) != (m - middle < 0.0);
  float shift = useful ? 0.5 - min(left, right) / (left + right) : 0.0;

  // Single-pixel dots and hairlines have no edge to walk, so soften them by their contrast.
  float around = (2.0 * (n + s + e + w) + ne + nw + se + sw) / 12.0;
  float dotAmount = smoothstep(0.0, 1.0, clamp(abs(around - m) / range, 0.0, 1.0));
  shift = max(shift, dotAmount * dotAmount * 0.60);

  outColor = vec4(textureLod(uTex, vUv + normalStep * shift, 0.0).rgb, 1.0);
}

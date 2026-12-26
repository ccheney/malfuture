#version 300 es
precision highp float;

// @include ./commonUbo.glsl

// What stands behind a sheet of water, mirrored in it. Rays leave the wet surface and walk through the picture
// the scene pass drew, so nothing the player cannot see can appear in a reflection.
in vec2 vUv;

uniform sampler2D uColorTex;
uniform sampler2D uEmissiveTex;

// @include ./screenSpace.glsl

out vec4 outColor;

const int STEPS = 22;

void main() {
  outColor = vec4(0.0);
  float wet = textureLod(uEmissiveTex, vUv, 0.0).a;
  if (wet < 0.05) return;
  vec4 here = surfaceAt(vUv);
  if (here.w > 0.002 || isSpace(here)) return;

  vec3 P = viewPosition(vUv, here.z);
  vec3 V = normalize(P);
  vec3 N = decodeViewNormal(here.xy);
  vec3 up = normalize(vec3(uView[1][0], uView[1][1], uView[1][2]));
  // Ripples only lean the mirror a little. Taken at full strength they would tear the picture apart.
  N = normalize(mix(up, N, 0.42));
  vec3 R = reflect(V, N);
  float skyward = dot(R, up);
  if (skyward < 0.03) return;

  float jitter = ignNoise(floor(gl_FragCoord.xy));
  float before = 0.0;
  float t = 0.0;
  bool hit = false;
  for (int i = 0; i < STEPS; i++) {
    before = t;
    float s = (float(i) + 0.35 + jitter) / float(STEPS);
    t = 0.12 + 17.0 * s * s;
    vec3 Q = P + R * t;
    if (Q.z > -0.5) return;
    vec2 uv = viewToUv(Q);
    if (uv.x < 0.002 || uv.x > 0.998 || uv.y < 0.002 || uv.y > 0.998) return;
    vec4 there = surfaceAt(uv);
    if (isSpace(there)) continue;
    float behind = length(Q) - there.z * 160.0;
    if (behind > 0.03 && behind < 0.5 + (t - before) * 1.6) {
      hit = true;
      break;
    }
  }
  if (!hit) return;

  float near = before;
  float far = t;
  for (int i = 0; i < 4; i++) {
    float mid = 0.5 * (near + far);
    vec3 Q = P + R * mid;
    if (length(Q) > surfaceAt(viewToUv(Q)).z * 160.0 + 0.03) far = mid;
    else near = mid;
  }
  vec2 uv = viewToUv(P + R * far);
  vec4 glow = textureLod(uEmissiveTex, uv, 0.0);
  vec4 there = surfaceAt(uv);
  // The bank a puddle lies on is no reflection of anything.
  if (there.w <= 0.002 && glow.a > 0.05) return;

  vec2 rim = smoothstep(vec2(0.0), vec2(0.08), uv) * smoothstep(vec2(1.0), vec2(0.92), uv);
  float fade = rim.x * rim.y * (1.0 - smoothstep(0.45, 1.0, far / 17.0));
  float graze = pow(1.0 - clamp(dot(-V, N), 0.0, 1.0), 2.0);
  float amount = wet * fade * mix(0.62, 1.0, graze);
  vec3 seen = textureLod(uColorTex, uv, 0.0).rgb * 0.92 + glow.rgb * 0.85;
  outColor = vec4(seen, 1.0) * clamp(amount, 0.0, 0.88);
}

#version 300 es
precision highp float;

in vec2 vUv;

uniform sampler2D uColorTex;
uniform sampler2D uNormalDepthIdTex;
uniform sampler2D uEmissiveTex;
uniform vec2 uResolution;
uniform float uTime;
uniform float uWeatherNight;
uniform float uWeatherWetness;
uniform float uWeatherSnow;

out vec4 outColor;

vec3 decodeViewNormal(vec2 enc) {
  vec2 xy = enc * 2.0 - 1.0;
  float z = sqrt(max(0.0, 1.0 - dot(xy, xy)));
  return normalize(vec3(xy, z));
}

float ignHash(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}

void main() {
  vec4 centerG = texture(uNormalDepthIdTex, vUv);
  float centerD = centerG.z;
  float centerId = centerG.w;
  if (centerD > 0.985) {
    outColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }

  vec3 viewN = decodeViewNormal(centerG.xy);
  float isTerrain = 1.0 - step(0.002, centerId);
  float surfaceReflect = texture(uEmissiveTex, vUv).a;
  vec2 invRes = 1.0 / max(uResolution, vec2(1.0));
  float baseAngle = ignHash(floor(gl_FragCoord.xy)) * 6.2831853;

  // 8 golden-angle screen-space rays x 5 depth-aware steps -> localized indirect neon bounce GI
  vec3 giAccum = vec3(0.0);
  float weightSum = 0.0;
  float radiusPx = mix(52.0, 20.0, smoothstep(0.08, 0.62, centerD));

  for (int r = 0; r < 8; r++) {
    float ang = baseAngle + float(r) * 2.3999632;
    vec2 dir = vec2(cos(ang), sin(ang));
    for (int s = 1; s <= 5; s++) {
      float t = (float(s) - 0.35) / 5.0;
      float distPx = t * t * radiusPx + 4.0;
      vec2 sUv = vUv + dir * (distPx * invRes);
      if (sUv.x < 0.002 || sUv.x > 0.998 || sUv.y < 0.002 || sUv.y > 0.998) continue;

      vec4 sg = texture(uNormalDepthIdTex, sUv);
      float sDepth = sg.z;
      float dDelta = sDepth - centerD;
      // Depth-aware occlusion weighting: reject far background sky/chasm bleed
      float depthWeight = exp(-abs(dDelta) * 26.0);
      float elevBias = dDelta < 0.01 ? 1.15 : 0.72;
      float falloff = 1.0 / (1.0 + t * t * 3.8);

      vec3 sEmissive = texture(uEmissiveTex, sUv).rgb;
      vec3 sAlbedo = texture(uColorTex, sUv).rgb;
      vec3 bounce = sEmissive * 1.10 + sAlbedo * 0.025;

      float w = depthWeight * elevBias * falloff;
      giAccum += bounce * w;
      weightSum += w;
    }
  }

  vec3 indirectGI = giAccum / max(weightSum, 7.5);
  vec3 centerAlbedo = texture(uColorTex, vUv).rgb;
  indirectGI *= mix(vec3(0.30), centerAlbedo * 1.25, 0.62);

  // Localized emissive-only puddle shimmer (no solid mirror reflections on dry asphalt/concrete)
  vec3 ssrAccum = vec3(0.0);
  if (isTerrain > 0.5 && surfaceReflect > 0.04 && viewN.y > 0.25) {
    vec2 ssrDir = normalize(vec2(viewN.x * 0.42, 0.85));
    for (int k = 1; k <= 5; k++) {
      float kt = float(k) / 5.0;
      float jitter = (ignHash(floor(gl_FragCoord.xy) + vec2(float(k) * 7.3, float(k) * 13.7)) - 0.5) * 3.5;
      vec2 rUv = vUv + ssrDir * ((6.0 + kt * 26.0 + jitter) * invRes);
      if (rUv.x < 0.002 || rUv.x > 0.998 || rUv.y < 0.002 || rUv.y > 0.998) continue;
      vec4 rg = texture(uNormalDepthIdTex, rUv);
      if (rg.w > 0.002 && rg.z <= centerD + 0.045) {
        vec3 rEmit = texture(uEmissiveTex, rUv).rgb;
        float rw = (1.0 - kt * 0.72) * exp(-abs(rg.z - centerD) * 18.0);
        ssrAccum += rEmit * rw;
      }
    }
    ssrAccum = (ssrAccum / 3.8) * surfaceReflect * (0.28 + uWeatherNight * 0.26) * (1.0 - uWeatherSnow * 0.85);
  }

  vec3 totalRT = (indirectGI * mix(0.62, 1.12, uWeatherNight) + ssrAccum) * 0.5;
  outColor = vec4(clamp(totalRT, 0.0, 1.0), 1.0);
}

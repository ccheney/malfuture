#version 300 es
precision highp float;

in vec2 vUv;

uniform sampler2D uColorTex;
uniform sampler2D uNormalDepthIdTex;
uniform sampler2D uEmissiveTex;
uniform sampler2D uBakedLightTex;
uniform sampler2D uHeightFieldTex;
uniform vec2 uResolution;
uniform mat4 uInvViewProj;
uniform vec3 uCameraPos;
uniform float uMapWorldSize;
uniform float uHasHeightField;
uniform float uTime;
uniform float uWeatherNight;
uniform float uWeatherWetness;
uniform float uWeatherSnow;
uniform float uHdrEnabled;
uniform vec4 uCursorLightScreen;
uniform vec3 uCursorLightColor;

out vec4 outColor;

vec3 safeNormalize(vec3 v) {
  float len2 = dot(v, v);
  return len2 > 1e-8 ? v * inversesqrt(len2) : vec3(0.0, 1.0, 0.0);
}

vec2 safeNormalize2(vec2 v) {
  float len2 = dot(v, v);
  return len2 > 1e-8 ? v * inversesqrt(len2) : vec2(0.0, 1.0);
}

vec4 sampleGBufferNormalDepthId(vec2 uv) {
  vec2 sz = vec2(textureSize(uNormalDepthIdTex, 0));
  vec2 invSz = 1.0 / max(sz, vec2(1.0));
  vec2 halfTexel = 0.5 * invSz;
  return texture(uNormalDepthIdTex, clamp(uv - halfTexel, halfTexel, 1.0 - halfTexel));
}

vec3 decodeViewNormal(vec2 enc) {
  vec2 xy = enc * 2.0 - 1.0;
  float z = sqrt(max(0.0, 1.0 - dot(xy, xy)));
  return vec3(xy, z);
}

const mat2 ROT_GOLDEN = mat2(-0.73736888, 0.67549029, -0.67549029, -0.73736888);
const float STEP_T2[5] = float[5](0.0169, 0.1089, 0.2809, 0.5329, 0.8649);
const float STEP_FALLOFF[5] = float[5](0.939655, 0.707303, 0.483696, 0.330576, 0.233284);

float ignHash(vec2 p) {
  // Temporal frame-phase offset (Jimenez 2014) breaks up half-res SSGI/SSR jitter across frames
  float phase = mod(floor(uTime * 60.0), 64.0);
  vec2 tp = p + vec2(5.588238, 11.411762) * phase;
  return fract(52.9829189 * fract(dot(tp, vec2(0.06711056, 0.00583715))));
}

void main() {
  vec4 centerG = sampleGBufferNormalDepthId(vUv);
  float centerD = centerG.z;
  float centerId = centerG.w;
  if (centerD > 0.985) {
    outColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }

  vec3 viewN = decodeViewNormal(centerG.xy);
  float isTerrain = 1.0 - step(0.002, centerId);
  vec2 invRes = 1.0 / max(uResolution, vec2(1.0));
  float ign = ignHash(floor(gl_FragCoord.xy));
  float baseAngle = ign * 6.2831853;

  // Map-space height-field ray-traced GI (6 rays x 5 steps) + local screen-space dynamic bounce (4 rays x 3 steps)
  // Falls back cleanly to 8x5 screen-space when height-field is unbound.
  vec3 giAccum = vec3(0.0);
  float weightSum = 0.0;
  float radiusPx = mix(52.0, 20.0, smoothstep(0.08, 0.62, centerD));

  if (uHasHeightField > 0.5 && uMapWorldSize > 1.0) {
    vec4 farClip = vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
    vec4 farWorld = uInvViewProj * farClip;
    vec3 rayDirCam = safeNormalize(farWorld.xyz / max(farWorld.w, 1e-5) - uCameraPos);
    vec3 worldPos = uCameraPos + rayDirCam * (centerD * 160.0);
    float originY = worldPos.y + 0.35;

    const float HF_STEPS[5] = float[5](2.6, 5.4, 8.8, 12.8, 17.5);
    const float HF_FALLOFF[5] = float[5](0.92, 0.72, 0.52, 0.35, 0.22);

    vec3 hfAccum = vec3(0.0);
    float hfWeight = 0.0;
    vec2 rDirXZ = vec2(cos(baseAngle), sin(baseAngle));
    for (int r = 0; r < 6; r++) {
      float maxSlope = -1.0;
      for (int s = 0; s < 5; s++) {
        float d = HF_STEPS[s];
        vec2 sampleMapUv = (worldPos.xz + rDirXZ * d) / uMapWorldSize;
        if (sampleMapUv.x < 0.002 || sampleMapUv.x > 0.998 || sampleMapUv.y < 0.002 || sampleMapUv.y > 0.998) break;

        vec2 hf = texture(uHeightFieldTex, sampleMapUv).rg;
        float terrY = mix(-2.0, 22.0, hf.r);
        float occY = mix(-2.0, 22.0, hf.g);
        float lightSlope = (terrY + 2.2 - originY) / d;
        float vis = smoothstep(maxSlope - 0.08, maxSlope + 0.14, lightSlope);

        if (vis > 0.02) {
          vec3 bakedEmit = texture(uBakedLightTex, sampleMapUv).rgb;
          float w = vis * HF_FALLOFF[s];
          hfAccum += bakedEmit * w;
          hfWeight += w;
        } else {
          hfWeight += HF_FALLOFF[s] * 0.35;
        }
        maxSlope = max(maxSlope, (occY - originY) / d);
      }
      rDirXZ = ROT_GOLDEN * rDirXZ;
    }

    // 4x3 compact screen-space bounce for live dynamic units, crystals & explosions
    vec2 dir = vec2(cos(baseAngle + 0.4), sin(baseAngle + 0.4));
    for (int r = 0; r < 4; r++) {
      vec2 dirInvRes = dir * invRes;
      for (int s = 0; s < 3; s++) {
        float t2 = STEP_T2[s * 2];
        float distPx = t2 * radiusPx + 4.0;
        vec2 sUv = vUv + dirInvRes * distPx;
        if (sUv.x < 0.002 || sUv.x > 0.998 || sUv.y < 0.002 || sUv.y > 0.998) continue;

        vec4 sg = sampleGBufferNormalDepthId(sUv);
        float sDepth = sg.z;
        float dDelta = sDepth - centerD;
        float depthWeight = exp(-abs(dDelta) * 26.0);
        float elevBias = dDelta < 0.01 ? 1.15 : 0.72;
        float falloff = STEP_FALLOFF[s * 2];

        vec3 sEmissive = texture(uEmissiveTex, sUv).rgb;
        vec3 sAlbedo = texture(uColorTex, sUv).rgb;
        vec3 bounce = sEmissive * 1.10 + sAlbedo * 0.025;

        float w = depthWeight * elevBias * falloff;
        giAccum += bounce * w;
        weightSum += w;
      }
      dir = ROT_GOLDEN * dir;
    }

    // The traced term is the visibility-weighted mean of the baked light map around the pixel.
    // It is the light map's third path (after the terrain's direct tint and emissive share), so it
    // stays a fraction of the light under the pixel, not a multiple of it.
    vec3 localSS = giAccum / max(weightSum, 3.5);
    vec3 tracedMap = hfAccum / max(hfWeight, 1.0);
    giAccum = localSS * 0.72 + tracedMap * 0.25 * mix(0.05, 1.0, uWeatherNight);
    weightSum = 1.0;
  } else {
    vec2 dir = vec2(cos(baseAngle), sin(baseAngle));
    for (int r = 0; r < 8; r++) {
      vec2 dirInvRes = dir * invRes;
      for (int s = 0; s < 5; s++) {
        float t2 = STEP_T2[s];
        float distPx = t2 * radiusPx + 4.0;
        vec2 sUv = vUv + dirInvRes * distPx;
        if (sUv.x < 0.002 || sUv.x > 0.998 || sUv.y < 0.002 || sUv.y > 0.998) continue;

        vec4 sg = sampleGBufferNormalDepthId(sUv);
        float sDepth = sg.z;
        float dDelta = sDepth - centerD;
        float depthWeight = exp(-abs(dDelta) * 26.0);
        float elevBias = dDelta < 0.01 ? 1.15 : 0.72;
        float falloff = STEP_FALLOFF[s];

        vec3 sEmissive = texture(uEmissiveTex, sUv).rgb;
        vec3 sAlbedo = texture(uColorTex, sUv).rgb;
        vec3 bounce = sEmissive * 1.10 + sAlbedo * 0.025;

        float w = depthWeight * elevBias * falloff;
        giAccum += bounce * w;
        weightSum += w;
      }
      dir = ROT_GOLDEN * dir;
    }
    weightSum = max(weightSum, 7.5);
  }

  vec3 indirectGI = giAccum / max(weightSum, 1.0);
  vec3 centerAlbedo = texture(uColorTex, vUv).rgb;
  indirectGI *= mix(vec3(0.30), centerAlbedo * 1.25, 0.62);

  // Localized emissive-only puddle shimmer (no solid mirror reflections on dry asphalt/concrete)
  float surfaceReflect = isTerrain > 0.5 ? texture(uEmissiveTex, vUv).a : 0.0;
  vec3 ssrAccum = vec3(0.0);
  if (isTerrain > 0.5 && surfaceReflect > 0.04 && viewN.y > 0.25) {
    vec2 ssrDir = safeNormalize2(vec2(viewN.x * 0.42, 0.85));
    for (int k = 1; k <= 5; k++) {
      float kt = float(k) / 5.0;
      float jitter = (ignHash(floor(gl_FragCoord.xy) + vec2(float(k) * 7.3, float(k) * 13.7)) - 0.5) * 3.5;
      vec2 rUv = vUv + ssrDir * ((6.0 + kt * 26.0 + jitter) * invRes);
      if (rUv.x < 0.002 || rUv.x > 0.998 || rUv.y < 0.002 || rUv.y > 0.998) continue;
      vec4 rg = sampleGBufferNormalDepthId(rUv);
      if (rg.w > 0.002 && rg.z <= centerD + 0.045) {
        vec3 rEmit = texture(uEmissiveTex, rUv).rgb;
        float rw = (1.0 - kt * 0.72) * exp(-abs(rg.z - centerD) * 18.0);
        ssrAccum += rEmit * rw;
      }
    }
    ssrAccum = (ssrAccum / 3.8) * surfaceReflect * (0.28 + uWeatherNight * 0.26) * (1.0 - uWeatherSnow * 0.85);
  }

  // Ray-traced cursor flashlight occlusion, indirect bounce GI, wet-puddle shimmer & volumetric glow
  vec3 cursorRT = vec3(0.0);
  if (uCursorLightScreen.w > 0.005) {
    vec2 cursorUv = uCursorLightScreen.xy;
    float cursorDepth = uCursorLightScreen.z;
    float cursorIntensity = uCursorLightScreen.w;
    float aspect = uResolution.x / max(uResolution.y, 1.0);
    vec2 toCursor = cursorUv - vUv;
    float screenDist = length(vec2(toCursor.x * aspect, toCursor.y));
    float maxScreenRad = mix(0.38, 0.16, smoothstep(0.08, 0.65, centerD));

    if (screenDist < maxScreenRad) {
      float distNorm = screenDist / maxScreenRad;
      float radialFalloff = pow(max(clamp(1.0 - distNorm, 0.0, 1.0), 1e-5), 1.85);

      // 12-step screen-space ray-marched occlusion test toward cursor light
      float visibility = 1.0;
      float jitterStep = (ign - 0.5) * 0.035;
      for (int k = 1; k <= 12; k++) {
        float t = clamp((float(k) + 0.35) / 13.0 + jitterStep, 0.04, 0.96);
        vec2 sUv = mix(vUv, cursorUv, t);
        if (sUv.x < 0.002 || sUv.x > 0.998 || sUv.y < 0.002 || sUv.y > 0.998) continue;

        vec4 sg = sampleGBufferNormalDepthId(sUv);
        float sampleD = sg.z;
        if (sampleD > 0.985) continue;

        float rayD = mix(centerD, cursorDepth, t);
        float occluderBias = (centerId > 0.002 && abs(sg.w - centerId) < 0.002 && k <= 2) ? 0.014 : 0.0055;
        float occDelta = rayD - sampleD;
        if (occDelta > occluderBias) {
          float stepOcc = smoothstep(occluderBias, occluderBias + 0.018, occDelta) * (1.0 - t * 0.3);
          visibility *= clamp(1.0 - stepOcc * 0.85, 0.06, 1.0);
          if (visibility < 0.04) break;
        }
      }

      vec3 toCursorView = safeNormalize(vec3(toCursor.x * aspect, toCursor.y, max(0.04, centerD - cursorDepth) * 4.0 + 0.25));
      float nDotCursor = clamp(dot(viewN, toCursorView) * 0.65 + 0.35, 0.18, 1.0);
      float nightBoost = 1.0 + uWeatherNight * 0.72;

      // Indirect cursor bounce GI modulated by surface normal & albedo
      vec3 cursorBounce = uCursorLightColor * mix(vec3(0.28), centerAlbedo * 1.25, 0.65)
        * (radialFalloff * nDotCursor * visibility * 0.34 * nightBoost);

      // Surface-normal wet-puddle specular shimmer under cursor beam
      vec3 cursorSpec = vec3(0.0);
      if (isTerrain > 0.5 && (surfaceReflect > 0.04 || uWeatherWetness > 0.05) && viewN.y > 0.2) {
        vec3 halfVec = safeNormalize(toCursorView + vec3(0.0, 0.0, 1.0));
        float wetAmount = max(surfaceReflect, uWeatherWetness * 0.32);
        float sp = max(dot(viewN, halfVec), 0.0);
        float sp2 = sp * sp;
        float sp4 = sp2 * sp2;
        float spec = sp4 * sp4 * sp4 * wetAmount;
        float shimmer = 0.84 + 0.16 * sin(vUv.x * 52.0 + vUv.y * 44.0 - uTime * 3.6);
        cursorSpec = uCursorLightColor * (spec * radialFalloff * visibility * shimmer * (0.36 + uWeatherNight * 0.40) * (1.0 - uWeatherSnow * 0.85));
      }

      // Grounded soft beam falloff directly centered at cursor (zero detached bright orb)
      float halo = exp(-screenDist * mix(10.0, 18.0, smoothstep(0.08, 0.65, centerD)));
      float cone = radialFalloff * (0.14 + 0.86 * visibility);
      vec3 cursorVolumetric = uCursorLightColor * ((halo * 0.045 + cone * 0.075) * (0.45 + uWeatherNight * 0.55));

      cursorRT = (cursorBounce + cursorSpec + cursorVolumetric) * cursorIntensity;
    }
  }

  vec3 totalRT = (indirectGI * mix(0.62, 1.12, uWeatherNight) + ssrAccum + cursorRT) * 0.5;
  if (uHdrEnabled > 0.5) {
    outColor = vec4(clamp(totalRT, vec3(0.0), vec3(2.6)), 1.0);
  } else {
    outColor = vec4(clamp(totalRT, 0.0, 1.0), 1.0);
  }
}

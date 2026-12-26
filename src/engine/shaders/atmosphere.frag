#version 300 es
precision highp float;
precision mediump sampler3D;

// @include ./commonUbo.glsl

// Light in the haze: sunbeams between towers, the glow of the streets at night, and a halo around every lamp.
in vec2 vUv;

uniform highp sampler2DShadow uShadowMap;
uniform sampler2D uFogTex;
uniform sampler2D uCityGlowTex;
uniform sampler3D uSmokeNoise3D;
uniform mat4 uInvViewProj;

// @include ./screenSpace.glsl
// @include ./atmosphere.glsl

out vec4 outColor;

const int STEPS = 12;

float sunAt(vec3 p) {
  if (uShadowEnabled < 0.5) return 1.0;
  vec3 at = (uLightViewProj * vec4(p, 1.0)).xyz * 0.5 + 0.5;
  if (any(lessThan(at, vec3(0.002))) || any(greaterThan(at, vec3(0.998)))) return 1.0;
  return texture(uShadowMap, vec3(at.xy, at.z - 0.0012));
}

void main() {
  outColor = vec4(0.0);
  vec4 here = surfaceAt(vUv);
  if (isSpace(here)) return;
  vec4 far = uInvViewProj * vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
  vec3 dir = safeNormalize(far.xyz / max(abs(far.w), 1e-5) - uCameraPos);
  float reach = here.z * 160.0;
  float enter = dir.y < -0.01 ? max(0.0, (HAZE_TOP - uCameraPos.y) / dir.y) : 0.0;
  if (reach <= enter + 0.01) return;

  float invMap = 1.0 / max(uMapWorldSize, 1.0);
  float jitter = ignNoise(floor(gl_FragCoord.xy));
  float stepLen = (reach - enter) / float(STEPS);
  float day = 1.0 - uWeatherNight;
  // Haze scatters most of its light forward, so beams show best looking toward the sun.
  float forward = max(dot(dir, uSunDir), 0.0);
  float beam = 0.42 + 0.9 * pow(forward, 3.0);
  vec3 sky = uHazeColor * mix(0.62, 0.85, day) + uSkyAmbient * 0.16;

  vec3 light = vec3(0.0);
  float mass = 0.0;
  float whole = 0.0;
  for (int i = 0; i < STEPS; i++) {
    vec3 p = uCameraPos + dir * (enter + (float(i) + jitter) * stepLen);
    float thick = exp(-HAZE_FALL * clamp(p.y, -2.0, HAZE_TOP));
    whole += thick;
    vec2 at = clamp(p.xz * invMap, 0.002, 0.998);
    float known = uIgnoreFog > 0.5 ? 1.0 : smoothstep(0.30, 0.72, textureLod(uFogTex, at, 0.0).r);
    if (known < 0.01) continue;
    vec3 drift = vec3(p.xz * 0.021 - vec2(0.012, 0.007) * uTime, p.y * 0.05 - uTime * 0.004);
    vec4 cloud = textureLod(uSmokeNoise3D, drift, 0.0);
    float d = thick * known * mix(0.35, 1.65, smoothstep(0.25, 0.80, cloud.r * 0.7 + cloud.g * 0.3));
    vec3 city = textureLod(uCityGlowTex, at, 0.0).rgb;
    city = city / (vec3(1.0) + city * 0.7) * (uWeatherNight * exp(-max(p.y, 0.0) * 0.22) * 0.75);
    light += (sky + uSunColor * (beam * sunAt(p) * mix(0.22, 0.62, day)) + city) * d;
    mass += d;
  }

  // Lamps and explosions light the haze around them. Along a straight ray that sum has an exact answer.
  vec3 halo = vec3(0.0);
  for (int i = 0; i < 24; i++) {
    if (i >= uPointLightCount) break;
    vec4 lamp = uPointLightPosRad[i];
    vec4 tint = uPointLightColor[i];
    vec3 to = lamp.xyz - uCameraPos;
    float along = clamp(dot(to, dir), 0.0, reach);
    vec3 off = to - dir * along;
    float gap = length(off) / max(lamp.w * 0.62, 0.01);
    if (gap >= 1.0) continue;
    float fall = 1.0 - gap * gap;
    halo += tint.rgb * (min(tint.w, 2.5) * fall * fall * fall);
  }
  halo = halo / (vec3(1.0) + halo * 0.6) * mix(0.10, 0.42, uWeatherNight);
  float share = mass / max(whole, 1e-3);
  outColor = vec4(light / max(whole, 1e-3) + halo * min(share, 1.0), share);
}

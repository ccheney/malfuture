layout(std140) uniform CommonLighting {
  mat4 uViewProj;            // floats   0..15
  mat4 uView;                // floats  16..31
  mat4 uLightViewProj;       // floats  32..47
  vec4 uSunDir_MapSize;      // floats  48..51  (xyz=uSunDir, w=uMapWorldSize)
  vec4 uSunColor_IgnoreFog;  // floats  52..55  (xyz=uSunColor, w=uIgnoreFog)
  vec4 uSkyAmbient_Time;     // floats  56..59  (xyz=uSkyAmbient, w=uTime)
  vec4 uShadowTint_Enabled;  // floats  60..63  (xyz=uShadowTint, w=uShadowEnabled)
  vec4 uInkColor_Snow;       // floats  64..67  (xyz=uInkColor, w=uWeatherSnow)
  vec4 uFogTint_Wetness;     // floats  68..71  (xyz=uFogExploredTint, w=uWeatherWetness)
  vec4 uHazeColor_Night;     // floats  72..75  (xyz=uHazeColor, w=uWeatherNight)
  vec4 uCameraPos_Lightning; // floats  76..79  (xyz=uCameraPos, w=uWeatherLightning)
  vec4 uEnvExtra;            // floats  80..83  (x=uDisasterReentry, y=uIonStorm, z=uAcidLevelOffset, w=uGlowCeiling)
  vec4 uFrameFlags;          // floats  84..87  (x=screen range, y=uDisableWetCurbSsr, z=float(uPointLightCount), w=uSolarpunkMode)
  vec4 uPointLightPosRad[24];// floats  88..183
  vec4 uPointLightColor[24]; // floats 184..279
};

#define uSunDir (uSunDir_MapSize.xyz)
#define uMapWorldSize (uSunDir_MapSize.w)
#define uSunColor (uSunColor_IgnoreFog.xyz)
#define uIgnoreFog (uSunColor_IgnoreFog.w)
#define uSkyAmbient (uSkyAmbient_Time.xyz)
#define uTime (uSkyAmbient_Time.w)
#define uShadowTint (uShadowTint_Enabled.xyz)
#define uShadowEnabled (uShadowTint_Enabled.w)
#define uInkColor (uInkColor_Snow.xyz)
#define uWeatherSnow (uInkColor_Snow.w)
#define uFogExploredTint (uFogTint_Wetness.xyz)
#define uWeatherWetness (uFogTint_Wetness.w)
#define uHazeColor (uHazeColor_Night.xyz)
#define uWeatherNight (uHazeColor_Night.w)
#define uCameraPos (uCameraPos_Lightning.xyz)
#define uWeatherLightning (uCameraPos_Lightning.w)
#define uDisasterReentry (uEnvExtra.x)
#define uIonStorm (uEnvExtra.y)
#define uAcidLevelOffset (uEnvExtra.z)
// The brightest glow the picture can hold: 1 in 8-bit targets, more in float ones.
#define uGlowCeiling (uEnvExtra.w)
// Screen range: 0 without HDR, otherwise how many times brighter than paper the screen can go. Negative means the
// canvas holds sRGB primaries, positive Display P3.
#define uHdrEnabled (abs(uFrameFlags.x))
#define uHdrP3 (step(0.5, uFrameFlags.x))
#define uDisableWetCurbSsr (uFrameFlags.y)
#define uPointLightCount int(uFrameFlags.z)
#define uSolarpunkMode (uFrameFlags.w)

vec3 safeNormalize(vec3 v) {
  float len2 = dot(v, v);
  return len2 > 1e-8 ? v * inversesqrt(len2) : vec3(0.0, 1.0, 0.0);
}

// Too much glow keeps its hue at the ceiling, where clipping each channel would turn orange into yellow.
vec3 capGlow(vec3 glow) {
  return max(glow, vec3(0.0)) * (uGlowCeiling / max(uGlowCeiling, max(glow.r, max(glow.g, glow.b))));
}

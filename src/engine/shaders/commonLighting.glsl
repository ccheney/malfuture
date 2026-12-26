// @include ./commonUbo.glsl

uniform sampler2D uShadowMap;
uniform sampler2D uHatchTex;
uniform sampler2D uFogTex;
uniform sampler2D uPanelInkTex;
uniform sampler2D uCityGlowTex;

const vec2 SHADOW_TEXEL = vec2(1.0 / 2048.0);

// What a shader knows about the surface under this pixel. These values leave the paint as it was drawn.
vec3 gRelief = vec3(0.0);  // lean of the carved normal away from the mesh normal, in world space
float gRough = 0.72;       // 0 is polished, 1 is chalk
float gThin = 0.0;         // light that passes through, for leaves, snow and wax
vec3 gGlint = vec3(0.0);   // highlights brighter than paper, for the bloom and an HDR display to pick up

float sampleShadowPCF(vec3 worldPos, vec3 worldNormal, float ndotl) {
  if (uShadowEnabled < 0.5) return 1.0;
  // The ground receives the shadow map but does not cast into it. Applying the
  // mesh self-shadow offset here erased the entire bottom half of a small wheel.
#ifdef GROUND_RECEIVER
  // Raised rock *does* cast into the depth map. Offset it along the face
  // normal so the PCF kernel doesn't stripe its own sunlit facets.
  bool relief = vFlags.x > 1.5;
  vec3 offsetPos = relief ? worldPos + worldNormal * (0.04 + 0.06 * (1.0 - ndotl)) : worldPos;
  float bias = relief ? 0.0009 + 0.0018 * (1.0 - ndotl) : 0.000012;
#else
  vec3 offsetPos = worldPos + worldNormal * (0.045 + 0.075 * (1.0 - ndotl));
  float bias = 0.0014 + 0.0028 * (1.0 - ndotl);
#endif
  vec4 lightClip = uLightViewProj * vec4(offsetPos, 1.0);
  vec3 uvDepth = lightClip.xyz * 0.5 + 0.5;

  if (uvDepth.x <= 0.002 || uvDepth.x >= 0.998 ||
      uvDepth.y <= 0.002 || uvDepth.y >= 0.998 ||
      uvDepth.z <= 0.001 || uvDepth.z >= 0.999) {
    return 1.0;
  }

  // A shadow is crisp where it meets its caster and softens with the drop between them. One 5x5 block
  // gives both edges: the inner 3x3 for the crisp one, all of it for the soft one. Quadratic weights
  // reach zero at the rim of either kernel, so the edge never steps as the light moves.
  vec2 at = uvDepth.xy / SHADOW_TEXEL;
  vec2 f = fract(at) - 0.5;
  vec2 texel = (floor(at) + 0.5) * SHADOW_TEXEL;
  float reach = uvDepth.z - bias;
  // Every read is written out. The same filter as a loop added 1.4 ms to a battle frame on an M5 Max.
#define GAP(x, y) (reach - textureLod(uShadowMap, texel + vec2(x, y) * SHADOW_TEXEL, 0.0).r)
  // A checkerboard first, which no post or cable can slip through. Where all of it agrees the pixel is
  // plainly lit or plainly dark, and the other squares are not read.
  vec3 gapA = vec3(GAP(-2.0, -2.0), GAP(0.0, -2.0), GAP(2.0, -2.0));
  vec2 gapB = vec2(GAP(-1.0, -1.0), GAP(1.0, -1.0));
  vec3 gapC = vec3(GAP(-2.0, 0.0), GAP(0.0, 0.0), GAP(2.0, 0.0));
  vec2 gapD = vec2(GAP(-1.0, 1.0), GAP(1.0, 1.0));
  vec3 gapE = vec3(GAP(-2.0, 2.0), GAP(0.0, 2.0), GAP(2.0, 2.0));
  const vec3 one = vec3(1.0);
  vec3 a = step(gapA, vec3(0.0));
  vec2 b = step(gapB, vec2(0.0));
  vec3 c = step(gapC, vec3(0.0));
  vec2 d = step(gapD, vec2(0.0));
  vec3 e = step(gapE, vec3(0.0));
  float lit = dot(a + c + e, one) + dot(b + d, one.xy);
  if (lit > 12.5) return 1.0;
  if (lit < 0.5) return 0.0;

  vec2 gapF = vec2(GAP(-1.0, -2.0), GAP(1.0, -2.0));
  vec3 gapG = vec3(GAP(-2.0, -1.0), GAP(0.0, -1.0), GAP(2.0, -1.0));
  vec2 gapH = vec2(GAP(-1.0, 0.0), GAP(1.0, 0.0));
  vec3 gapI = vec3(GAP(-2.0, 1.0), GAP(0.0, 1.0), GAP(2.0, 1.0));
  vec2 gapJ = vec2(GAP(-1.0, 2.0), GAP(1.0, 2.0));
#undef GAP
  vec2 g = step(gapF, vec2(0.0));
  vec3 h = step(gapG, vec3(0.0));
  vec2 i = step(gapH, vec2(0.0));
  vec3 j = step(gapI, vec3(0.0));
  vec2 k = step(gapJ, vec2(0.0));
  float blockers = 25.0 - lit - dot(h + j, one) - dot(g + i + k, one.xy);
  float drop = dot(max(gapA, 0.0) + max(gapC, 0.0) + max(gapE, 0.0) + max(gapG, 0.0) + max(gapI, 0.0), one)
    + dot(max(gapB, 0.0) + max(gapD, 0.0) + max(gapF, 0.0) + max(gapH, 0.0) + max(gapJ, 0.0), one.xy);

  vec2 left = 0.5 * (0.5 - f) * (0.5 - f);
  vec2 right = 0.5 * (0.5 + f) * (0.5 + f);
  vec2 middle = 0.75 - f * f;
  float crisp = left.y * (left.x * b.x + middle.x * h.y + right.x * b.y)
    + middle.y * (left.x * i.x + middle.x * c.y + right.x * i.y)
    + right.y * (left.x * d.x + middle.x * j.y + right.x * d.y);

  vec3 evenX = max(1.0 - (vec3(-2.0, 0.0, 2.0) - f.x) * (vec3(-2.0, 0.0, 2.0) - f.x) * 0.148, 0.0);
  vec3 evenY = max(1.0 - (vec3(-2.0, 0.0, 2.0) - f.y) * (vec3(-2.0, 0.0, 2.0) - f.y) * 0.148, 0.0);
  vec2 oddX = 1.0 - (vec2(-1.0, 1.0) - f.x) * (vec2(-1.0, 1.0) - f.x) * 0.148;
  vec2 oddY = 1.0 - (vec2(-1.0, 1.0) - f.y) * (vec2(-1.0, 1.0) - f.y) * 0.148;
  evenX *= evenX;
  evenY *= evenY;
  oddX *= oddX;
  oddY *= oddY;
  float soft = evenY.x * (dot(a, evenX) + dot(g, oddX)) + oddY.x * (dot(b, oddX) + dot(h, evenX))
    + evenY.y * (dot(c, evenX) + dot(i, oddX)) + oddY.y * (dot(d, oddX) + dot(j, evenX))
    + evenY.z * (dot(e, evenX) + dot(k, oddX));
  float whole = (dot(evenX, one) + dot(oddX, one.xy)) * (dot(evenY, one) + dot(oddY, one.xy));

  float spread = smoothstep(0.002, 0.022, drop / max(blockers, 1.0));
  return mix(crisp, soft / whole, spread);
}

float sampleShadowPCF(vec3 worldPos, vec3 worldNormal) {
  float ndotl = max(dot(worldNormal, uSunDir), 0.0);
  return sampleShadowPCF(worldPos, worldNormal, ndotl);
}

const float FOG_BASE_Y = 0.5;
const float FOG_CANOPY_Y = 8.0;
const float FOG_UPPER_Y = 15.5;

float fogHash3(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}

float fogNoise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);
  float n000 = fogHash3(i);
  float n100 = fogHash3(i + vec3(1.0, 0.0, 0.0));
  float n010 = fogHash3(i + vec3(0.0, 1.0, 0.0));
  float n110 = fogHash3(i + vec3(1.0, 1.0, 0.0));
  float n001 = fogHash3(i + vec3(0.0, 0.0, 1.0));
  float n101 = fogHash3(i + vec3(1.0, 0.0, 1.0));
  float n011 = fogHash3(i + vec3(0.0, 1.0, 1.0));
  float n111 = fogHash3(i + vec3(1.0, 1.0, 1.0));
  return mix(
    mix(mix(n000, n100, u.x), mix(n010, n110, u.x), u.y),
    mix(mix(n001, n101, u.x), mix(n011, n111, u.x), u.y),
    u.z
  );
}

// 4-octave 3D boiling smoke fBm: evolves organically in 3D (swells & churns in place, never slides one way)
float fogSmoke3D(vec3 p) {
  float sum = 0.0;
  float amp = 0.52;
  for (int i = 0; i < 4; i++) {
    sum += amp * fogNoise3(p);
    p = vec3(p.x * 1.64 - p.z * 1.24, p.y * 1.92 + 7.3, p.x * 1.24 + p.z * 1.64) + vec3(13.1, 0.0, 19.7);
    amp *= 0.48;
  }
  return sum;
}

vec2 sampleFogMasks(vec3 worldPos) {
  if (uIgnoreFog > 0.5) {
    return vec2(1.0, 1.0);
  }
  vec2 groundUv = clamp(worldPos.xz / uMapWorldSize, 0.001, 0.999);
  float fGround = texture(uFogTex, groundUv).r;
  float exploredBase = smoothstep(0.06, 0.32, fGround);
  // Organic two-scale smoky rim perturbation breaks up circular unit vision edges on the ground too
  float edgeBand = exploredBase * (1.0 - exploredBase) * 4.0;
  float slowT = uTime * 0.20;
  float edgeWisp = edgeBand > 0.001
    ? (fogSmoke3D(vec3(worldPos.xz * 0.055, -slowT * 0.10)) * 0.62
     + fogSmoke3D(vec3(worldPos.xz * 0.145 + vec2(11.3, 7.7), -slowT * 0.18)) * 0.38)
    : 0.5;
  float explored = clamp(exploredBase + (edgeWisp - 0.5) * 0.88 * edgeBand, 0.0, 1.0);
  float visible = smoothstep(0.50, 0.78, fGround);
  return vec2(explored, visible);
}

vec4 fogMaskedNormalDepth(vec3 viewN, float linDepth, vec3 worldPos, float objId, float exploredMask) {
  // Flatten G-Buffer normal/depth/ID inside unexplored shroud at ground elevation (y = 0.4)
  // so hidden cliff rocks and maglev rails never leak wireframe outlines AND the fog border
  // never creates a black Sobel depth-cliff shoreline.
  float k = smoothstep(0.02, 0.36, exploredMask);
  float groundDepth = clamp(length((uView * vec4(worldPos.x, 0.4, worldPos.z, 1.0)).xyz) / 160.0, 0.0, 1.0);
  vec2 encN = mix(vec2(0.5, 0.5), viewN.xy * 0.5 + 0.5, k);
  float encD = mix(groundDepth, linDepth, k);
  return vec4(encN, encD, objId * k);
}

vec3 applyExploredTwilight(vec3 color, float visibleMask) {
  float lum = dot(color, vec3(0.2126, 0.7152, 0.0722));
  vec3 desat = mix(color, vec3(lum), 0.38);
  vec3 coolScale = vec3(0.45, 0.48, 0.51) + uFogExploredTint * 0.46;
  vec3 twilight = desat * coolScale + uFogExploredTint * 0.06;
  return mix(twilight, color, visibleMask);
}

float ignNoise(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}

float ignTriangularDither(vec2 p) {
  return ignNoise(p + vec2(13.0, 7.0)) - ignNoise(p.yx + vec2(41.0, 29.0));
}

vec3 applyAtmosphericHaze(vec3 color, vec3 viewPos, float worldY) {
  float dist = length(viewPos);
  float camAlt = max(uCameraPos.y, 18.0);
  // Scale distance threshold to camera zoom altitude so zoomed-out views don't wash out the center
  float baseViewDist = camAlt / 0.743;
  float farFactor = smoothstep(baseViewDist * 1.05, baseViewDist * 2.15, dist);
  // Fade haze at full zoom-out, high elevation, and night so lit roads/signage/neon stay crisp
  float zoomFade = 1.0 - smoothstep(54.0, 102.0, camAlt) * 0.62;
  float nightFade = mix(1.0, 0.52, uWeatherNight);
  float heightFade = 1.0 - smoothstep(1.5, 16.0, max(worldY, 0.0)) * 0.45;
  float mist = farFactor * 0.34 * zoomFade * nightFade * heightFade;
  vec3 hazeCol = uHazeColor;
  if (uDisasterReentry > 0.001) {
    hazeCol = mix(hazeCol, vec3(0.95, 0.34, 0.14), clamp(uDisasterReentry * 0.65, 0.0, 0.85));
  }
  if (uIonStorm > 0.001) {
    hazeCol = mix(hazeCol, vec3(0.32, 0.18, 0.56), clamp(uIonStorm * 0.65, 0.0, 0.85));
  }
  vec3 hazed = mix(color, hazeCol, mist);
  // Subtle triangular-PDF IGN dither in misty regions to break up 8-bit horizon mist banding
  float mistDitherAmp = smoothstep(0.002, 0.035, mist) * (0.75 / 255.0);
  return max(vec3(0.0), hazed + vec3(ignTriangularDither(gl_FragCoord.xy) * mistDitherAmp));
}

vec3 applyAtmosphericHaze(vec3 color, vec3 viewPos) {
  return applyAtmosphericHaze(color, viewPos, 0.0);
}

float fogSmokeDeck(vec2 p, float t, out vec2 swirlVec) {
  // Opposing multi-directional curl vortices (smoke churns & twists locally, never scrolls like a treadmill)
  float cx = fogNoise3(vec3(p * 0.024, t * 0.10)) - 0.5;
  float cz = fogNoise3(vec3(p * 0.024 + vec2(37.2, 19.8), t * 0.10 + 11.4)) - 0.5;
  swirlVec = vec2(cx, cz);
  return fogSmoke3D(vec3((p + swirlVec * 10.0) * 0.055, -t * 0.18));
}

vec3 sampleFogCloud(vec3 worldPos, out vec3 cloudEmissive) {
  vec3 rayDir = worldPos - uCameraPos;
  bool downRay = rayDir.y < -0.001;
  float invRayY = downRay ? (1.0 / rayDir.y) : 0.0;
  float t = uTime * 0.20;

  // Lean G-buffer smoky abyss base + soft city glow emissive (main 20-step 3D Worley-Perlin volumetric
  // cloud raymarch executes once per screen pixel in composite.frag against real scene depth).
  vec3 abyssCol  = mix(vec3(0.028, 0.036, 0.050), vec3(0.012, 0.017, 0.028), uWeatherNight);
  vec3 midCol    = mix(vec3(0.095, 0.110, 0.132), vec3(0.042, 0.054, 0.075), uWeatherNight);
  if (uSolarpunkMode > 0.5) {
    abyssCol = mix(abyssCol, vec3(0.032, 0.055, 0.064), 0.45);
    midCol   = mix(midCol,   vec3(0.112, 0.155, 0.168), 0.42);
  }

  vec2 baseXZ = downRay ? (uCameraPos.xz + rayDir.xz * ((FOG_BASE_Y - uCameraPos.y) * invRayY)) : worldPos.xz;
  vec2 midXZ  = downRay ? (uCameraPos.xz + rayDir.xz * ((FOG_CANOPY_Y - uCameraPos.y) * invRayY)) : worldPos.xz;
  vec2 swirlVec;
  float deck = fogSmokeDeck(midXZ, t, swirlVec);

  vec2 glowUv = (baseXZ + swirlVec * 4.5) / max(uMapWorldSize, 1.0);
  float edgeFade = smoothstep(0.0, 0.06, glowUv.x) * smoothstep(1.0, 0.94, glowUv.x)
                 * smoothstep(0.0, 0.06, glowUv.y) * smoothstep(1.0, 0.94, glowUv.y);
  vec3 rawCity = texture(uCityGlowTex, clamp(glowUv, 0.002, 0.998)).rgb * edgeFade;
  vec3 cityNeon = rawCity / (vec3(1.0) + rawCity * 0.65);
  float nightScale = mix(0.65, 1.12, uWeatherNight);

  vec3 cloudCol = mix(abyssCol, midCol, smoothstep(0.28, 0.74, deck));
  cloudCol += cityNeon * (nightScale * (0.18 + 0.34 * (1.0 - deck)));
  cloudEmissive = cityNeon * (nightScale * (0.10 + 0.22 * (1.0 - deck)));
  return cloudCol;
}

float sampleTriplanarPanelInk(vec3 localPos, vec3 localNormal, out float brushVar) {
  vec3 nAbs = abs(safeNormalize(localNormal));
  vec3 n2 = nAbs * nAbs;
  vec3 wTri = n2 * n2;
  wTri /= max(wTri.x + wTri.y + wTri.z, 0.0001);

  float scale = 0.36;
  vec4 sX = texture(uPanelInkTex, localPos.zy * scale);
  vec4 sY = texture(uPanelInkTex, localPos.xz * scale);
  vec4 sZ = texture(uPanelInkTex, localPos.xy * scale);

  brushVar = sX.a * wTri.x + sY.a * wTri.y + sZ.a * wTri.z;
  return sX.r * wTri.x + sY.r * wTri.y + sZ.r * wTri.z;
}

// The sky a polished surface would show: haze at the horizon, open sky above, ground below, and the glow
// around the sun. Rough surfaces see a blurred version of it.
vec3 skyMirror(vec3 ray, float rough) {
  float blur = 0.12 + 0.55 * rough;
  vec3 low = mix(uHazeColor, uSunColor, 0.30) * mix(0.96, 0.60, uWeatherNight);
  vec3 sky = mix(low, uSkyAmbient * 1.15, smoothstep(0.05, 0.75, ray.y));
  sky = mix(uShadowTint * 0.9, sky, smoothstep(-blur, blur, ray.y));
  float near = max(dot(ray, uSunDir), 0.0);
  return sky + uSunColor * (0.42 * pow(near, mix(24.0, 5.0, rough)) * (1.0 - 0.6 * uWeatherNight));
}

vec3 computeComicLighting(
  vec3 albedo,
  vec3 worldPos,
  vec3 worldNormal,
  vec3 viewPos,
  float specHatch,
  vec2 preFogMasks,
  out float outShadow,
  float storyMode
) {
  gGlint = vec3(0.0);
  vec3 N = safeNormalize(worldNormal);
  vec3 L = uSunDir;
  vec3 V = safeNormalize(uCameraPos - worldPos);

  float ndotl = dot(N, L);
  float shadow = sampleShadowPCF(worldPos, N, max(ndotl, 0.0));
  outShadow = shadow;
  float lit = ndotl * mix(mix(0.28, 0.58, storyMode), 1.0, shadow);

  // 3-step comic cel bands with tight anti-aliased transitions
  float midBand = smoothstep(0.08, 0.14, lit);
  float highBand = smoothstep(0.50, 0.56, lit);

  vec3 darkTone = albedo * uShadowTint * mix(1.45, 1.85, storyMode);
  vec3 midTone = albedo * (uSkyAmbient * 0.88 + uSunColor * 0.44);
  vec3 highTone = albedo * (uSunColor * 1.04 + uSkyAmbient * 0.24);

#ifndef GROUND_RECEIVER
  // Models keep their paint in shade. The ground stays darker, so they separate from it.
  if (storyMode < 0.5) {
    vec3 fill = uSkyAmbient * (1.0 + 1.35 * uWeatherNight);
    darkTone = albedo * (uShadowTint * 1.20 + fill * 0.36);
    midTone = albedo * (fill * 0.90 + uSunColor * 0.52);
    highTone = albedo * (uSunColor * 1.18 + fill * 0.30);
  }
#endif
  vec3 color = mix(darkTone, midTone, midBand);
  color = mix(color, highTone, highBand);

  // Dramatic comic ground & cast shadows using cool shadow tint (gentler in close-up story shots)
  float inShadow = 1.0 - shadow;
  color = mix(color, darkTone * 1.08, inShadow * mix(0.72, 0.30, storyMode));

  // Carved relief leans every facet of the skin toward or away from the light. The cel bands stay where
  // the shape puts them, and the relief shades the paint inside each band.
  vec3 carvedN = safeNormalize(N + gRelief);
  float carved = (dot(carvedN, L) - ndotl) * mix(0.30, 1.0, shadow) + (carvedN.y - N.y) * 0.22;
  color *= 1.0 + clamp(carved * 1.25, -0.42, 0.46);

  // Leaves, snow and wax let light through. The side turned from the sun glows instead of going grey.
  if (gThin > 0.001) {
    float through = clamp(0.35 - ndotl * 0.65, 0.0, 1.0) * mix(0.35, 1.0, shadow);
    vec3 warm = albedo * mix(vec3(1.0), albedo / max(max(albedo.r, max(albedo.g, albedo.b)), 0.05), 0.6);
    color += warm * uSunColor * (through * gThin);
  }

  // World-projected comic cross-hatching in shadowed bands (skip in story close-ups to avoid face soot & floor moire)
  if (storyMode < 0.5) {
    vec2 hatchUv = worldPos.xz * 0.16 + vec2(worldPos.y * 0.16, -worldPos.y * 0.16);
    vec4 hatch = texture(uHatchTex, hatchUv);

    float shadowWeight = clamp((1.0 - midBand) * clamp(0.45 + specHatch * 0.55, 0.35, 1.0) + inShadow * 0.55, 0.0, 1.0);
    float deepShadowWeight = (1.0 - smoothstep(-0.22, -0.06, lit)) * clamp(0.35 + specHatch * 0.5, 0.3, 0.9);
    float inkMask = mix(1.0, hatch.r, shadowWeight * 0.65);
    inkMask = min(inkMask, mix(1.0, hatch.g, deepShadowWeight * 0.72));
#ifndef GROUND_RECEIVER
    // World-sized strokes would cover a whole unit, so models carry only a hint of them.
    inkMask = mix(1.0, inkMask, 0.30);
#endif
    color = mix(uInkColor * 1.15, color, inkMask);
  }

#ifndef GROUND_RECEIVER
  // Sky light from behind the subject gives each shaded side its own flat tone, plus a rim that grows
  // with the angle of view. At night the rim takes the colour of the nearest signs.
  if (storyMode < 0.5) {
    vec3 back = safeNormalize(vec3(-L.x, 0.30, -L.z));
    float turned = smoothstep(0.30, 0.38, dot(N, back)) * (1.0 - highBand * shadow);
    color += albedo * uSkyAmbient * (0.42 * turned);
    float graze = 1.0 - max(dot(carvedN, V), 0.0);
    float rim = smoothstep(0.52, 0.94, graze) * smoothstep(-0.05, 0.25, N.y + turned * 0.4);
    float sunward = smoothstep(-0.2, 0.7, dot(N.xz, L.xz)) * shadow;
    vec3 rimLight = mix(uSkyAmbient, uSkyAmbient * 0.4 + uSunColor * 0.8, sunward);
    if (uWeatherNight > 0.05) {
      vec3 signs = textureLod(uCityGlowTex, clamp(worldPos.xz / max(uMapWorldSize, 1.0), 0.002, 0.998), 0.0).rgb;
      rimLight += signs / (vec3(1.0) + signs * 0.65) * (0.85 * uWeatherNight * preFogMasks.y);
    }
    color += (albedo * 0.5 + 0.12) * rimLight * (rim * 0.72);
  }
#endif

  // Roughness decides how a surface answers the sun and sky: chalk spreads the light until nothing shows,
  // polish gathers it into a small hot spot and mirrors the horizon at a shallow angle.
  float gloss = 1.0 - gRough;
  if (storyMode < 0.5 && gloss * (0.25 + specHatch) > 0.06) {
    vec3 H = safeNormalize(L + V);
    float facing = max(dot(carvedN, H), 0.0);
    float body = smoothstep(0.84, 0.88, max(dot(N, H), 0.0)) * step(0.15, specHatch) * specHatch;
    float spot = exp2((facing - 1.0) * mix(16.0, 520.0, gloss * gloss)) * gloss * gloss * (0.30 + specHatch);
    vec3 sunlit = uSunColor * shadow;
    color += sunlit * (body * mix(0.14, 0.42, gloss) + min(spot * 1.6, 0.65));
    gGlint = sunlit * (max(spot - 0.32, 0.0) * 1.1 * preFogMasks.x * preFogMasks.y);
    float fresnel = pow(clamp(1.0 - max(dot(carvedN, V), 0.0), 0.0, 1.0), 4.0);
    float mirror = gloss * (0.10 + 0.24 * specHatch + 0.75 * fresnel);
    color = mix(color, skyMirror(reflect(-V, carvedN), gRough) * mix(vec3(1.0), albedo * 1.5, 0.45), clamp(mirror, 0.0, 0.6));
  } else if (storyMode > 0.5 && specHatch > 0.15) {
    vec3 H = safeNormalize(L + V);
    color += uSunColor * (smoothstep(0.84, 0.88, max(dot(N, H), 0.0)) * shadow * specHatch * 0.38);
  }

  // Up to 24 dynamic point lights (crystals, explosions, buildings, street lamps, neon plazas)
  vec3 pointAccum = vec3(0.0);
  for (int i = 0; i < 24; i++) {
    if (i >= uPointLightCount) break;
    vec4 posRad = uPointLightPosRad[i];
    vec4 colInt = uPointLightColor[i];
    vec3 toLight = posRad.xyz - worldPos;
    float rad = max(posRad.w, 0.01);
    float d2 = dot(toLight, toLight);
    if (d2 < rad * rad) {
      float invD = inversesqrt(max(d2, 1e-6));
      float d = d2 * invD;
      float att = 1.0 - (d / rad);
      att = att * att;
      vec3 pDir = toLight * invD;
      float pNdotL = clamp(dot(carvedN, pDir) * 0.7 + 0.3, 0.12, 1.0);
      float celLight = smoothstep(0.15, 0.45, pNdotL) * 0.55 + 0.45;
      pointAccum += colInt.rgb * (colInt.w * att * celLight);
    }
  }
  pointAccum = pointAccum / (vec3(1.0) + pointAccum * 0.85);
  color += albedo * pointAccum * 0.48 + pointAccum * 0.14;

  // Optional expansion atmospheric disaster rim-light & sky tint (off by default at 0.0)
  if (uDisasterReentry > 0.001) {
    float reentryRim = pow(max(clamp(1.0 - max(dot(N, V), 0.0), 0.0, 1.0), 1e-5), 2.2);
    vec3 reentryCol = vec3(1.0, 0.38, 0.14);
    color = mix(color, color * vec3(1.12, 0.86, 0.72), clamp(uDisasterReentry * 0.38, 0.0, 0.55));
    color += reentryCol * (reentryRim * clamp(uDisasterReentry, 0.0, 1.5) * 0.48);
  }
  if (uIonStorm > 0.001) {
    float ionRim = pow(max(clamp(1.0 - max(dot(N, V), 0.0), 0.0, 1.0), 1e-5), 2.4);
    vec3 ionCol = vec3(0.56, 0.34, 1.0);
    color = mix(color, color * vec3(0.84, 0.86, 1.14), clamp(uIonStorm * 0.36, 0.0, 0.55));
    color += ionCol * (ionRim * clamp(uIonStorm, 0.0, 1.5) * 0.42);
  }

  // Apply Fog of War twilight + height-faded theme atmospheric haze (cloud blend happens per-shader)
  color = applyExploredTwilight(color, preFogMasks.y);
  color = applyAtmosphericHaze(color, viewPos, worldPos.y);

  return color;
}

vec3 computeComicLighting(
  vec3 albedo,
  vec3 worldPos,
  vec3 worldNormal,
  vec3 viewPos,
  float specHatch,
  vec2 preFogMasks,
  out float outShadow
) {
  return computeComicLighting(albedo, worldPos, worldNormal, viewPos, specHatch, preFogMasks, outShadow, 0.0);
}

vec3 computeComicLighting(
  vec3 albedo,
  vec3 worldPos,
  vec3 worldNormal,
  vec3 viewPos,
  float specHatch,
  out vec2 fogMasks
) {
  fogMasks = sampleFogMasks(worldPos);
  float unusedShadow;
  return computeComicLighting(albedo, worldPos, worldNormal, viewPos, specHatch, fogMasks, unusedShadow, 0.0);
}

// Road the intro wave travels along, far end first: xy = point, z = distance along the road, w = 1 if used
uniform vec4 uIntroWavePath[8];

// Distance along the intro road of the road point nearest to p (segment projection)
float introWaveRoadDistance(vec2 p) {
  float bestD = 1.0e9;
  float bestArc = 0.0;
  for (int i = 0; i < 7; i++) {
    vec4 a = uIntroWavePath[i];
    vec4 b = uIntroWavePath[i + 1];
    if (a.w < 0.5 || b.w < 0.5) break;
    vec2 ab = b.xy - a.xy;
    float h = clamp(dot(p - a.xy, ab) / max(dot(ab, ab), 1.0e-4), 0.0, 1.0);
    float d = length(p - (a.xy + ab * h));
    if (d < bestD) {
      bestD = d;
      bestArc = mix(a.z, b.z, h);
    }
  }
  return bestArc;
}

// Render-only far->near match intro emissive power-up wave (wave = originX, originZ, frontDist, activeMix).
// With a road packed in uIntroWavePath the front is a distance along that road; otherwise a radius from xy.
float computeIntroPowerWaveScale(vec3 worldPos, vec4 wave) {
  float activeMix = clamp(wave.w, 0.0, 1.0);
  if (activeMix <= 0.001) return 1.0;
  float distFromOrigin = (uIntroWavePath[0].w > 0.5 && uIntroWavePath[1].w > 0.5)
    ? introWaveRoadDistance(worldPos.xz)
    : length(worldPos.xz - wave.xy);
  float front = wave.z;
  float litMask = smoothstep(front + 18.0, front - 18.0, distFromOrigin);
  float surge = exp(-pow((distFromOrigin - front) / 14.0, 2.0)) * 0.55;
  return mix(1.0, mix(0.18, 1.0 + surge, litMask), activeMix);
}

// @include ./commonUbo.glsl

uniform sampler2D uShadowMap;
uniform sampler2D uHatchTex;
uniform sampler2D uFogTex;
uniform sampler2D uPanelInkTex;
uniform sampler2D uCityGlowTex;

const vec2 SHADOW_TEXEL = vec2(1.0 / 2048.0);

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

  // Quadratic weights reconstruct sub-texel motion with the same nine reads.
  // The weight reaching zero on either edge prevents stepping as the kernel moves.
  vec2 f = fract(uvDepth.xy / SHADOW_TEXEL) - 0.5;
  vec2 left = 0.5 * (0.5 - f) * (0.5 - f);
  vec2 right = 0.5 * (0.5 + f) * (0.5 + f);
  vec2 middle = 0.75 - f*f;
  vec3 wx = vec3(left.x, middle.x, right.x);
  vec3 wy = vec3(left.y, middle.y, right.y);
  float shadow = 0.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      float closest = texture(uShadowMap, uvDepth.xy + vec2(float(x), float(y)) * SHADOW_TEXEL).r;
      shadow += step(uvDepth.z - bias, closest) * wx[x+1] * wy[y+1];
    }
  }
  return shadow;
}

float sampleShadowPCF(vec3 worldPos, vec3 worldNormal) {
  float ndotl = max(dot(worldNormal, uSunDir), 0.0);
  return sampleShadowPCF(worldPos, worldNormal, ndotl);
}

const float FOG_CANOPY_Y = 8.5;
const float FOG_UPPER_Y = 11.6;

vec2 sampleFogMasks(vec3 worldPos) {
  if (uIgnoreFog > 0.5) {
    return vec2(1.0, 1.0);
  }
  vec2 groundUv = clamp(worldPos.xz / uMapWorldSize, 0.001, 0.999);
  float fGround = texture(uFogTex, groundUv).r;
  float groundExplored = smoothstep(0.12, 0.36, fGround);
  float groundVisible = smoothstep(0.62, 0.86, fGround);

  float explored = groundExplored;
  vec3 rayDir = worldPos - uCameraPos;
  if (worldPos.y < FOG_CANOPY_Y + 0.9 && rayDir.y < -0.001) {
    float t = (FOG_CANOPY_Y - uCameraPos.y) / rayDir.y;
    if (t > 0.0) {
      vec2 canopyXZ = uCameraPos.xz + rayDir.xz * t;
      vec2 canopyUv = clamp(canopyXZ / uMapWorldSize, 0.001, 0.999);
      float canopyExplored = smoothstep(0.12, 0.36, texture(uFogTex, canopyUv).r);
      float underCanopy = 1.0 - smoothstep(FOG_CANOPY_Y - 2.6, FOG_CANOPY_Y + 0.9, worldPos.y);
      explored = min(groundExplored, mix(1.0, canopyExplored, underCanopy));
    }
  }

  float visible = min(groundVisible, explored);
  return vec2(explored, visible);
}

vec3 applyExploredTwilight(vec3 color, float visibleMask) {
  float lum = dot(color, vec3(0.2126, 0.7152, 0.0722));
  vec3 twilight = mix(vec3(lum) * uFogExploredTint * 2.4, uFogExploredTint * 1.15 + color * 0.24, 0.45);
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

vec3 sampleFogCloud(vec3 worldPos, out vec3 cloudEmissive) {
  vec3 rayDir = worldPos - uCameraPos;
  // Project lower base deck at rooftop altitude (y = 8.5) and upper drifting wisps (y = 11.6)
  vec2 cloudXZ = rayDir.y < -0.001
    ? (uCameraPos.xz + rayDir.xz * ((FOG_CANOPY_Y - uCameraPos.y) / rayDir.y))
    : worldPos.xz;
  vec2 upperXZ = rayDir.y < -0.001
    ? (uCameraPos.xz + rayDir.xz * ((FOG_UPPER_Y - uCameraPos.y) / rayDir.y))
    : worldPos.xz;

  // Dual-altitude parallax cloud octaves from uPanelInkTex.b (seamless periodic noise)
  float c1 = texture(uPanelInkTex, cloudXZ * 0.011 + vec2(uTime * 0.007, uTime * 0.003)).b;
  float c2 = texture(uPanelInkTex, upperXZ * 0.019 + vec2(-uTime * 0.006, uTime * 0.010)).b;
  float c3 = texture(uPanelInkTex, upperXZ * 0.044 + vec2(uTime * 0.012, -uTime * 0.007)).b;
  float cloudDensity = clamp(c1 * 0.48 + c2 * 0.34 + c3 * 0.18, 0.0, 1.0);
  float thinPocket = smoothstep(0.76, 0.24, cloudDensity);
  float billow = smoothstep(0.24, 0.78, cloudDensity);

  // Subtly refract cloudXZ before sampling diffused city neon glow
  vec2 refractOffset = vec2(c2 - 0.5, c3 - 0.5) * 4.2;
  vec2 glowUv = (cloudXZ + refractOffset) / max(uMapWorldSize, 1.0);
  float edgeFade = smoothstep(0.0, 0.06, glowUv.x) * smoothstep(1.0, 0.94, glowUv.x)
                 * smoothstep(0.0, 0.06, glowUv.y) * smoothstep(1.0, 0.94, glowUv.y);
  vec3 cityNeon = texture(uCityGlowTex, clamp(glowUv, 0.002, 0.998)).rgb * edgeFade;

  float nightScale = mix(0.76, 1.18, uWeatherNight);
  vec3 slateDeep = mix(vec3(0.080, 0.102, 0.145), vec3(0.048, 0.062, 0.098), uWeatherNight);
  vec3 slateHigh = mix(vec3(0.165, 0.198, 0.258), vec3(0.102, 0.125, 0.175), uWeatherNight);
  vec3 cloudCol = mix(slateDeep, slateHigh, billow);

  float transmit = mix(0.24, 0.78, thinPocket) * nightScale;
  vec3 neonUnder = cityNeon * transmit;
  cloudCol += neonUnder * 0.52;

  if (uWeatherLightning > 0.01) {
    cloudCol += vec3(0.45, 0.55, 0.75) * (uWeatherLightning * 0.26 * (0.4 + 0.6 * billow));
  }

  cloudEmissive = neonUnder * 0.30;
  // Subtle triangular-PDF IGN dither across slate cloud gradients to prevent 8-bit banding
  cloudCol = max(vec3(0.0), cloudCol + vec3(ignTriangularDither(gl_FragCoord.xy) * (0.75 / 255.0)));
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

  vec3 color = mix(darkTone, midTone, midBand);
  color = mix(color, highTone, highBand);

  // Dramatic comic ground & cast shadows using cool shadow tint (gentler in close-up story shots)
  float inShadow = 1.0 - shadow;
  color = mix(color, darkTone * 1.08, inShadow * mix(0.72, 0.30, storyMode));

  // World-projected comic cross-hatching in shadowed bands (skip in story close-ups to avoid face soot & floor moire)
  if (storyMode < 0.5) {
    vec2 hatchUv = worldPos.xz * 0.16 + vec2(worldPos.y * 0.16, -worldPos.y * 0.16);
    vec4 hatch = texture(uHatchTex, hatchUv);

    float shadowWeight = clamp((1.0 - midBand) * clamp(0.45 + specHatch * 0.55, 0.35, 1.0) + inShadow * 0.55, 0.0, 1.0);
    float deepShadowWeight = (1.0 - smoothstep(-0.22, -0.06, lit)) * clamp(0.35 + specHatch * 0.5, 0.3, 0.9);
    float inkMask = mix(1.0, hatch.r, shadowWeight * 0.65);
    inkMask = min(inkMask, mix(1.0, hatch.g, deepShadowWeight * 0.72));
    color = mix(uInkColor * 1.15, color, inkMask);
  }

  // Stepped metallic/comic specular highlight
  if (specHatch > 0.15) {
    vec3 H = safeNormalize(L + V);
    float specStep = smoothstep(0.84, 0.88, max(dot(N, H), 0.0)) * shadow * specHatch;
    color += uSunColor * specStep * 0.38;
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
      float pNdotL = clamp(dot(N, pDir) * 0.7 + 0.3, 0.12, 1.0);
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

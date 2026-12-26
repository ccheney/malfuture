#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec3 aColor;
layout(location = 4) in vec3 aFlags;
layout(location = 14) in vec4 aCorners;
layout(location = 5) in vec4 iPosScale;     // wx, wy, wz, scale
layout(location = 6) in vec4 iRotPhaseType; // yaw, seed, colorStyle (-1=unstyled, 0..9=cyberpunk, 10=dead, 11..14=solarpunk), objectId

// @include ./commonUbo.glsl
uniform float uPropHeightScale;
uniform vec2 uTimeOfficeHands;

out vec3 vWorldPos;
out vec3 vLocalPos;
out vec3 vLocalNormal;
out vec3 vWorldNormal;
out vec3 vViewPos;
out vec3 vViewNormal;
out vec3 vColor;
out vec3 vFlags;
out vec4 vCorners;
out float vBlinkMode;
flat out float vBeaconPhase;
out float vSeed;
out float vStyleIdx;
out float vObjectId;
flat out float vSeedRand;
flat out vec3 vNeonA;
flat out vec3 vNeonB;

void resolveBuildingPalette(int idx, out vec3 hull, out vec3 trim, out vec3 neonA, out vec3 neonB) {
  if (idx == 0) {
    // Neo-Tokyo Magenta
    hull = vec3(0.35, 0.33, 0.47); trim = vec3(0.60, 0.62, 0.72);
    neonA = vec3(1.00, 0.18, 0.62); neonB = vec3(0.18, 0.94, 1.00);
  } else if (idx == 1) {
    // Brutalist Terracotta
    hull = vec3(0.56, 0.36, 0.28); trim = vec3(0.28, 0.26, 0.27);
    neonA = vec3(1.00, 0.66, 0.18); neonB = vec3(1.00, 0.92, 0.62);
  } else if (idx == 2) {
    // Bio-Corp Ceramic
    hull = vec3(0.76, 0.78, 0.74); trim = vec3(0.22, 0.28, 0.30);
    neonA = vec3(0.20, 0.96, 0.56); neonB = vec3(0.10, 0.80, 0.78);
  } else if (idx == 3) {
    // Syndicate Crimson
    hull = vec3(0.37, 0.26, 0.29); trim = vec3(0.66, 0.24, 0.24);
    neonA = vec3(1.00, 0.22, 0.28); neonB = vec3(1.00, 0.52, 0.14);
  } else if (idx == 4) {
    // Arcology Cobalt
    hull = vec3(0.35, 0.47, 0.64); trim = vec3(0.68, 0.74, 0.82);
    neonA = vec3(0.22, 0.60, 1.00); neonB = vec3(0.82, 0.96, 1.00);
  } else if (idx == 5) {
    // Acid Ochre Yard
    hull = vec3(0.64, 0.52, 0.26); trim = vec3(0.25, 0.27, 0.31);
    neonA = vec3(0.76, 1.00, 0.22); neonB = vec3(1.00, 0.68, 0.14);
  } else if (idx == 6) {
    // Ultraviolet Market
    hull = vec3(0.37, 0.28, 0.55); trim = vec3(0.62, 0.46, 0.34);
    neonA = vec3(0.68, 0.32, 1.00); neonB = vec3(1.00, 0.36, 0.56);
  } else if (idx == 7) {
    // Chalk Solar-Tech
    hull = vec3(0.74, 0.71, 0.64); trim = vec3(0.34, 0.38, 0.44);
    neonA = vec3(1.00, 0.82, 0.28); neonB = vec3(0.28, 0.90, 0.88);
  } else if (idx == 8) {
    // Verdigris Foundry
    hull = vec3(0.29, 0.47, 0.43); trim = vec3(0.58, 0.34, 0.22);
    neonA = vec3(1.00, 0.42, 0.12); neonB = vec3(0.34, 0.95, 0.68);
  } else if (idx == 9) {
    // Stealth Blacknet
    hull = vec3(0.25, 0.29, 0.36); trim = vec3(0.42, 0.48, 0.56);
    neonA = vec3(0.95, 0.18, 0.24); neonB = vec3(0.34, 0.72, 1.00);
  } else if (idx == 11) {
    // Solarpunk: Terracotta & Brass Ward
    hull = vec3(0.722, 0.463, 0.329); trim = vec3(0.549, 0.427, 0.275);
    neonA = vec3(0.937, 0.773, 0.416); neonB = vec3(0.282, 0.749, 0.706);
  } else if (idx == 12) {
    // Solarpunk: Travertine & Sage Ward
    hull = vec3(0.831, 0.800, 0.722); trim = vec3(0.329, 0.471, 0.392);
    neonA = vec3(0.361, 0.788, 0.722); neonB = vec3(0.941, 0.812, 0.490);
  } else if (idx == 13) {
    // Solarpunk: Cedar & Copper Ward
    hull = vec3(0.612, 0.435, 0.306); trim = vec3(0.302, 0.522, 0.471);
    neonA = vec3(0.910, 0.549, 0.408); neonB = vec3(0.384, 0.800, 0.722);
  } else if (idx == 14) {
    // Solarpunk: Chalk & Ochre Ward
    hull = vec3(0.875, 0.843, 0.769); trim = vec3(0.690, 0.545, 0.322);
    neonA = vec3(0.949, 0.788, 0.408); neonB = vec3(0.322, 0.659, 0.784);
  } else {
    // 10 (DEAD_COLOR_STYLE): Dead / Abandoned (bleached plaster, rusted trim & dark unlit neon faces)
    hull = vec3(0.52, 0.49, 0.43); trim = vec3(0.45, 0.27, 0.18);
    neonA = vec3(0.09, 0.10, 0.11); neonB = vec3(0.11, 0.11, 0.12);
  }
}

void main() {
  float yaw = iRotPhaseType.x;
  float seed = iRotPhaseType.y;
  float styleIdx = iRotPhaseType.z;
  bool isDeadStyle = abs(styleIdx - 10.0) < 0.5;
  float rawEmissive = mod(aFlags.x, 10.0);
  float blinkMode = floor(aFlags.x / 10.0 + 0.05);
  float rawSpecHatch = mod(aFlags.y, 10.0);
  int spinPart = isDeadStyle ? 0 : int(floor(aFlags.y / 10.0 + 0.05));

  vec3 animPos = aPos;
  vec3 animNormal = aNormal;
  if (spinPart == 5) {
    animPos.y += 0.046 * sin(uTime * 1.68 + seed) + 0.025 * sin(uTime * 2.753 + seed * 1.24);
  } else if (spinPart == 4 || spinPart == 6 || spinPart == 7) {
    float ang = spinPart == 6 ? uTimeOfficeHands.x : spinPart == 7 ? uTimeOfficeHands.y :
      sin(uTime * 2.15 + seed + aUv.x) * (0.09 + 0.055 * sin(uTime * 0.62 + seed));
    float cs = cos(ang);
    float sn = sin(ang);
    vec2 rel = animPos.xy - aUv;
    animPos.x = aUv.x + rel.x * cs - rel.y * sn;
    animPos.y = aUv.y + rel.x * sn + rel.y * cs;
    vec2 rn = animNormal.xy;
    animNormal.x = rn.x * cs - rn.y * sn;
    animNormal.y = rn.x * sn + rn.y * cs;
  } else if (spinPart == 1) {
    // Wind turbine blades spinning around local Z at hub pivot (aUv.x, aUv.y)
    float ang = uTime * 1.45 + seed * 1.73;
    float cs = cos(ang);
    float sn = sin(ang);
    vec2 rel = animPos.xy - aUv;
    animPos.x = aUv.x + rel.x * cs - rel.y * sn;
    animPos.y = aUv.y + rel.x * sn + rel.y * cs;
    vec2 rn = animNormal.xy;
    animNormal.x = rn.x * cs - rn.y * sn;
    animNormal.y = rn.x * sn + rn.y * cs;
  } else if (spinPart == 2) {
    // Radar dishes spinning continuously around local Y at mount pivot (aUv.x, aUv.y)
    float ang = uTime * 0.95 + seed * 2.31;
    float cs = cos(ang);
    float sn = sin(ang);
    vec2 rel = animPos.xz - aUv;
    animPos.x = aUv.x + rel.x * cs + rel.y * sn;
    animPos.z = aUv.y - rel.x * sn + rel.y * cs;
    vec2 rn = animNormal.xz;
    animNormal.x = rn.x * cs + rn.y * sn;
    animNormal.z = -rn.x * sn + rn.y * cs;
  } else if (spinPart == 3) {
    // Crane jibs slewing smoothly around local Y at tower pivot (aUv.x, aUv.y)
    float ang = sin(uTime * 0.38 + seed * 1.91) * 0.52;
    float cs = cos(ang);
    float sn = sin(ang);
    vec2 rel = animPos.xz - aUv;
    animPos.x = aUv.x + rel.x * cs + rel.y * sn;
    animPos.z = aUv.y - rel.x * sn + rel.y * cs;
    vec2 rn = animNormal.xz;
    animNormal.x = rn.x * cs + rn.y * sn;
    animNormal.z = -rn.x * sn + rn.y * cs;
  }

  float c = cos(yaw);
  float s = sin(yaw);
  float hScale = uPropHeightScale > 0.01 ? uPropHeightScale : 1.0;

  vec3 scaledPos = vec3(animPos.x, animPos.y * hScale, animPos.z) * iPosScale.w;
  vec3 rotPos = vec3(scaledPos.x * c + scaledPos.z * s, scaledPos.y, -scaledPos.x * s + scaledPos.z * c);
  vec3 worldPos = rotPos + iPosScale.xyz;

  vec3 adjN = safeNormalize(vec3(animNormal.x, animNormal.y / hScale, animNormal.z));
  vec3 rotN = vec3(adjN.x * c + adjN.z * s, adjN.y, -adjN.x * s + adjN.z * c);
  vec3 worldN = safeNormalize(rotN);
  vec4 viewPos = uView * vec4(worldPos, 1.0);

  vLocalPos = scaledPos;
  vLocalNormal = adjN;
  vWorldPos = worldPos;
  vWorldNormal = worldN;
  vViewPos = viewPos.xyz;
  vViewNormal = safeNormalize(mat3(uView) * worldN);
  float seedRand = fract(sin(seed * 12.9898) * 43758.5453);
  vec3 resolvedColor = aColor;
  vec3 pNeonA = vec3(0.18, 0.94, 1.00);
  vec3 pNeonB = vec3(1.00, 0.66, 0.18);
  if (styleIdx >= -0.5) {
    vec3 pHull;
    vec3 pTrim;
    resolveBuildingPalette(int(floor(styleIdx + 0.5)), pHull, pTrim, pNeonA, pNeonB);
    if (aFlags.z > 0.5) {
      if (aFlags.z < 1.5) resolvedColor = pHull * mix(0.90, 1.10, seedRand);
      else if (aFlags.z < 2.5) resolvedColor = pTrim * mix(0.90, 1.10, seedRand);
      else if (aFlags.z < 3.5) resolvedColor = pNeonA;
      else resolvedColor = pNeonB;
    }
  }
  if (isDeadStyle) {
    float luma = dot(resolvedColor, vec3(0.2126, 0.7152, 0.0722));
    if (aFlags.x > 0.1) {
      // Powered-down emissive sign/trim faces look dark and unlit
      resolvedColor = mix(vec3(0.17, 0.19, 0.22), vec3(luma) * 0.34, 0.35);
    } else if (aFlags.z <= 0.5) {
      // Sun-faded paint on props with their own vertex colors
      resolvedColor = mix(resolvedColor, vec3(luma) * vec3(1.08, 1.0, 0.88), 0.50) * mix(0.82, 0.96, seedRand);
    } else {
      // Each ruin keeps a trace of its old plaster, from cold green to warm clay
      resolvedColor *= mix(vec3(0.84, 1.0, 0.98), vec3(1.08, 0.94, 0.80), seedRand);
    }
  }

  vColor = resolvedColor;
  vFlags = vec3(rawEmissive, rawSpecHatch, aFlags.z);
  vCorners = aCorners.xyz == vec3(0.0) && aCorners.w == 1.0 ? vec4(0.0) : aCorners;
  vBlinkMode = blinkMode;
  // Beacon blink phase from the instance origin; fxPass beaconBlinkPhase() gives sprite halos the same value.
  vBeaconPhase = fract(iPosScale.x * 0.173 + iPosScale.z * 0.127);
  vSeed = seed;
  vStyleIdx = styleIdx;
  vObjectId = iRotPhaseType.w;
  vSeedRand = seedRand;
  vNeonA = pNeonA;
  vNeonB = pNeonB;

  gl_Position = uViewProj * vec4(worldPos, 1.0);
}

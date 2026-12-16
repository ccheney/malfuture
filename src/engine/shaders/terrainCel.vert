#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec3 aColor;
layout(location = 4) in vec3 aFlags;

// @include ./commonUbo.glsl

uniform sampler2D uInfluenceTex;
uniform vec2 uGrassWind;
uniform vec3 uHomeworldOrigin;
uniform mat4 uVesperPose; // only set for a close shot of the intact world
uniform vec2 uPentadLift; // progress and cinematic weight, both zero in play
uniform float uShowPlacementGrid;
uniform vec2 uPlacementCenter;

out vec3 vWorldPos;
out vec3 vWorldNormal;
out vec3 vViewPos;
out vec3 vViewNormal;
out vec2 vUv;
out vec3 vColor;
out vec3 vFlags;

// Shortest rotation from the north pole to the rising district. Applying
// the same turn to the shell, towers and rubble keeps the cut underneath it.
vec3 turnPole(vec3 v, vec3 pole) {
  vec3 axis = vec3(pole.z, 0., -pole.x);
  vec3 tangent = cross(axis, v);
  return v + tangent + cross(axis, tangent) / (1. + pole.y);
}

void main() {
  vec4 worldPos = vec4(aPos, 1.0);
  vec3 normal = aNormal;
  if (aFlags.x == -5.0) {
    vec3 center = vec3(aFlags.y, aUv.y, aFlags.z);
    float phase = dot(center,vec3(.481,.782,.265));
    float angle = uTime*(.027+.046*sin(phase));
    float tilt = .16 * sin(uTime*.14+phase);
    mat2 turn = mat2(cos(angle),sin(angle),-sin(angle),cos(angle));
    mat2 list = mat2(cos(tilt),sin(tilt),-sin(tilt),cos(tilt));
    vec3 local = worldPos.xyz-center;
    local.xz=turn*local.xz;
    local.xy=list*local.xy;
    normal.xz=turn*normal.xz;
    normal.xy=list*normal.xy;
    worldPos.xyz=center+local+vec3(0.43*sin(.278*uTime+phase),.68*sin(phase+uTime*.32),.24*cos(phase-uTime*.23));
  }
  if (aFlags.x == -3.0) {
    // Detached rubble drifts at different rates. The pivot is common to
    // every face so the stones keep their shape.
    vec2 pivot = aFlags.yz;
    float phase = dot(pivot, vec2(1.41, 2.23));
    float turn = uTime * (0.17 + 0.09 * sin(phase));
    float c = cos(turn), s = sin(turn);
    mat2 spin = mat2(c, s, -s, c);
    worldPos.xz = pivot + spin * (aPos.xz - pivot);
    normal.xz = spin * normal.xz;
    worldPos.y += 0.71 * sin(phase + uTime * 0.54) + 0.37 * cos(phase * 2.19 - uTime * 0.21);
  }
  if (aFlags.x > 2.5) {
    // Blades share a root, site trim shares a centroid. Cull the triangle on
    // cratered soil without disabling early depth rejection for all terrain.
    vec2 root = vec2(aUv.x, aFlags.z);
    if (textureLod(uInfluenceTex, root / uMapWorldSize, 0.0).g > 0.012) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }
    if (aUv.y > 0.5) {
      // Gusts run through the grass in the same direction as lake swells.
      // Taller leaves bend farther. Shorten blades locally under the build grid.
      vec2 crosswind = vec2(-uGrassWind.y, uGrassWind.x);
      float along = dot(root, uGrassWind);
      float across = dot(root, crosswind);
      float breeze = sin(along * 0.47 + across * 0.17 - uTime * 1.86);
      float flutter = sin(along * 1.22 - across * 0.83 - uTime * 3.21);
      float gust = 0.5 + 0.5 * sin(along * 0.22 - uTime * 0.97 + breeze);
      float press = uShowPlacementGrid * (1.0 - smoothstep(6.0, 13.0, distance(root, uPlacementCenter)));
      float lean = 0.12 + gust * 0.26 + breeze * 0.09 + flutter * 0.05;
      worldPos.xz += (uGrassWind * lean + crosswind * flutter * 0.064)
                   * (1.0 + uWeatherWetness * 0.37) * aFlags.y;
      worldPos.y -= aFlags.y * (0.5 * lean * lean + 0.85 * press);
    }
  }
  if(aFlags.x == -10.0 || aFlags.x == -12.0){
    float phase=6.2831853*aFlags.z;
    worldPos.xyz+=vec3(sin(uTime*.058+phase)*15.,cos(uTime*.064+phase)*7.,sin(uTime*.043+phase)*8.);
  }
  if (uPentadLift.y > 0. && aFlags.x < 0.) {
    float lift = uPentadLift.x;
    // The skyline is exaggerated for the orbital view. At street scale
    // keep the spires on their radial footings and the blocks on their pads.
    float low = 1. - smoothstep(.02, .32, lift);
    if (aFlags.x == -9.) worldPos.xyz = mix(worldPos.xyz, aNormal * 831., .76 * low);
    if (aFlags.x == -11.) worldPos.xyz -= aNormal * (.56 * low * aUv.x);
    // Release the material in the well as the shelf clears it. The tallest
    // ejecta would otherwise start hundreds of units above the district.
    if (aFlags.x == -10.) worldPos.y -= 830. * (1. - smoothstep(0., .47, lift));
    if (aFlags.x == -12.) worldPos.y -= 180. * (1. - smoothstep(0., .26, lift));
    if (aFlags.x >= -5.) {
      // Loose wards pick up the orbit a beat late. Every vertex on a ward
      // gets the same lag from its pivot, including the lowest pieces.
      float lag = smoothstep(0., .22, lift) * (1. - smoothstep(.26, .92, lift));
      float phase = sin(dot(aFlags.yz, vec2(.193, .647)));
      if (aFlags.x == -5.) worldPos.y -= (61. + phase * 38.) * lag;
      if (aFlags.x == -3.) worldPos.y -= (39. + phase * 32.) * lag;
      if (aFlags.x == -1.) worldPos.y -= 16. * lag * smoothstep(4., 19., -worldPos.y);
    }
  }
  // Homeworld materials and lighting use planet-local coordinates. Only
  // the projected geometry and the view-space normal follow its rotation.
  vWorldPos = worldPos.xyz;
  vWorldNormal = safeNormalize(normal);
  bool posed = aFlags.x <= -7.0 && uVesperPose[3][3] > .5;
  if (posed) {
    worldPos = uVesperPose * worldPos;
    normal = normalize(mat3(uVesperPose)*normal);
  } else if (aFlags.x <= -7.0) {
    if (uPentadLift.y > 0.) {
      vec2 offset = (.5 * uMapWorldSize - uHomeworldOrigin.xz) * uPentadLift.y;
      vec3 pole = normalize(vec3(offset.x, -uHomeworldOrigin.y, offset.y));
      worldPos.xyz = turnPole(worldPos.xyz, pole);
      normal = turnPole(normal, pole);
    }
    worldPos.xyz += uHomeworldOrigin;
  }
  vec4 viewPos = uView * worldPos;
  vViewPos = viewPos.xyz;
  vViewNormal = safeNormalize(mat3(uView) * normal);
  vUv = aUv;
  vColor = aColor;
  vFlags = aFlags;
  if (aFlags.x > 2.5) vFlags.y = 0.04;
  gl_Position = uViewProj * worldPos;
  if (aFlags.x <= -7.0 && !posed) {
    // Project the distant shell with its own far plane. Pulling it toward
    // the eye also pulls nearby ejecta above the terrain at maximum zoom.
    // Keep x, y and w for the original perspective and parallax.
    float farOrbit = mix(4096., 8192., uPentadLift.y);
    gl_Position.z = gl_Position.w - 2.0 * (1.0 - gl_Position.w / farOrbit);
  }
}

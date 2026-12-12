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
uniform float uShowPlacementGrid;
uniform vec2 uPlacementCenter;

out vec3 vWorldPos;
out vec3 vWorldNormal;
out vec3 vViewPos;
out vec3 vViewNormal;
out vec2 vUv;
out vec3 vColor;
out vec3 vFlags;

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
    // All vertices of a blade use its root. Cull the entire triangle on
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
  // Homeworld materials use planet-local coordinates before translation.
  vWorldPos = worldPos.xyz;
  if(aFlags.x <= -7.0)worldPos.xyz+=vec3(uMapWorldSize*.5+733.,-2116.,uMapWorldSize*.5-159.);
  vec4 viewPos = uView * worldPos;
  vWorldNormal = safeNormalize(normal);
  vViewPos = viewPos.xyz;
  vViewNormal = safeNormalize(mat3(uView) * normal);
  vUv = aUv;
  vColor = aColor;
  vFlags = aFlags;
  if (aFlags.x > 2.5) vFlags.y = 0.04;
  gl_Position = uViewProj * worldPos;
  if (aFlags.x <= -7.0) {
    // Project the distant shell with its own far plane. Pulling it toward
    // the eye also pulls nearby ejecta above the terrain at maximum zoom.
    // Keep x, y and w for the original perspective and parallax.
    const float farOrbit = 4096.0;
    gl_Position.z = gl_Position.w - 2.0 * (1.0 - gl_Position.w / farOrbit);
  }
}

#version 300 es
precision highp float;

// Everything below the board: the cut edge, the islands and the homeworld (negative vFlags.x). It is a
// program of its own because Apple's Metal compiler crashes on it together with the ground in Firefox,
// and then no ground is drawn at all.
in vec3 vWorldPos;
in vec3 vWorldNormal;
in vec3 vViewPos;
in vec3 vViewNormal;
in vec2 vUv;
in vec3 vColor;
in vec3 vFlags;

uniform sampler2D uNoiseTex;
uniform vec3 uHomeworldStone;
uniform vec2 uPentadLift;

#define GROUND_RECEIVER
// @include ./commonLighting.glsl
// @include ./terrainMaterial.glsl

layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outNormalDepthId;
layout(location = 2) out vec4 outEmissive;

// @include ./worldRim.glsl

void main() {
  // Taken before the first branch, like in terrainCel.frag.
  vec3 worldPosDx = dFdx(vWorldPos);
  vec3 worldPosDy = dFdy(vWorldPos);
  // World units under one pixel. Ink fades and widens with it, so fine lines never alias.
  float inkPixel = 0.5 * (length(worldPosDx) + length(worldPosDy));
  vec3 viewN = safeNormalize(vViewNormal);
  float linDepth = clamp(length(vViewPos) / 160.0, 0.0, 1.0);
  if(vFlags.x<=-7.0){
    shadeHomeworld(viewN, worldPosDx, worldPosDy);
    return;
  }
  if(vFlags.x == -5.0){
    // Fictional derelict districts tumble together around a common pivot.
    // No light or map samples from the match reach these detached islands.
    vec3 n=safeNormalize(vWorldNormal);
    float light=dot(n,vec3(-.31,.68,.62));
    float rim=1.0-abs(dot(viewN,safeNormalize(-vViewPos)));
    vec3 glow=vColor*vUv.x*(.83+.15*sin(uTime*1.31+vFlags.y));
    vec3 color=vColor*(.48+.24*step(-.11,light)+.35*step(.54,light))
              +vec3(.024,.055,.115)*(.56+1.43*rim)+glow*.74;
    outColor=vec4(clamp(color,0.,1.),1.);
    outNormalDepthId=vec4(viewN.xy*.5+.5,linDepth,.0);
    outEmissive=vec4(glow*.51,.0);
    return;
  }
  shadeWorldRim(viewN, linDepth, worldPosDx, worldPosDy, inkPixel);
}

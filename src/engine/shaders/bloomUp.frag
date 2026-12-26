#version 300 es
precision highp float;

// One step back up the bloom chain: a 3x3 tent, blended over the sharper picture already there.
in vec2 vUv;

uniform sampler2D uTex;
uniform vec2 uTexelSize;
uniform float uShare; // how much of the result this smaller picture makes up

out vec4 outColor;

void main() {
  vec4 d = uTexelSize.xyxy * vec4(1.0, 1.0, -1.0, 0.0);
  vec3 sum = texture(uTex, vUv).rgb * 4.0;
  sum += (texture(uTex, vUv - d.xw).rgb + texture(uTex, vUv + d.xw).rgb
        + texture(uTex, vUv - d.wy).rgb + texture(uTex, vUv + d.wy).rgb) * 2.0;
  sum += texture(uTex, vUv - d.xy).rgb + texture(uTex, vUv + d.xy).rgb
       + texture(uTex, vUv - d.zy).rgb + texture(uTex, vUv + d.zy).rgb;
  outColor = vec4(sum / 16.0, uShare);
}

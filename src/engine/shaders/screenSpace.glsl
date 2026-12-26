// Finding places in the scene again from the normals and distances the scene pass left behind.
uniform sampler2D uNormalDepthIdTex;
uniform vec2 uViewRay; // half the width and height of the view, one unit in front of the camera

// Only the clear can have both encoded normal components this low.
bool isSpace(vec4 surface) {
  return surface.x + surface.y < 0.125 || surface.z > 0.985;
}

vec3 decodeViewNormal(vec2 enc) {
  vec2 xy = enc * 2.0 - 1.0;
  return vec3(xy, sqrt(max(0.0, 1.0 - dot(xy, xy))));
}

vec4 surfaceAt(vec2 uv) {
  vec2 size = vec2(textureSize(uNormalDepthIdTex, 0));
  return texelFetch(uNormalDepthIdTex, ivec2(clamp(uv * size, vec2(0.0), size - 1.0)), 0);
}

vec3 viewPosition(vec2 uv, float distance160) {
  return normalize(vec3((uv * 2.0 - 1.0) * uViewRay, -1.0)) * (distance160 * 160.0);
}

vec2 viewToUv(vec3 p) {
  return p.xy / (-p.z * uViewRay) * 0.5 + 0.5;
}

float ignNoise(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}

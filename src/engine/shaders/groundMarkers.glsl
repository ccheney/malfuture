// Four light catches with open space between them. Small secondary ticks
// indicate the reach of a hazard without washing over the units inside it.
void shadeGroundMarker(vec2 uv, inout vec3 col, inout float alpha) {
  vec2 q = abs(2.0*uv-1.0);
  float a = max(q.x,q.y);
  float b = min(q.x,q.y);
  float aa = clamp(fwidth(a),0.009,0.075);
  float flank = abs(a - 0.79 - b*0.49);
  float taper = 1.0 - smoothstep(0.0,0.26,b);
  float point = taper*(1.0-smoothstep(0.009,0.022+aa,flank));
  float trail = taper*(1.0-smoothstep(0.0,0.16,flank));
  float tick = (1.0-smoothstep(0.0,aa+0.035,a-b)) *
               (1.0-smoothstep(0.0,0.105,abs(a+b-1.31)));
  col = mix(vColor,vec3(1.0),0.29*point+0.14*tick);
  alpha *= point*0.62 + trail*0.23 + tick*0.41;
}

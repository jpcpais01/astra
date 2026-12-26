vec3 refract2(vec3 d){
  float alt = asin(clamp(d.y, -1., 1.)) / D2R;
  if (alt < -1.5) return d;
  float R = 1.02 / tan((alt + 10.3/(alt + 5.11)) * D2R) / 60.;
  float a2 = (alt + R) * D2R;
  vec2 h = normalize(d.xz + vec2(1e-6));
  return vec3(h.x * cos(a2), sin(a2), h.y * cos(a2));
}

#include common
in vec2 vP; in vec3 vDir;
uniform sampler2D uTex; uniform float uFade; uniform vec3 uFloor; uniform float uK; uniform float uGround; uniform float uClouds;
void main(){
  vec3 d = normalize(vDir); float alt = asin(clamp(d.y, -1., 1.));
  if (alt < 0. || (uGround > 0.5 && alt < horizonDeg(atan(d.x, -d.z))*D2R)) discard;
  vec3 c = texture(uTex, vec2(vP.x*0.5 + 0.5, 0.5 - vP.y*0.5)).rgb;
  // take away the photograph's own sky, so only the object's light is added to ours
  c = max(c - uFloor, 0.) / (1. - uFloor);
  c = c * (0.35 + 0.65*smoothstep(0., 0.35, max(c.r, max(c.g, c.b))));
  float edge = 1. - smoothstep(0.55, 0.98, length(vP));
  float air = pow(10., -0.4*uK*(airmass(max(alt, 1.*D2R)) - 1.));
  float cloud = uClouds > 0.5 ? cloudAt(d) : 0.;
  fragColor = vec4(nightRed(c * edge * uFade * air * (1. - cloud)), 1.);
}

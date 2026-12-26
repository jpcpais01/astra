#include common
// greys out the sky beyond what can be seen from this spot
in vec3 vDir;
uniform sampler2D uView; // one texel per degree of azimuth: lowest and highest visible altitude over 90 degrees
uniform float uGround; uniform float uPx;
float open(float az, float alt){
  int i = int(mod(floor(az/D2R), 360.));
  vec2 v = texelFetch(uView, ivec2(i, 0), 0).rg * 90.;
  return v.y > v.x && alt/D2R >= v.x - 0.2 && alt/D2R <= v.y + 0.2 ? 1. : 0.;
}
void main(){
  vec3 d = normalize(vDir);
  float alt = asin(clamp(d.y, -1., 1.)), az = atan(d.x, -d.z);
  if (alt < 0. || (uGround > 0.5 && alt < horizonDeg(az)*D2R)) discard;
  // sample around the pixel, for smooth edges and a fine outline
  float py = fwidth(alt), px = min(fwidth(alt) / max(cos(alt), 0.02), 0.2);
  float s = 0., lo = 1., hi = 0.;
  for (int i = 0; i < 8; i++) {
    float t = float(i) * PI / 4.; float o = open(az + cos(t)*px, alt + sin(t)*py);
    s += o / 8.; lo = min(lo, o); hi = max(hi, o);
  }
  float line = (hi - lo) * 0.22;
  float a = (1. - s) * 0.86;
  // fine diagonal hatching, so it reads as closed off even against a bright sky
  float h = abs(fract((gl_FragCoord.x + gl_FragCoord.y) / (uPx * 11.)) - 0.5) * 11. * 1.414;
  float hatch = (1. - smoothstep(0.35, 0.95, h)) * 0.05;
  fragColor = vec4(nightRed(vec3(0.105 + hatch) * a + line), a);
}

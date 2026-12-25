#include common
in vec3 vColor; in float vI; in float vSize; in float vHalo;
void main(){
  vec2 p = gl_PointCoord * 2. - 1.;
  float r = length(p) * 2.3 * (1. + vHalo); // in units of the core radius
  float core = exp(-r*r*1.3);
  float halo = exp(-r*1.25) * (0.12 + 0.18*vHalo) * clamp(vI - 0.5, 0., 1.5);
  float spikes = (exp(-abs(p.x)*46.) + exp(-abs(p.y)*46.)) * exp(-r*0.55) * 0.14 * vHalo;
  float a = (core + halo + spikes) * vI;
  if (a < 0.002) discard;
  fragColor = vec4(nightRed(vColor * a), 1.);
}

#include common
#include sky
uniform float uGain; uniform float uGround; uniform float uClouds;
in vec2 vUV; in vec3 vInfo; in vec3 vDir; in float vPx;
float profile(int ty, vec2 p, float seed){
  float r = length(p);
  if (ty == 0) { // galaxy: exponential disc and a bright nucleus
    return (exp(-2.8*r) + 3.0*exp(-r*r/0.0036)) * smoothstep(1.7, 1.2, r);
  }
  if (ty == 1) { // globular: King-like core and halo
    return pow(1. + r*r/0.0225, -1.5) * smoothstep(1.25, 0.9, r);
  }
  if (ty == 4) { // planetary: a small brightened shell
    return (0.55 + 0.45*smoothstep(0.2, 0.9, r)) * smoothstep(1.0, 0.82, r);
  }
  // nebulae and remnants: clumpy, wispy gas
  vec2 q = p*1.6 + seed*37.;
  float n = fbm(q + 0.6*vec2(fbm(q*1.7 + 3.1), fbm(q*1.7 + 9.4)));
  float env = exp(-3.*r*r) * smoothstep(1.35, 0.95, r);
  if (ty == 5) { float f = 1. - abs(n*2. - 1.); return env * (0.15 + pow(f, 6.) * 3.); }
  return env * (0.3 + 1.5*smoothstep(0.3, 0.8, n)) * (1. + 2.5*exp(-r*r*14.));
}
void main(){
  int ty = int(vInfo.y + 0.5);
  float f = profile(ty, vUV, vInfo.z);
  if (f < 1e-4) discard;
  vec3 d = normalize(vDir);
  float alt = asin(clamp(d.y, -1., 1.));
  float az = atan(d.x, -d.z);
  if (alt < 0. || (uGround > 0.5 && alt < horizonDeg(az)*D2R)) discard;
  float ext = pow(10., -0.4*uK*airmass(max(alt, 0.5*D2R)));
  float cl = uClouds > 0.5 ? cloudAt(d) : 0.;
  vec3 tint = ty == 0 ? vec3(1.0, 0.9, 0.78) : ty == 1 ? vec3(1.0, 0.93, 0.82) : ty == 3 ? vec3(0.62, 0.76, 1.0) : ty == 4 ? vec3(0.6, 0.98, 0.92) : vec3(0.82, 1.0, 0.9); // emission glow reads grey-green to the eye (OIII, H-beta)
  // objects smaller than a pixel or two are drawn by the overlay, not smeared here
  float res = smoothstep(0.6, 2.0, vPx);
  vec3 Lobj = tint * vInfo.x * f * ext * (1. - cl) * uGain * res;
  vec3 Lsky = skyNL(d);
  vec3 add = toSRGB(tonemap(Lsky + Lobj)) - toSRGB(tonemap(Lsky));
  fragColor = vec4(nightRed(max(add, vec3(0.))), 1.);
}

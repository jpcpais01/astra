#define PI 3.14159265359
#define D2R 0.01745329252
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.-2.*f);
  return mix(mix(hash12(i), hash12(i+vec2(1,0)), u.x), mix(hash12(i+vec2(0,1)), hash12(i+vec2(1,1)), u.x), u.y); }
float fbm(vec2 p){ float a = .5, s = 0.; mat2 r = mat2(1.6,1.2,-1.2,1.6); for(int i=0;i<5;i++){ s += a*vnoise(p); p = r*p; a *= .5; } return s; }
float airmass(float altRad){ float h = max(altRad/D2R, 0.); return 1. / (sin(h*D2R) + 0.50572*pow(h + 6.07995, -1.6364)); }
// skyline heights in degrees, sampled on a circle so they join up all the way round: distant hills, and nearer land with trees
float hillsDeg(float az){ return 0.5 + 2.1*vnoise(vec2(cos(az), sin(az))*2.6 + 11.) + 0.5*vnoise(vec2(cos(az), sin(az))*9. + 5.); }
float landDeg(float az){
  vec2 c = vec2(cos(az), sin(az));
  float wood = smoothstep(0.35, 0.7, vnoise(c*7. + 31.));
  return 0.35 + 0.8*vnoise(c*4. + 23.) + wood*(0.28 + 0.42*vnoise(c*70.) + 0.2*vnoise(c*210.)) + 0.05*vnoise(c*160.);
}
float horizonDeg(float az){ return max(hillsDeg(az), landDeg(az)); }
// cloud density towards a world direction (y up)
uniform float uCloud; uniform float uCloudTime; uniform vec2 uWind;
float cloudAt(vec3 d){
  if (uCloud < 0.02) return 0.;
  float y = max(d.y, 0.02);
  vec2 p = d.xz / (y + 0.06) * 1.25 + uWind * uCloudTime;
  float n = fbm(p) + 0.35*fbm(p*3.1 + 7.);
  float cov = clamp(uCloud, 0., 1.);
  float th = mix(1.25, 0.25, cov);
  float c = smoothstep(th - 0.08, th + 0.22, n);
  c = max(c, smoothstep(0.85, 1.0, cov));
  // denser toward the horizon (we look through more of the layer)
  return clamp(c * (1. + (1.-smoothstep(0.0, 0.35, d.y)) * cov * 0.8), 0., 1.);
}
vec3 toSRGB(vec3 c){ return mix(c*12.92, 1.055*pow(c, vec3(1./2.4)) - 0.055, step(0.0031308, c)); }
// night vision: everything as deep red light, to keep the eyes dark-adapted
uniform float uRed;
vec3 nightRed(vec3 c){ return uRed > 0.5 ? vec3(max(c.r, max(c.g, c.b)) * 0.85, 0., 0.) : c; }

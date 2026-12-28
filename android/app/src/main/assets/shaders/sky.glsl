uniform vec3 uSunDir; uniform vec3 uMoonDir; uniform float uMoonPhase; uniform float uMoonThrough;
uniform float uK; uniform float uNatNL; uniform float uArtNL; uniform float uTwNL; uniform float uSunAlt; uniform float uAdapt;
uniform sampler2D uDome; uniform float uDomeNL;
const vec3 colNat = vec3(0.58, 0.66, 0.92);
// town light: near neutral overhead, warm where it is thick near the horizon
const vec3 colArt = vec3(1.0, 0.72, 0.46);
vec3 artColor(float alt){ return mix(colArt, vec3(0.70, 0.73, 0.80), smoothstep(0., 0.75, alt)); }
float moonNL(vec3 d){
  if (uMoonThrough <= 0.) return 0.;
  float a = abs(uMoonPhase);
  float I = pow(10., -0.4*(3.84 + 0.026*a + 4e-9*a*a*a*a));
  float rho = max(acos(clamp(dot(d, uMoonDir), -1., 1.))/D2R, 0.3);
  float f = pow(10., 5.36)*(1.06 + pow(cos(rho*D2R), 2.)) + pow(10., 6.15 - rho/40.);
  float zt = acos(clamp(max(d.y, 0.0), -1., 1.));
  float Xt = 1./sqrt(1. - 0.96*pow(sin(min(zt, 1.5707)), 2.));
  return f * I * uMoonThrough * (1. - pow(10., -0.4*uK*Xt));
}
// light domes of towns and cities around the site: azimuth × altitude table built from the light-pollution map
float domeNL(float az, float alt){
  if (uDomeNL <= 0.) return 0.;
  float u = fract(az / (2.*PI) + 1.);
  float v = clamp(max(alt, 0.) / (40.*D2R), 0., 1.);
  float t = texture(uDome, vec2(u, v*0.97 + 0.015)).r;
  return t * t * uDomeNL;
}
vec3 skyNL(vec3 d){
  float alt = asin(clamp(d.y, -1., 1.));
  float az = atan(d.x, -d.z);
  float X = min(airmass(max(alt, 3.*D2R)), 12.);
  // airglow brightens towards the horizon (van Rhijn), peaking a few degrees up
  float Lnat = uNatNL * mix(1., X, 0.55);
  float Lart = uArtNL * mix(1., X, 0.5);
  vec3 L = colNat*Lnat + artColor(alt)*(Lart + domeNL(az, alt));
  if (uTwNL > 0.) {
    float cosSun = dot(d, uSunDir);
    float sunAz = atan(uSunDir.x, -uSunDir.z);
    float dAz = abs(mod(az - sunAz + PI, 2.*PI) - PI);
    float low = 1. - smoothstep(0., 0.6, max(d.y, 0.));
    float glow = 1. + 2.6*exp(-dAz*1.4) * low;
    float horizon = mix(1., X, 0.35);
    vec3 warm = vec3(1.0, 0.52, 0.26), blue = vec3(0.30, 0.52, 1.0);
    float warmth = exp(-dAz*1.1) * (1. - smoothstep(0.0, 0.35, max(d.y, 0.))) * smoothstep(-0.2, -0.02, uSunDir.y + 0.1);
    vec3 tc = mix(blue, warm, clamp(warmth*1.2, 0., 1.));
    float day = smoothstep(-2., 2., uSunAlt); // eased in, so sunrise has no jump
    if (day > 0.) {
      // daylight: deep blue overhead, paler towards the horizon, a bright aureole around the Sun
      float hz = 1. - smoothstep(0., 0.45, max(d.y, 0.));
      tc = mix(tc, mix(vec3(0.26, 0.48, 1.0), vec3(0.78, 0.86, 1.0), hz*0.85), day);
      glow = mix(glow, 1. + 1.2*hz + 1.3*exp(-acos(clamp(cosSun,-1.,1.))*3.2), day);
      horizon = mix(horizon, 1., day);
    }
    L += tc * uTwNL * glow * horizon;
    L += smoothstep(-3., 1., uSunAlt) * vec3(1., .9, .75) * uTwNL * 6. * exp(-acos(clamp(cosSun,-1.,1.))*6.);
  }
  L += vec3(0.62, 0.74, 1.0) * moonNL(d);
  return L;
}
// tone map: partial dark adaptation, then mesopic desaturation
vec3 tonemap(vec3 L){
  vec3 col = 1. - exp(-L / uAdapt);
  float sat = mix(0.72, 1.0, smoothstep(-10., 0., uSunAlt));
  return mix(vec3(dot(col, vec3(0.2126, 0.7152, 0.0722))), col, sat);
}

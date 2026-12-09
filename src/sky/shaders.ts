// GLSL for the planetarium. Everything is computed in physical luminance (nanoLamberts) and tone-mapped with a partial
// dark adaptation, so light pollution, moonlight and twilight wash out the Milky Way and faint stars the way the eye sees it.

export const COMMON = /* glsl */ `
#define PI 3.14159265359
#define D2R 0.01745329252
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.-2.*f);
  return mix(mix(hash12(i), hash12(i+vec2(1,0)), u.x), mix(hash12(i+vec2(0,1)), hash12(i+vec2(1,1)), u.x), u.y); }
float fbm(vec2 p){ float a = .5, s = 0.; mat2 r = mat2(1.6,1.2,-1.2,1.6); for(int i=0;i<5;i++){ s += a*vnoise(p); p = r*p; a *= .5; } return s; }
float airmass(float altRad){ float h = max(altRad/D2R, 0.); return 1. / (sin(h*D2R) + 0.50572*pow(h + 6.07995, -1.6364)); }
// tree-line / hills silhouette in degrees, same formula as horizonProfile() in SkyView.ts
float horizonDeg(float az){ return max(0.25, 0.9 + 0.55*sin(3.*az+1.3) + 0.4*sin(7.*az+0.4)*sin(2.*az) + 0.22*sin(23.*az+2.1) + 0.12*sin(57.*az)); }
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
`;

export const ATMOS_VERT = /* glsl */ `
varying vec3 vDir;
void main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.); gl_Position = p.xyww; }
`;

// Physical sky luminance (nL) towards a world direction, shared by the sky dome and the deep-sky glow layer.
export const SKY = /* glsl */ `
uniform vec3 uSunDir; uniform vec3 uMoonDir; uniform float uMoonPhase; uniform float uMoonUp;
uniform float uK; uniform float uNatNL; uniform float uArtNL; uniform float uTwNL; uniform float uSunAlt; uniform float uAdapt;
uniform sampler2D uDome; uniform float uDomeNL;
const vec3 colNat = vec3(0.58, 0.66, 0.92);
const vec3 colArt = vec3(0.86, 0.74, 0.64);
float moonNL(vec3 d){
  if (uMoonUp < 0.5) return 0.;
  float a = abs(uMoonPhase);
  float I = pow(10., -0.4*(3.84 + 0.026*a + 4e-9*a*a*a*a));
  float rho = max(acos(clamp(dot(d, uMoonDir), -1., 1.))/D2R, 0.3);
  float f = pow(10., 5.36)*(1.06 + pow(cos(rho*D2R), 2.)) + pow(10., 6.15 - rho/40.);
  float zm = acos(clamp(uMoonDir.y, -1., 1.)); float zt = acos(clamp(max(d.y, 0.0), -1., 1.));
  float Xm = 1./sqrt(1. - 0.96*pow(sin(min(zm, 1.5707)), 2.)); float Xt = 1./sqrt(1. - 0.96*pow(sin(min(zt, 1.5707)), 2.));
  return f * I * pow(10., -0.4*uK*Xm) * (1. - pow(10., -0.4*uK*Xt));
}
// light domes of towns and cities around the site: azimuth × altitude table built from the light-pollution map
float domeNL(float az, float alt){
  if (uDomeNL <= 0.) return 0.;
  float u = fract(az / (2.*PI) + 1.);
  float v = clamp(max(alt, 0.) / (40.*D2R), 0., 1.);
  float t = texture2D(uDome, vec2(u, v*0.97 + 0.015)).r;
  return t * t * uDomeNL;
}
vec3 skyNL(vec3 d){
  float alt = asin(clamp(d.y, -1., 1.));
  float az = atan(d.x, -d.z);
  float X = min(airmass(max(alt, 3.*D2R)), 12.);
  // airglow brightens towards the horizon (van Rhijn), peaking a few degrees up
  float Lnat = uNatNL * mix(1., X, 0.55);
  float Lart = uArtNL * mix(1., X, 0.5);
  vec3 L = colNat*Lnat + colArt*(Lart + domeNL(az, alt));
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
    if (uSunAlt > 0.) {
      // daylight: deep blue overhead, paler towards the horizon, a bright aureole around the Sun
      float hz = 1. - smoothstep(0., 0.45, max(d.y, 0.));
      tc = mix(vec3(0.26, 0.48, 1.0), vec3(0.78, 0.86, 1.0), hz*0.85);
      glow = 1. + 1.2*hz + 1.3*exp(-acos(clamp(cosSun,-1.,1.))*3.2);
      horizon = 1.;
    }
    L += tc * uTwNL * glow * horizon;
    if (uSunAlt > -1.) L += vec3(1., .9, .75) * uTwNL * 6. * exp(-acos(clamp(cosSun,-1.,1.))*6.);
  }
  L += vec3(0.62, 0.74, 1.0) * moonNL(d);
  return L;
}
// tone map: partial dark adaptation, then mesopic desaturation
vec3 tonemap(vec3 L){
  vec3 col = 1. - exp(-L / uAdapt);
  float sat = mix(0.62, 1.0, smoothstep(-10., 0., uSunAlt));
  return mix(vec3(dot(col, vec3(0.2126, 0.7152, 0.0722))), col, sat);
}
`;

export const ATMOS_FRAG = /* glsl */ `
${COMMON}
${SKY}
varying vec3 vDir;
uniform mat3 uWorldToGal;
uniform sampler2D uMW; uniform float uMWnl; uniform float uMWon;
uniform float uGround; uniform float uAtmos; uniform float uClouds;

void main(){
  vec3 d = normalize(vDir);
  float alt = asin(clamp(d.y, -1., 1.));
  float az = atan(d.x, -d.z);
  float ext = pow(10., -0.4*uK*airmass(max(alt, 0.5*D2R)));
  float cosSun = dot(d, uSunDir);

  vec3 L = skyNL(d);

  // Milky Way behind the air: physical surface brightness, dimmed by extinction
  if (uMWon > 0.5 && d.y > -0.05) {
    vec3 g = uWorldToGal * d;
    float lon = atan(g.y, g.x); float lat = asin(clamp(g.z, -1., 1.));
    vec2 uv = vec2(0.5 - lon/(2.*PI), 0.5 + lat/PI);
    vec3 mw = pow(texture2D(uMW, uv).rgb, vec3(2.2));
    // the map carries a grey floor of unresolved faint stars that the sky model already counts
    mw = max(mw - vec3(0.010), vec3(0.));
    L += mw * uMWnl * ext;
  }

  // sun disc
  if (uSunAlt > -1. && cosSun > cos(0.27*D2R)) L += vec3(1e9) * ext;

  // clouds: lit from below by city light, by the Moon and by twilight
  float c = uClouds > 0.5 ? cloudAt(d) : 0.;
  if (c > 0.) {
    float dome = domeNL(az, max(alt, 0.05));
    float mn = moonNL(vec3(d.x, max(d.y, 0.2), d.z));
    float lit = (uArtNL + dome) * 3.2 + uNatNL * 0.6 + mn * 0.9 + uTwNL * 0.9;
    vec3 cc = (colArt * (uArtNL + dome) * 3.2 + colNat * (uNatNL*0.6 + uTwNL*0.9) + vec3(0.8, 0.85, 1.0) * mn * 0.9) / max(lit, 1e-6);
    float shade = 0.75 + 0.35*fbm(d.xz/(max(d.y,0.02)+0.06)*2.4 + uWind*uCloudTime*1.3);
    L = mix(L, cc * lit * shade, c);
  }

  // ground: a soft silhouette of hills and trees, faintly lit by the sky and towns
  float hz = horizonDeg(az) * D2R;
  if (uGround > 0.5 && alt < hz) {
    float lum = (uNatNL + uArtNL*1.4 + domeNL(az, 0.)*0.5 + uTwNL*0.25 + moonNL(vec3(d.x, 0.15, d.z))*0.15) * 0.035;
    vec3 gc = mix(vec3(0.35, 0.32, 0.45), vec3(0.7, 0.55, 0.42), clamp(uArtNL/(uArtNL+uNatNL+1.), 0., 1.));
    float rim = smoothstep(hz - 0.6*D2R, hz, alt);
    L = mix(gc * lum, L * 0.55, rim * 0.6);
  } else if (alt < 0. && uGround < 0.5) {
    L *= 0.4;
  }

  if (uAtmos < 0.5) L = vec3(uNatNL) * (alt < 0. ? 0.3 : 1.) * vec3(0.5, 0.55, 0.8);

  vec3 col = tonemap(L);
  // a whisper of blue in deep night so black never looks dead
  col += vec3(0.0006, 0.0008, 0.0022);
  gl_FragColor = vec4(toSRGB(col), 1.);
}
`;

// atmospheric refraction lifts everything near the horizon (Bennett), applied to a true-altitude world direction
export const REFRACT = /* glsl */ `
vec3 refract2(vec3 d){
  float alt = asin(clamp(d.y, -1., 1.)) / D2R;
  if (alt < -1.5) return d;
  float R = 1.02 / tan((alt + 10.3/(alt + 5.11)) * D2R) / 60.;
  float a2 = (alt + R) * D2R;
  vec2 h = normalize(d.xz + vec2(1e-6));
  return vec3(h.x * cos(a2), sin(a2), h.y * cos(a2));
}
`;

export const STAR_VERT = /* glsl */ `
${COMMON}
${REFRACT}
attribute float aMag; attribute vec3 aColor;
uniform float uLimit; uniform float uBase; uniform float uK; uniform float uTime; uniform float uTwinkle; uniform float uMaxSize; uniform float uGround; uniform float uClouds; uniform float uBright;
varying vec3 vColor; varying float vI; varying float vSize; varying float vHalo;
void main(){
  vec3 d = refract2(normalize((modelMatrix * vec4(position, 1.)).xyz));
  float alt = asin(clamp(d.y, -1., 1.));
  float az = atan(d.x, -d.z);
  float X = airmass(max(alt, 0.3*D2R));
  float m = aMag + uK * X;
  float L = pow(10., -0.4*(m - uLimit));
  // scintillation grows with airmass; each star flickers on its own clock
  float ph = fract(aMag*97.31 + position.x*53.7);
  float scint = 1. + uTwinkle * clamp((X - 1.)/4., 0.08, 1.) * (sin(uTime*(8. + ph*14.) + ph*311.) * 0.5 + sin(uTime*(19. + ph*9.) + ph*71.)*0.3);
  // fade in around the limit so faint stars dust the sky instead of popping
  float vis = smoothstep(0.28, 1.25, L);
  if (uGround > 0.5 && alt < horizonDeg(az)*D2R) vis = 0.;
  if (alt < -0.5*D2R) vis = 0.;
  if (uClouds > 0.5) vis *= 1. - cloudAt(d);
  vI = vis * clamp(0.55 * pow(L, 0.42), 0.0, 3.2) * scint * uBright;
  float s = uBase * (1.0 + 0.62*pow(max(L, 0.), 0.2));
  vSize = clamp(s, 1.1, uMaxSize);
  // only bright stars show colour: faint light is seen by rods
  float sat = clamp((L - 2.) / 30., 0., 1.);
  vColor = mix(vec3(1.), aColor, 0.3 + 0.6*sat);
  vHalo = clamp((L - 25.) / 400., 0., 1.);
  gl_PointSize = vI > 0.002 ? vSize * (3.0 + 3.0*vHalo) : 0.;
  gl_Position = projectionMatrix * viewMatrix * vec4(d, 1.);
}
`;

export const STAR_FRAG = /* glsl */ `
varying vec3 vColor; varying float vI; varying float vSize; varying float vHalo;
void main(){
  vec2 p = gl_PointCoord * 2. - 1.;
  float r = length(p) * 2.3 * (1. + vHalo); // in units of the core radius
  float core = exp(-r*r*1.3);
  float halo = exp(-r*1.25) * (0.12 + 0.18*vHalo) * clamp(vI - 0.5, 0., 1.5);
  float spikes = (exp(-abs(p.x)*46.) + exp(-abs(p.y)*46.)) * exp(-r*0.55) * 0.14 * vHalo;
  float a = (core + halo + spikes) * vI;
  if (a < 0.002) discard;
  gl_FragColor = vec4(vColor * a, 1.);
}
`;

export const LINE_VERT = /* glsl */ `
${COMMON}
${REFRACT}
uniform float uGround;
varying float vA;
void main(){
  vec3 d = refract2(normalize((modelMatrix * vec4(position, 1.)).xyz));
  float alt = asin(clamp(d.y, -1., 1.));
  vA = smoothstep(-1.*D2R, 2.*D2R, alt);
  gl_Position = projectionMatrix * viewMatrix * vec4(d, 1.);
}
`;
export const LINE_FRAG = /* glsl */ `
uniform vec3 uColor; uniform float uAlpha; varying float vA;
void main(){ gl_FragColor = vec4(uColor * uAlpha * vA, 1.); }
`;

// shaded disc of a body (Moon, planets): texture, phase, earthshine and limb darkening
export const DISC_VERT = /* glsl */ `
varying vec2 vUv;
void main(){ vUv = uv * 2. - 1.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }
`;
export const DISC_FRAG = /* glsl */ `
${COMMON}
varying vec2 vUv;
uniform sampler2D uTex; uniform vec3 uSunV; uniform vec3 uNorthV; uniform vec3 uToCamV; uniform float uGain; uniform float uEarthshine; uniform float uAlpha; uniform vec3 uTint;
uniform float uQuad; uniform sampler2D uRing; uniform float uHasRing; uniform vec2 uRingR; uniform float uOcc;
vec3 tm(vec3 lit){ return 1. - exp(-lit * uGain); }
void main(){
  vec2 q = vUv * uQuad; // in body radii
  float r2 = dot(q, q);
  vec3 S = normalize(uSunV);
  vec4 body = vec4(0.);
  float zs = 0.;
  if (r2 <= 1.) {
    zs = sqrt(1. - r2);
    vec3 n = vec3(q, zs); // view space, z toward camera
    vec3 N = normalize(uNorthV - dot(uNorthV, uToCamV) * uToCamV);
    vec3 Z = uToCamV;
    vec3 E = normalize(cross(N, Z));
    float lat = asin(clamp(dot(n, N), -1., 1.));
    float lon = atan(dot(n, E), dot(n, Z));
    vec3 albedo = pow(texture2D(uTex, vec2(0.5 + lon/(2.*PI), 0.5 + lat/PI)).rgb, vec3(2.2)) * uTint;
    float lam = max(dot(n, S), 0.);
    // the rings' shadow on the globe
    if (uHasRing > 0.5 && abs(dot(S, uNorthV)) > 1e-3) {
      float t = -dot(n, uNorthV) / dot(S, uNorthV);
      if (t > 0.) { float rr = length(n + S*t); float u = (rr - uRingR.x) / (uRingR.y - uRingR.x);
        if (u > 0. && u < 1.) lam *= 1. - 0.85 * texture2D(uRing, vec2(u, 0.5)).a; }
    }
    float limb = 0.55 + 0.45*n.z;
    vec3 lit = albedo * (lam * limb + uEarthshine);
    float edge = smoothstep(1., 0.97, r2);
    vec3 c = toSRGB(tm(lit));
    // by night the dark limb hides what is behind it; by day the bright sky shows through the unlit side
    float a = mix(clamp(dot(c, vec3(.3, .5, .2)) * 5., 0., 1.), 1., uOcc);
    body = vec4(c, a) * edge;
  }
  vec4 ring = vec4(0.);
  float zr = -1e9;
  if (uHasRing > 0.5 && abs(uNorthV.z) > 1e-4) {
    zr = -(q.x*uNorthV.x + q.y*uNorthV.y) / uNorthV.z;
    vec3 P = vec3(q, zr);
    float rr = length(P);
    float u = (rr - uRingR.x) / (uRingR.y - uRingR.x);
    if (u > 0. && u < 1.) {
      vec4 rt = texture2D(uRing, vec2(u, 0.5));
      // lit face vs unlit face, and the globe's shadow across the rings
      float face = dot(S, uNorthV) * dot(uToCamV, uNorthV) > 0. ? 1. : 0.25;
      float b = dot(P, S); float c = dot(P, P) - 1.; float shadow = (b < 0. && b*b - c > 0.) ? 0.08 : 1.;
      vec3 lit = pow(rt.rgb, vec3(2.2)) * 0.9 * face * shadow;
      ring = vec4(toSRGB(tm(lit)), 1.) * rt.a;
    }
  }
  vec4 col;
  if (r2 <= 1. && zr < zs) col = body;              // globe in front of the ring
  else col = ring + body * (1. - ring.a);           // ring crosses in front (or no globe here)
  if (col.a < 0.004) discard;
  gl_FragColor = col * uAlpha;
}
`;

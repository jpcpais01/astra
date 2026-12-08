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

export const ATMOS_FRAG = /* glsl */ `
${COMMON}
varying vec3 vDir;
uniform mat3 uWorldToGal;
uniform sampler2D uMW; uniform float uMWnl; uniform float uMWon;
uniform vec3 uSunDir; uniform vec3 uMoonDir; uniform float uMoonPhase; uniform float uMoonUp;
uniform float uK; uniform float uNatNL; uniform float uArtNL; uniform float uTwNL; uniform float uSunAlt;
uniform float uAdapt; uniform float uGround; uniform float uAtmos; uniform float uClouds;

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

void main(){
  vec3 d = normalize(vDir);
  float alt = asin(clamp(d.y, -1., 1.));
  float az = atan(d.x, -d.z);
  float X = min(airmass(max(alt, 3.*D2R)), 12.);
  float ext = pow(10., -0.4*uK*airmass(max(alt, 0.5*D2R)));

  // --- sky luminance (nL) and colour
  vec3 colNat = vec3(0.58, 0.66, 0.92);
  vec3 colArt = vec3(0.86, 0.74, 0.64);
  float Lnat = uNatNL * mix(1., X, 0.55);
  float Lart = uArtNL * mix(1., X, 0.75);
  vec3 L = colNat*Lnat + colArt*Lart;

  // twilight & day: brighter toward the Sun's azimuth and toward the horizon, warm low, blue high
  float cosSun = dot(d, uSunDir);
  if (uTwNL > 0.) {
    float sunAz = atan(uSunDir.x, -uSunDir.z);
    float dAz = abs(mod(az - sunAz + PI, 2.*PI) - PI);
    float glow = 1. + 2.6*exp(-dAz*1.4) * (1. - smoothstep(0., 0.6, max(d.y, 0.)));
    float horizon = mix(1., X, 0.35);
    vec3 warm = vec3(1.0, 0.52, 0.26), blue = vec3(0.30, 0.52, 1.0);
    float warmth = exp(-dAz*1.1) * (1. - smoothstep(0.0, 0.35, max(d.y, 0.))) * smoothstep(-0.2, -0.02, uSunDir.y + 0.1);
    vec3 tc = mix(blue, warm, clamp(warmth*1.2, 0., 1.));
    if (uSunAlt > 0.) tc = mix(vec3(0.42, 0.62, 1.0), vec3(0.95, 0.8, 0.7), (1.-smoothstep(0., 0.25, max(d.y,0.)))*0.6);
    L += tc * uTwNL * glow * horizon;
    if (uSunAlt > -1.) L += vec3(1., .9, .75) * uTwNL * 6. * exp(-acos(clamp(cosSun,-1.,1.))*6.);
  }
  L += vec3(0.62, 0.74, 1.0) * moonNL(d);

  // Milky Way behind the air: physical surface brightness, dimmed by extinction
  if (uMWon > 0.5 && d.y > -0.05) {
    vec3 g = uWorldToGal * d;
    float lon = atan(g.y, g.x); float lat = asin(clamp(g.z, -1., 1.));
    vec2 uv = vec2(0.5 - lon/(2.*PI), 0.5 + lat/PI);
    vec3 mw = pow(texture2D(uMW, uv).rgb, vec3(2.2));
    L += mw * uMWnl * ext;
  }

  // sun disc
  if (uSunAlt > -1. && cosSun > cos(0.27*D2R)) L += vec3(1e9) * ext;

  // clouds: lit from below by city light, by the Moon and by twilight
  float c = uClouds > 0.5 ? cloudAt(d) : 0.;
  if (c > 0.) {
    float lit = uArtNL * 3.2 + uNatNL * 0.6 + moonNL(vec3(d.x, max(d.y, 0.2), d.z)) * 0.9 + uTwNL * 0.9;
    vec3 cc = (colArt * uArtNL * 3.2 + colNat * (uNatNL*0.6 + uTwNL*0.9) + vec3(0.8, 0.85, 1.0) * moonNL(vec3(d.x, max(d.y, 0.2), d.z)) * 0.9) / max(lit, 1e-6);
    float shade = 0.75 + 0.35*fbm(d.xz/(max(d.y,0.02)+0.06)*2.4 + uWind*uCloudTime*1.3);
    L = mix(L, cc * lit * shade, c);
  }

  // ground: a soft silhouette of hills and trees
  float hz = horizonDeg(az) * D2R;
  if (uGround > 0.5 && alt < hz) {
    float lum = (uNatNL + uArtNL*1.4 + uTwNL*0.25 + moonNL(vec3(d.x, 0.15, d.z))*0.15) * 0.035;
    vec3 gc = mix(vec3(0.35, 0.32, 0.45), vec3(0.7, 0.55, 0.42), clamp(uArtNL/(uArtNL+uNatNL+1.), 0., 1.));
    float rim = smoothstep(hz - 0.6*D2R, hz, alt);
    L = mix(gc * lum, L * 0.55, rim * 0.6);
  } else if (alt < 0. && uGround < 0.5) {
    L *= 0.4;
  }

  if (uAtmos < 0.5) L = vec3(uNatNL) * (alt < 0. ? 0.3 : 1.) * vec3(0.5, 0.55, 0.8) + (uMWon > 0.5 ? vec3(0.) : vec3(0.));

  vec3 col = 1. - exp(-L / uAdapt);
  // mesopic vision: colour drains from the night sky as the eye dark-adapts
  float sat = mix(0.62, 1.0, smoothstep(-10., 0., uSunAlt));
  col = mix(vec3(dot(col, vec3(0.2126, 0.7152, 0.0722))), col, sat);
  // a whisper of blue in deep night so black never looks dead
  col += vec3(0.0006, 0.0008, 0.0022);
  gl_FragColor = vec4(toSRGB(col), 1.);
}
`;

export const STAR_VERT = /* glsl */ `
${COMMON}
attribute float aMag; attribute vec3 aColor;
uniform float uLimit; uniform float uBase; uniform float uK; uniform float uTime; uniform float uTwinkle; uniform float uMaxSize; uniform float uGround; uniform float uClouds; uniform float uBright;
varying vec3 vColor; varying float vI; varying float vSize;
void main(){
  vec3 d = normalize((modelMatrix * vec4(position, 1.)).xyz);
  float alt = asin(clamp(d.y, -1., 1.));
  float az = atan(d.x, -d.z);
  float X = airmass(max(alt, 0.3*D2R));
  float m = aMag + uK * X;
  float L = pow(10., -0.4*(m - uLimit));
  float scint = 1. + uTwinkle * clamp((X - 1.)/5., 0., 1.) * (sin(uTime*(9. + fract(aMag*97.)*13.) + aMag*311.) * 0.5 + sin(uTime*23.7 + aMag*71.)*0.3);
  float vis = smoothstep(0.55, 1.6, L);
  if (uGround > 0.5 && alt < horizonDeg(az)*D2R) vis = 0.;
  if (alt < -0.5*D2R) vis = 0.;
  if (uClouds > 0.5) vis *= 1. - cloudAt(d);
  vI = vis * clamp(0.5 * pow(L, 0.45), 0.0, 2.6) * scint * uBright;
  float s = uBase * (1.0 + 0.7*pow(max(L, 0.), 0.22));
  vSize = clamp(s, 1.2, uMaxSize);
  vColor = aColor;
  gl_PointSize = vI > 0.002 ? vSize * 3.0 : 0.;
  gl_Position = projectionMatrix * viewMatrix * vec4(d, 1.);
}
`;

export const STAR_FRAG = /* glsl */ `
varying vec3 vColor; varying float vI; varying float vSize;
void main(){
  vec2 p = gl_PointCoord * 2. - 1.;
  float r = length(p) * 2.3; // in units of the core radius
  float core = exp(-r*r*1.25);
  float halo = exp(-r*1.35) * 0.16 * clamp(vI - 0.6, 0., 1.);
  float spikes = (exp(-abs(p.x)*40.) + exp(-abs(p.y)*40.)) * exp(-r*0.7) * 0.10 * clamp(vI - 1.0, 0., 1.);
  float a = (core + halo + spikes) * vI;
  if (a < 0.003) discard;
  vec3 c = mix(vec3(1.), vColor, 0.75);
  gl_FragColor = vec4(c * a, 1.);
}
`;

export const LINE_VERT = /* glsl */ `
${COMMON}
uniform float uGround;
varying float vA;
void main(){
  vec3 d = normalize((modelMatrix * vec4(position, 1.)).xyz);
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
void main(){
  float r2 = dot(vUv, vUv);
  if (r2 > 1.) discard;
  vec3 n = vec3(vUv, sqrt(1. - r2)); // view space, z toward camera
  vec3 N = normalize(uNorthV - dot(uNorthV, uToCamV) * uToCamV);
  vec3 Z = uToCamV;
  vec3 E = normalize(cross(N, Z));
  float lat = asin(clamp(dot(n, N), -1., 1.));
  float lon = atan(dot(n, E), dot(n, Z));
  vec3 albedo = pow(texture2D(uTex, vec2(0.5 + lon/(2.*PI), 0.5 + lat/PI)).rgb, vec3(2.2)) * uTint;
  float lam = max(dot(n, normalize(uSunV)), 0.);
  float limb = 0.55 + 0.45*n.z;
  vec3 lit = albedo * (lam * limb + uEarthshine);
  vec3 col = 1. - exp(-lit * uGain);
  float edge = smoothstep(1., 0.97, r2);
  gl_FragColor = vec4(toSRGB(col) * edge * uAlpha, edge * uAlpha);
}
`;

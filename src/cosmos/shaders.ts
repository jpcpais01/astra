// GLSL for the 3D explorer. Everything renders linear HDR into a half-float target; post.ts adds bloom and tone-maps.
// Solar-system shaders write logarithmic depth (planets from metres to light-hours in one frame).

const LOGV_PARS = /* glsl */ `
#ifdef USE_LOGARITHMIC_DEPTH_BUFFER
varying float vFragDepth; varying float vIsPerspective;
#endif`;
const LOGV = /* glsl */ `
#ifdef USE_LOGARITHMIC_DEPTH_BUFFER
  vFragDepth = 1.0 + gl_Position.w; vIsPerspective = 1.0;
#endif`;
const LOGF_PARS = /* glsl */ `
#ifdef USE_LOGARITHMIC_DEPTH_BUFFER
uniform float logDepthBufFC; varying float vFragDepth; varying float vIsPerspective;
#endif`;
const LOGF = /* glsl */ `
#ifdef USE_LOGARITHMIC_DEPTH_BUFFER
  gl_FragDepth = log2(vFragDepth) * logDepthBufFC * 0.5;
#endif`;

const NOISE3 = /* glsl */ `
uniform highp sampler3D uNoise;
float n3(vec3 p) { return texture(uNoise, p).r; }
float fbm3(vec3 p) { float a = 0.5, s = 0.; for (int i = 0; i < 4; i++) { s += a * n3(p); p = p * 2.03 + vec3(0.17, 0.41, 0.29); a *= 0.5; } return s / 0.9375; }
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
`;

/* ---------------- planets & moons ---------------- */
export const PLANET_VERT = /* glsl */ `
varying vec3 vN; varying vec3 vP; varying vec2 vUv;
${LOGV_PARS}
void main() {
  vUv = uv;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vP = w.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
  ${LOGV}
}`;

export const PLANET_FRAG = /* glsl */ `
uniform sampler2D uDay; uniform sampler2D uNight; uniform sampler2D uClouds; uniform sampler2D uRing;
uniform float uHasNight; uniform float uHasClouds; uniform float uCloudShift; uniform float uGlint;
uniform vec3 uSun; uniform float uSunI;
uniform vec4 uAtmos;               // rgb, strength
uniform vec3 uCenter; uniform float uRadius;
uniform float uHasRing; uniform vec3 uRingN; uniform vec2 uRingR; // inner/outer km
uniform vec4 uOcc[4];              // eclipse casters: centre (camera-relative km), radius
uniform float uSunR;
uniform float uMinLight;
varying vec3 vN; varying vec3 vP; varying vec2 vUv;
${LOGF_PARS}

float shadowFrom(vec4 o, vec3 P, vec3 L, float dSun) {
  vec3 oc = o.xyz - P; float t = dot(oc, L);
  if (t <= 0.0 || o.w <= 0.0) return 1.0;
  float d = length(oc - L * t);
  // penumbra from the Sun's angular size seen at the caster
  float pen = max(uSunR * t / dSun, 1e-3);
  return smoothstep(o.w - pen, o.w + pen, d);
}

void main() {
  vec3 N = normalize(vN);
  vec3 toSun = uSun - vP; float dSun = length(toSun); vec3 L = toSun / dSun;
  vec3 V = normalize(-vP);
  float ndl = dot(N, L), ndv = max(dot(N, V), 0.0);
  vec3 alb = texture(uDay, vUv).rgb;

  // light reaching this point: eclipses by moons, the ring's shadow
  float lit = 1.0;
  for (int i = 0; i < 4; i++) lit *= shadowFrom(uOcc[i], vP, L, dSun);
  if (uHasRing > 0.5) {
    float den = dot(L, uRingN);
    if (abs(den) > 1e-4) {
      float t = dot(uCenter - vP, uRingN) / den;
      if (t > 0.0) {
        float r = length(vP + L * t - uCenter);
        float u = (r - uRingR.x) / (uRingR.y - uRingR.x);
        if (u > 0.0 && u < 1.0) lit *= 1.0 - 0.92 * texture(uRing, vec2(u, 0.5)).a;
      }
    }
  }

  // Lommel-Seeliger blend for airless bodies keeps the limb bright like real regolith; Lambert for cloud decks
  float lam = max(ndl, 0.0);
  float ls = ndl > 0.0 ? 2.0 * ndl / (ndl + ndv + 1e-3) : 0.0;
  float diffuse = mix(lam, ls * 0.5 + lam * 0.5, uAtmos.a > 0.0 ? 0.15 : 0.7);
  // atmospheres soften the terminator
  float term = uAtmos.a > 0.0 ? smoothstep(-0.12, 0.25, ndl) * (0.25 + 0.75 * lam) : diffuse;
  vec3 col = alb * term * lit;

  if (uHasClouds > 0.5) {
    float c = texture(uClouds, vUv + vec2(uCloudShift, 0.0)).r;
    float cs = texture(uClouds, vUv + vec2(uCloudShift, 0.0) + 0.0025 * vec2(L.x, L.y)).r;
    col *= 1.0 - 0.45 * cs * lam;           // cloud shadows on the ground
    col = mix(col, vec3(0.92, 0.94, 1.0) * term * lit, c);
    if (uHasNight > 0.5) {
      vec3 night = texture(uNight, vUv).rgb;
      col += night * vec3(1.0, 0.78, 0.5) * 1.6 * smoothstep(0.05, -0.18, ndl) * (1.0 - c * 0.85);
    }
    // sun glint on open water (ocean mask from the albedo itself)
    float ocean = smoothstep(0.01, 0.06, alb.b - alb.r) * (1.0 - c);
    vec3 H = normalize(L + V);
    float nh = max(dot(N, H), 0.0);
    col += ocean * (pow(nh, 1800.0) * 1.1 + pow(nh, 90.0) * 0.035) * lit * smoothstep(0.0, 0.15, ndl) * uGlint;
  }

  // atmosphere seen from inside the disc: rim brightening, warm terminator
  if (uAtmos.a > 0.0) {
    float rim = pow(1.0 - ndv, 3.0);
    float day = smoothstep(-0.25, 0.35, ndl);
    col += uAtmos.rgb * rim * day * 0.55 * uAtmos.a;
    col += vec3(1.0, 0.4, 0.15) * pow(1.0 - abs(ndl), 16.0) * smoothstep(-0.05, 0.05, ndl) * 0.018 * uAtmos.a;
  }
  col = col * uSunI + alb * uMinLight;
  gl_FragColor = vec4(col, 1.0);
  ${LOGF}
}`;

/* atmosphere shell: additive scattering halo around the limb */
export const ATMO_FRAG = /* glsl */ `
uniform vec3 uSun; uniform vec4 uAtmos; uniform vec3 uCenter; uniform float uSunI;
varying vec3 vN; varying vec3 vP; varying vec2 vUv;
${LOGF_PARS}
void main() {
  vec3 N = normalize(vN); vec3 V = normalize(-vP); vec3 L = normalize(uSun - vP);
  float ndv = dot(N, V);
  float limb = pow(clamp(1.0 - abs(ndv), 0.0, 1.0), 2.4);
  float edge = smoothstep(0.0, 0.25, abs(ndv));
  float day = smoothstep(-0.3, 0.45, dot(N, L));
  // forward scattering when the Sun is behind the planet
  float fwd = pow(max(dot(-V, L), 0.0), 8.0) * 1.5;
  vec3 c = uAtmos.rgb * limb * edge * (day + fwd * smoothstep(-0.6, 0.0, dot(N, L))) * uAtmos.a * 0.9;
  gl_FragColor = vec4(c * uSunI, 1.0);
  ${LOGF}
}`;

/* ---------------- Saturn's rings ---------------- */
export const RING_VERT = /* glsl */ `
varying vec3 vP; varying vec3 vL;
${LOGV_PARS}
void main() {
  vL = position;
  vec4 w = modelMatrix * vec4(position, 1.0); vP = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
  ${LOGV}
}`;
export const RING_FRAG = /* glsl */ `
uniform sampler2D uRing; uniform vec2 uRingR; uniform vec3 uSun; uniform vec3 uCenter; uniform float uPlanetR; uniform vec3 uN; uniform float uSunI;
varying vec3 vP; varying vec3 vL;
${LOGF_PARS}
void main() {
  float r = length(vL.xy);
  float u = (r - uRingR.x) / (uRingR.y - uRingR.x);
  if (u < 0.0 || u > 1.0) discard;
  vec4 t = texture(uRing, vec2(u, 0.5));
  vec3 L = normalize(uSun - vP); vec3 V = normalize(-vP);
  // planet shadow on the rings
  vec3 oc = uCenter - vP; float tt = dot(oc, L);
  float sh = 1.0;
  if (tt > 0.0) { float d = length(oc - L * tt); sh = smoothstep(uPlanetR * 0.985, uPlanetR * 1.01, d); }
  // lit face vs. the unlit face seen through the ring
  float sameSide = sign(dot(L, uN)) * sign(dot(V, uN));
  float lit = sameSide > 0.0 ? 0.9 * abs(dot(L, uN)) + 0.25 : 0.35 * (1.0 - t.a) + 0.05;
  float phase = 1.0 + 0.8 * pow(max(dot(-V, L), 0.0), 6.0);
  vec3 c = t.rgb * lit * sh * phase * uSunI;
  gl_FragColor = vec4(c * t.a, 1.0);
  ${LOGF}
}`;

/* ---------------- the Sun ---------------- */
export const SUN_FRAG = /* glsl */ `
uniform float uTime; uniform float uI;
varying vec3 vN; varying vec3 vP; varying vec2 vUv;
${NOISE3}
${LOGF_PARS}
void main() {
  vec3 N = normalize(vN); vec3 V = normalize(-vP);
  float mu = max(dot(N, V), 0.0);
  // limb darkening (Neckel & Labs-ish, per channel)
  vec3 ld = vec3(1.0) - vec3(0.42, 0.56, 0.72) * (1.0 - pow(vec3(mu), vec3(0.55, 0.6, 0.7)));
  vec3 p = N * 9.0;
  float g = fbm3(p * 0.35 + vec3(0.0, 0.0, uTime * 0.004));
  float cells = n3(p * 1.7 + vec3(uTime * 0.01));
  float spots = smoothstep(0.72, 0.8, n3(N * 0.9 + 3.1)) * smoothstep(0.1, 0.55, abs(N.y)) * smoothstep(0.65, 0.4, abs(N.y));
  float gran = 0.82 + 0.3 * g + 0.12 * cells;
  vec3 base = vec3(1.0, 0.82, 0.6);
  vec3 c = base * gran * ld * (1.0 - 0.8 * spots);
  // faculae near the limb
  c += vec3(1.0, 0.9, 0.7) * smoothstep(0.62, 0.75, g) * pow(1.0 - mu, 2.0) * 0.6;
  gl_FragColor = vec4(c * uI, 1.0);
  ${LOGF}
}`;

/* camera-facing glow quad sized in pixels (Sun, stars seen up close, bright bodies seen from afar) */
export const GLOW_VERT = /* glsl */ `
uniform vec2 uRes; uniform float uSizePx;
varying vec2 vQ;
${LOGV_PARS}
void main() {
  vQ = position.xy;
  vec4 c = projectionMatrix * viewMatrix * modelMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  c.xy += position.xy * uSizePx / uRes * 2.0 * c.w;
  gl_Position = c;
  ${LOGV}
}`;
export const GLOW_FRAG = /* glsl */ `
uniform vec3 uColor; uniform float uCore; uniform float uRays; uniform float uRot;
varying vec2 vQ;
${LOGF_PARS}
void main() {
  float r = length(vQ);
  if (r > 1.0) discard;
  float halo = exp(-r * 7.0) * 0.6 + exp(-r * 22.0) * 1.4 + pow(max(1.0 - r, 0.0), 6.0) * 0.08;
  float core = exp(-r * r * uCore);
  // soft diffraction spikes
  float a = atan(vQ.y, vQ.x) + uRot;
  float spk = pow(abs(cos(a * 2.0)), 180.0) * exp(-r * 4.0) * uRays;
  float fade = 1.0 - smoothstep(0.75, 1.0, r);
  vec3 c = uColor * (halo + core * 4.0 + spk) * fade;
  gl_FragColor = vec4(c, 1.0);
  ${LOGF}
}`;

/* orbit ellipses, faded close to the camera so they never slice through the view */
export const ORBIT_VERT = /* glsl */ `
varying float vD;
${LOGV_PARS}
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vD = length(w.xyz);
  gl_Position = projectionMatrix * viewMatrix * w;
  ${LOGV}
}`;
export const ORBIT_FRAG = /* glsl */ `
uniform vec3 uColor; uniform float uAlpha; uniform float uNear;
varying float vD;
${LOGF_PARS}
void main() {
  float a = uAlpha * smoothstep(uNear * 0.2, uNear, vD);
  gl_FragColor = vec4(uColor * a, 1.0);
  ${LOGF}
}`;

/* ---------------- stars (Hipparcos/HYG, true 3D positions) ---------------- */
export const STAR_VERT = /* glsl */ `
attribute float aAbs; attribute vec3 aColor;
uniform float uPxPerRad; uniform float uMagRef; uniform float uDpr; uniform float uFade; uniform float uSkip;
varying vec3 vC; varying float vSharp;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  float d = max(length(w.xyz), 1e-7);
  float m = aAbs + 5.0 * (log(d) / log(10.0)) - 5.0;
  float b = pow(10.0, -0.4 * (m - uMagRef)) * uFade;
  if (b < 0.006 || d < uSkip) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
  // crisp cores: size grows slowly with brightness, energy goes into intensity
  float size = clamp(2.1 * uDpr * (1.0 + 0.55 * log(max(b, 1.0))), 2.1 * uDpr, 30.0 * uDpr);
  float energy = b * 10.0 * uDpr * uDpr / (size * size * 0.35);
  vC = aColor * min(energy, 60.0);
  vSharp = size / uDpr;
  gl_PointSize = size;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
export const STAR_FRAG = /* glsl */ `
varying vec3 vC; varying float vSharp;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(q, q);
  if (r2 > 1.0) discard;
  float k = mix(5.5, 9.0, smoothstep(2.0, 12.0, vSharp));
  float psf = exp(-r2 * k) + 0.06 * exp(-sqrt(r2) * 5.0);
  gl_FragColor = vec4(vC * psf, 1.0);
}`;

/* ---------------- star-cloud / cluster particles (pc units, surface brightness preserved) ---------------- */
export const PART_VERT = /* glsl */ `
attribute float aSize; attribute vec3 aColor;
uniform float uPxPerRad; uniform float uDpr; uniform float uMaxPx; uniform float uFade; uniform float uMinPx;
varying vec3 vC; varying float vA;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vec4 mv = viewMatrix * w;
  float d = max(length(w.xyz), 1e-6);
  float px = aSize * uPxPerRad / d;
  float shown = clamp(px, uMinPx * uDpr, uMaxPx * uDpr);
  float comp = (px * px) / (shown * shown);                // energy-conserving when clamped
  float near = 1.0 - smoothstep(uMaxPx * uDpr, uMaxPx * uDpr * 3.0, px);
  vA = uFade * min(comp, 1.0) * near;
  vC = aColor;
  gl_PointSize = shown;
  gl_Position = projectionMatrix * mv;
  if (vA < 0.002) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;
export const PART_FRAG = /* glsl */ `
uniform float uShape; // 0 soft cloud, 1 star
varying vec3 vC; varying float vA;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0; float r2 = dot(q, q);
  if (r2 > 1.0) discard;
  float s = uShape > 0.5 ? exp(-r2 * 7.0) : exp(-r2 * 3.2) * (1.0 - r2);
  gl_FragColor = vec4(vC * s * vA, 1.0);
}`;
export const DUST_FRAG = /* glsl */ `
varying vec3 vC; varying float vA;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0; float r2 = dot(q, q);
  if (r2 > 1.0) discard;
  // compact, overlapping knots: dense lanes read as sharp-edged structure, never a blurred smear
  float s = pow(1.0 - r2, 1.6);
  gl_FragColor = vec4(vec3(0.0), clamp(s * vA * vC.r, 0.0, 0.85));
}`;

/* ---------------- procedural spiral galaxy disc (Milky Way, Andromeda, Triangulum) ---------------- */
export const DISC_VERT = /* glsl */ `
varying vec2 vXY; varying vec3 vW; varying vec3 vNw;
void main() {
  vXY = position.xy;
  vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz;
  vNw = normalize(mat3(modelMatrix) * vec3(0.0, 0.0, 1.0));
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
export const DISC_FRAG = /* glsl */ `
uniform sampler2D uN2; uniform float uK; uniform float uR0; uniform float uArms; uniform vec4 uArmW;
uniform float uBarLen; uniform float uBarAng; uniform float uScaleLen; uniform float uRmax; uniform float uBulge;
uniform vec3 uOld; uniform vec3 uYoung; uniform vec3 uHII; uniform float uI; uniform float uFade; uniform float uFlocc; uniform float uDustK;
varying vec2 vXY; varying vec3 vW; varying vec3 vNw;
float n2(vec2 p) { return texture2D(uN2, p).r; }
float f2(vec2 p) { float a = .5, s = 0.; for (int i = 0; i < 5; i++) { s += a * n2(p); p = p * 2.07 + vec2(.31, .17); a *= .5; } return s / .97; }
void main() {
  vec2 p = vXY;                     // kpc in the galaxy plane
  float r = length(p);
  if (r > uRmax) discard;
  float th = atan(p.y, p.x);
  float arms = 0.0, dust = 0.0, young = 0.0;
  float lr = log(max(r, 0.05) / uR0) / uK;
  for (int j = 0; j < 4; j++) {
    if (float(j) >= uArms) break;
    float th0 = 3.14159265 + float(j) * 6.2831853 / uArms;
    float s = lr - (th - th0);
    float dth = s - 6.2831853 * floor(s / 6.2831853 + 0.5);
    float dist = dth * r * uK * 0.97;
    float w = uArmW[j];
    float wid = 0.38 + 0.03 * r;
    arms += w * exp(-dist * dist / (wid * wid));
    young += w * exp(-dist * dist / (wid * wid * 0.35));
    float dd = dist + wid * 0.55;    // dust hugs the inner edge of each arm
    dust += w * exp(-dd * dd / (wid * wid * 0.18));
  }
  float startArms = smoothstep(uBarLen * 0.7, uBarLen * 1.3, r);
  arms *= startArms; young *= startArms; dust *= startArms;
  vec2 q = vec2(cos(uBarAng) * p.x + sin(uBarAng) * p.y, -sin(uBarAng) * p.x + cos(uBarAng) * p.y);
  float bar = exp(-pow(abs(q.x) / uBarLen, 2.2) - pow(abs(q.y) / (uBarLen * 0.32), 2.0));
  float bulge = exp(-r / 0.45) * uBulge;
  float disc = exp(-r / uScaleLen) * smoothstep(uRmax, uRmax * 0.7, r);
  float n = f2(p * 0.11 + 3.0);
  float clump = f2(p * 0.37 + 1.7);
  float flocc = mix(1.0, smoothstep(0.35, 0.75, f2(p * 0.6)), uFlocc);
  arms *= (0.55 + 0.9 * clump) * flocc;
  young *= smoothstep(0.42, 0.72, clump) * flocc;
  vec3 c = uOld * (disc * 0.55 + bar * 0.38 + bulge * 0.45) + uYoung * arms * disc * 2.2 + uHII * young * disc * 2.4 * smoothstep(0.55, 0.8, n);
  c *= 1.0 - clamp(dust * disc * uDustK * (0.3 + 1.2 * n * clump), 0.0, 0.85) * (1.0 - bulge * 0.6);
  // seen edge-on, a flat disc has no light: fade by viewing angle (particles carry the edge-on look)
  vec3 V = normalize(-vW);
  float face = smoothstep(0.02, 0.35, abs(dot(V, vNw)));
  gl_FragColor = vec4(c * uI * uFade * face, 1.0);
}`;

/* ---------------- volumetric nebulae (ray-marched in a box) ---------------- */
export const NEB_VERT = /* glsl */ `
varying vec3 vO;
void main() { vO = position; gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0); }`;
export const NEB_FRAG = /* glsl */ `
uniform vec3 uCamO; uniform float uType; uniform vec3 uAxes; uniform vec3 uC1; uniform vec3 uC2; uniform float uDust;
uniform float uBright; uniform float uSeed; uniform float uFrame; uniform float uFade; uniform float uSteps;
varying vec3 vO;
${NOISE3}
vec2 box(vec3 ro, vec3 rd) {
  vec3 inv = 1.0 / rd; vec3 t0 = (-1.0 - ro) * inv; vec3 t1 = (1.0 - ro) * inv;
  vec3 mn = min(t0, t1), mx = max(t0, t1);
  return vec2(max(max(mn.x, mn.y), mn.z), min(min(mx.x, mx.y), mx.z));
}
// returns emission rgb (x) and absorption (w)
vec4 sampleNeb(vec3 p) {
  vec3 s = p / uAxes; float q = length(s);
  if (q > 1.0) return vec4(0.0);
  vec3 np = p * 0.21 + uSeed * 0.137;
  float n = fbm3(np);
  float rid = 1.0 - abs(2.0 * fbm3(np * 1.9 + 4.0) - 1.0);
  vec3 e = vec3(0.0); float a = 0.0;
  if (uType < 0.5) {                 // diffuse emission with dust lanes and bright rims
    float body = smoothstep(1.0, 0.15, q);
    float d = pow(max(n - 0.32 + 0.25 * (1.0 - q), 0.0), 1.6) * body * 3.0;
    float fil = pow(rid, 6.0) * body * 1.4;
    vec3 c = mix(uC2, uC1, smoothstep(0.1, 0.65, q + 0.25 * (n - 0.5)));
    e = c * (d + fil * (0.4 + n));
    float dn = fbm3(np * 1.35 + 9.0);
    a = smoothstep(0.52, 0.72, dn) * body * uDust * 2.6;
  } else if (uType < 1.5) {          // planetary nebula shell, OIII inside, H-alpha outside
    float sh = exp(-pow((q - 0.62) / 0.14, 2.0)) * (0.55 + 0.9 * n);
    float inner = smoothstep(0.62, 0.15, q) * 0.25 * (0.6 + n);
    float halo = exp(-pow((q - 0.9) / 0.06, 2.0)) * 0.35 * rid;
    e = uC1 * (sh * smoothstep(0.45, 0.75, q) + halo) * 2.0 + uC2 * (inner + sh * smoothstep(0.75, 0.4, q)) * 2.0;
    a = sh * uDust * 0.5;
  } else if (uType < 2.5) {          // filled supernova remnant: synchrotron glow laced with filaments
    float body = smoothstep(1.0, 0.35, q);
    float fil = pow(rid, 9.0) * smoothstep(1.0, 0.5, q) * 3.0;
    e = uC2 * body * 0.35 * (0.6 + n) + uC1 * fil * 1.8 + vec3(1.0, 0.9, 0.6) * fil * 0.4;
  } else if (uType < 3.5) {          // reflection nebula: soft blue wisps
    float d = pow(max(n - 0.38, 0.0), 1.3) * smoothstep(1.0, 0.2, q) * 2.0;
    float st = pow(rid, 4.0) * smoothstep(1.0, 0.3, q) * 0.5;
    e = mix(uC1, uC2, n) * (d + st);
    a = d * uDust;
  } else if (uType < 4.5) {          // emission ring around a wind-blown cavity
    float ring = smoothstep(0.22, 0.55, q) * smoothstep(1.0, 0.72, q);
    float d = pow(max(n - 0.25, 0.0), 1.4) * ring * 3.2 + pow(rid, 7.0) * ring;
    e = mix(uC2, uC1, smoothstep(0.3, 0.8, q)) * d;
    a = smoothstep(0.55, 0.75, fbm3(np * 1.5 + 2.0)) * ring * uDust * 1.6;
  } else {                           // filamentary shell (Veil)
    float sh = exp(-pow((q - 0.86) / 0.08, 2.0));
    float fil = pow(rid, 12.0) * sh * 7.0;
    float side = smoothstep(-0.2, 0.6, s.x * 0.7 + n - 0.4);
    e = mix(uC2, uC1, side) * fil;
  }
  return vec4(e, a);
}
void main() {
  vec3 ro = uCamO; vec3 rd = normalize(vO - uCamO);
  vec2 t = box(ro, rd);
  t.x = max(t.x, 0.0);
  if (t.y <= t.x) discard;
  float steps = uSteps;
  float dt = (t.y - t.x) / steps;
  float j = hash12(gl_FragCoord.xy + uFrame * 17.31);
  vec3 col = vec3(0.0); float T = 1.0;
  for (int i = 0; i < 64; i++) {
    if (float(i) >= steps || T < 0.02) break;
    vec3 p = ro + rd * (t.x + (float(i) + j) * dt);
    vec4 s = sampleNeb(p);
    col += T * s.rgb * dt * uBright;
    T *= exp(-s.w * dt);
  }
  float alpha = (1.0 - T) * uFade;
  gl_FragColor = vec4(col * uFade, alpha);
}`;

/* ---------------- photographic galaxy sprites ---------------- */
export const SPRITE_VERT = /* glsl */ `
varying vec2 vUv; varying vec3 vW; varying vec3 vNw;
void main() {
  vUv = uv;
  vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz;
  vNw = normalize(mat3(modelMatrix) * vec3(0.0, 0.0, 1.0));
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
export const SPRITE_FRAG = /* glsl */ `
uniform sampler2D uTex; uniform float uI; uniform float uFade;
varying vec2 vUv; varying vec3 vW; varying vec3 vNw;
void main() {
  vec3 c = texture2D(uTex, vUv).rgb;
  // remove the photo's sky background and feather the frame edges
  c = max(c - 0.035, 0.0) * 1.04;
  vec2 e = smoothstep(vec2(0.0), vec2(0.12), vUv) * smoothstep(vec2(1.0), vec2(0.88), vUv);
  float face = smoothstep(0.0, 0.3, abs(dot(normalize(-vW), vNw)));
  gl_FragColor = vec4(c * e.x * e.y * uI * uFade * face, 1.0);
}`;

/* ---------------- all-sky Milky Way panorama (seen from near the Sun) ---------------- */
export const SKY_VERT = /* glsl */ `
varying vec3 vD;
void main() { vD = position; gl_Position = (projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0)).xyww; }`;
export const SKY_FRAG = /* glsl */ `
uniform sampler2D uMW; uniform mat3 uToGal; uniform float uI;
varying vec3 vD;
void main() {
  vec3 g = uToGal * normalize(vD);
  float lon = atan(g.y, g.x); float lat = asin(clamp(g.z, -1.0, 1.0));
  vec2 uv = vec2(0.5 - lon / 6.2831853, 0.5 + lat / 3.14159265);
  vec3 c = texture2D(uMW, uv).rgb;
  // the panorama includes bright stars that the 3D catalogue already draws: suppress the brightest pixels
  float l = dot(c, vec3(0.3, 0.55, 0.15));
  c *= 1.0 - smoothstep(0.35, 0.8, l) * 0.6;
  gl_FragColor = vec4(c * uI, 1.0);
}`;

/* ---------------- post: bloom pyramid + filmic tone map + glass-edge chroma ---------------- */
export const FS_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
export const DOWN_FRAG = /* glsl */ `
uniform sampler2D uSrc; uniform vec2 uTexel; uniform float uThresh;
varying vec2 vUv;
vec3 tap(vec2 o) { return texture2D(uSrc, vUv + o * uTexel).rgb; }
void main() {
  vec3 a = tap(vec2(-2., 2.)), b = tap(vec2(0., 2.)), c = tap(vec2(2., 2.));
  vec3 d = tap(vec2(-2., 0.)), e = tap(vec2(0., 0.)), f = tap(vec2(2., 0.));
  vec3 g = tap(vec2(-2., -2.)), h = tap(vec2(0., -2.)), i = tap(vec2(2., -2.));
  vec3 j = tap(vec2(-1., 1.)), k = tap(vec2(1., 1.)), l = tap(vec2(-1., -1.)), m = tap(vec2(1., -1.));
  vec3 s = e * 0.125 + (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625 + (j + k + l + m) * 0.125;
  if (uThresh > 0.0) { float br = max(s.r, max(s.g, s.b)); s *= smoothstep(uThresh, uThresh * 2.5, br); s = min(s, vec3(400.0)); }
  gl_FragColor = vec4(s, 1.0);
}`;
export const UP_FRAG = /* glsl */ `
uniform sampler2D uSrc; uniform vec2 uTexel; uniform float uW;
varying vec2 vUv;
void main() {
  vec3 s = vec3(0.0);
  s += texture2D(uSrc, vUv + vec2(-1., 1.) * uTexel).rgb + texture2D(uSrc, vUv + vec2(1., 1.) * uTexel).rgb;
  s += texture2D(uSrc, vUv + vec2(-1., -1.) * uTexel).rgb + texture2D(uSrc, vUv + vec2(1., -1.) * uTexel).rgb;
  s += 2.0 * (texture2D(uSrc, vUv + vec2(0., 1.) * uTexel).rgb + texture2D(uSrc, vUv + vec2(0., -1.) * uTexel).rgb + texture2D(uSrc, vUv + vec2(1., 0.) * uTexel).rgb + texture2D(uSrc, vUv + vec2(-1., 0.) * uTexel).rgb);
  s += 4.0 * texture2D(uSrc, vUv).rgb;
  gl_FragColor = vec4(s / 16.0 * uW, 1.0);
}`;
export const COMPOSITE_FRAG = /* glsl */ `
uniform sampler2D uHDR; uniform sampler2D uBloom; uniform float uExposure; uniform float uBloomI; uniform float uChroma; uniform float uTime;
varying vec2 vUv;
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
void main() {
  vec2 c = vUv - 0.5;
  float r2 = dot(c, c);
  // a whisper of lateral chroma toward the corners, like light through thick glass
  vec2 off = c * r2 * uChroma;
  vec3 hdr = vec3(texture2D(uHDR, vUv - off).r, texture2D(uHDR, vUv).g, texture2D(uHDR, vUv + off).b);
  vec3 bl = texture2D(uBloom, vUv).rgb;
  vec3 col = (hdr + bl * uBloomI) * uExposure;
  col = aces(col);
  col *= 1.0 - 0.35 * smoothstep(0.18, 0.62, r2 * 1.6);   // vignette
  col = pow(col, vec3(1.0 / 2.2));
  // blue-noise-ish dither kills banding in the faint glows
  float n = fract(sin(dot(gl_FragCoord.xy + uTime, vec2(12.9898, 78.233))) * 43758.5453);
  col += (n - 0.5) / 255.0;
  gl_FragColor = vec4(col, 1.0);
}`;

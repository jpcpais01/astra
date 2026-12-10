// Deep-sky objects drawn as real light in the sky: each galaxy, nebula and globular cluster is a patch of
// surface brightness built from its catalogue magnitude, size and orientation, seen through the same air and the
// same dark adaptation as the sky behind it. Bright ones show to the naked eye under a dark sky; under city
// skies they vanish, as they do for real.
import * as THREE from 'three';
import type { DSO } from '../data/catalog';
import { D2R } from '../astro/math';
import { COMMON, REFRACT, SKY } from './shaders';

const TYPE: Record<string, number> = { galaxy: 0, 'galaxy-group': 0, globular: 1, nebula: 2, 'cluster+neb': 2, reflection: 3, planetary: 4, remnant: 5 };
// ∫ profile dA over the unit ellipse (see the profiles in DSO_FRAG), so the patch carries the catalogue flux
const NORM = [0.84, 0.12, 0.62, 0.62, 2.0, 0.3];
const EXTENT = [1.7, 1.25, 1.35, 1.35, 1.15, 1.25];
const DEFAULT_MAG: Record<number, number> = { 1: 7.5, 2: 7.5, 3: 9, 4: 11, 5: 8 };
// one nanoLambert per (mag-0 flux per square arcsecond) … 34.08·e^20.7233
const NL_PER_FLUX = 34.08 * Math.exp(20.7233);

// a cluster's catalogue magnitude is mostly its stars, which the star layer already draws
const glowMag = (d: DSO) => (d.v ?? DEFAULT_MAG[TYPE[d.t]]) + (d.t === 'cluster+neb' && !/nebula/i.test(d.n ?? '') ? 3 : 0);
/** whether this object is drawn as light in the sky (and so must be clickable there) */
export function dsoGlows(d: DSO) {
  const ty = TYPE[d.t];
  if (ty == null || !d.a) return false;
  const v = glowMag(d);
  if (v == null || isNaN(v) || v > 12.5) return false;
  return !(ty === 0 && v > 11.5 && !d.m);
}

export function buildDSOMesh(list: DSO[]) {
  const pos: number[] = [], uv: number[] = [], info: number[] = [], axes: number[] = [];
  const idx: number[] = [];
  let n = 0;
  for (const d of list) {
    if (!dsoGlows(d)) continue;
    const ty = TYPE[d.t]!;
    const v = glowMag(d);
    const A0 = d.a!;
    const A = Math.max(A0, 0.2) / 2, B = Math.max(d.b ?? A0, 0.2) / 2; // arcmin, semi-axes
    const areaAs = A * 60 * B * 60 * NORM[ty];
    const peak = NL_PER_FLUX * 10 ** (-0.4 * v) / areaAs;
    const ra = d.ra * D2R, de = d.de * D2R, pa = (d.pa ?? 0) * D2R;
    const c = [Math.cos(de) * Math.cos(ra), Math.cos(de) * Math.sin(ra), Math.sin(de)];
    const e = [-Math.sin(ra), Math.cos(ra), 0];
    const nn = [-Math.sin(de) * Math.cos(ra), -Math.sin(de) * Math.sin(ra), Math.cos(de)];
    const u = [0, 1, 2].map((k) => nn[k] * Math.cos(pa) + e[k] * Math.sin(pa));
    const w = [0, 1, 2].map((k) => -nn[k] * Math.sin(pa) + e[k] * Math.cos(pa));
    const ex = EXTENT[ty];
    const aR = (A / 60) * D2R * ex, bR = (B / 60) * D2R * ex;
    const seed = (n * 0.6180339) % 1;
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      pos.push(c[0] + sx * aR * u[0] + sy * bR * w[0], c[1] + sx * aR * u[1] + sy * bR * w[1], c[2] + sx * aR * u[2] + sy * bR * w[2]);
      uv.push(sx * ex, sy * ex);
      info.push(peak, ty, seed);
      axes.push(A / 60, B / 60);
    }
    const o = n * 4;
    idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
    n++;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aUV', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aInfo', new THREE.Float32BufferAttribute(info, 3));
  g.setAttribute('aAxes', new THREE.Float32BufferAttribute(axes, 2));
  g.setIndex(idx);
  const mat = new THREE.ShaderMaterial({
    vertexShader: DSO_VERT, fragmentShader: DSO_FRAG, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uGain: { value: 1 }, uGround: { value: 1 }, uClouds: { value: 1 }, uPxPerDeg: { value: 10 } },
  });
  const m = new THREE.Mesh(g, mat);
  m.matrixAutoUpdate = false; m.frustumCulled = false; m.renderOrder = 0;
  return m;
}

const DSO_VERT = /* glsl */ `
${COMMON}
${REFRACT}
attribute vec2 aUV; attribute vec3 aInfo; attribute vec2 aAxes;
uniform float uPxPerDeg;
varying vec2 vUV; varying vec3 vInfo; varying vec3 vDir; varying float vPx;
void main(){
  vec3 d = refract2(normalize((modelMatrix * vec4(position, 1.)).xyz));
  vUV = aUV; vInfo = aInfo; vDir = d;
  vPx = aAxes.y * uPxPerDeg;
  gl_Position = projectionMatrix * viewMatrix * vec4(d, 1.);
}
`;

const DSO_FRAG = /* glsl */ `
${COMMON}
${SKY}
uniform float uGain; uniform float uGround; uniform float uClouds;
varying vec2 vUV; varying vec3 vInfo; varying vec3 vDir; varying float vPx;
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
  gl_FragColor = vec4(max(add, vec3(0.)), 1.);
}
`;

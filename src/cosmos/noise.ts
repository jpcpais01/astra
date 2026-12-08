// Tileable value-noise textures generated once at start-up: a 64³ volume for nebulae and the Sun, and a 256² map
// for galaxy discs. Sampling a texture is several times cheaper than evaluating procedural noise per step.
import * as THREE from 'three';

function rng(seed: number) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

let tex3: THREE.Data3DTexture | null = null;
export function noise3D() {
  if (tex3) return tex3;
  const N = 64, P = 16, r = rng(7);
  const lat = new Float32Array(P * P * P).map(() => r());
  const L = (x: number, y: number, z: number) => lat[((z % P) * P + (y % P)) * P + (x % P)];
  const data = new Uint8Array(N * N * N);
  const k = P / N;
  for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const fx = x * k, fy = y * k, fz = z * k;
    const x0 = Math.floor(fx), y0 = Math.floor(fy), z0 = Math.floor(fz);
    const u = fade(fx - x0), v = fade(fy - y0), w = fade(fz - z0);
    const c = (i: number, j: number, l: number) => L(x0 + i, y0 + j, z0 + l);
    const a = (c(0, 0, 0) * (1 - u) + c(1, 0, 0) * u) * (1 - v) + (c(0, 1, 0) * (1 - u) + c(1, 1, 0) * u) * v;
    const b = (c(0, 0, 1) * (1 - u) + c(1, 0, 1) * u) * (1 - v) + (c(0, 1, 1) * (1 - u) + c(1, 1, 1) * u) * v;
    data[(z * N + y) * N + x] = Math.round((a * (1 - w) + b * w) * 255);
  }
  tex3 = new THREE.Data3DTexture(data, N, N, N);
  tex3.format = THREE.RedFormat; tex3.type = THREE.UnsignedByteType;
  tex3.minFilter = tex3.magFilter = THREE.LinearFilter;
  tex3.wrapS = tex3.wrapT = tex3.wrapR = THREE.RepeatWrapping;
  tex3.unpackAlignment = 1; tex3.needsUpdate = true;
  return tex3;
}

let tex2: THREE.DataTexture | null = null;
export function noise2D() {
  if (tex2) return tex2;
  const N = 256, P = 32, r = rng(11);
  const lat = new Float32Array(P * P).map(() => r());
  const L = (x: number, y: number) => lat[(y % P) * P + (x % P)];
  const data = new Uint8Array(N * N * 4);
  const k = P / N;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const fx = x * k, fy = y * k, x0 = Math.floor(fx), y0 = Math.floor(fy);
    const u = fade(fx - x0), v = fade(fy - y0);
    const val = (L(x0, y0) * (1 - u) + L(x0 + 1, y0) * u) * (1 - v) + (L(x0, y0 + 1) * (1 - u) + L(x0 + 1, y0 + 1) * u) * v;
    const o = (y * N + x) * 4; data[o] = data[o + 1] = data[o + 2] = Math.round(val * 255); data[o + 3] = 255;
  }
  tex2 = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  tex2.wrapS = tex2.wrapT = THREE.RepeatWrapping;
  tex2.minFilter = THREE.LinearMipmapLinearFilter; tex2.magFilter = THREE.LinearFilter; tex2.generateMipmaps = true;
  tex2.needsUpdate = true;
  return tex2;
}

/** JS twin of the 2D noise for CPU-side sampling (galaxy particle placement) */
export function makeNoise2(seed: number, P = 32) {
  const r = rng(seed); const lat = new Float32Array(P * P).map(() => r());
  const L = (x: number, y: number) => lat[(((y % P) + P) % P) * P + (((x % P) + P) % P)];
  return (x: number, y: number) => {
    const x0 = Math.floor(x), y0 = Math.floor(y), u = fade(x - x0), v = fade(y - y0);
    return (L(x0, y0) * (1 - u) + L(x0 + 1, y0) * u) * (1 - v) + (L(x0, y0 + 1) * (1 - u) + L(x0 + 1, y0 + 1) * u) * v;
  };
}
export { rng };

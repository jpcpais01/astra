// HDR pipeline: MSAA half-float scene target → 6-level bloom pyramid (13-tap down / tent up) → filmic composite.
import * as THREE from 'three';
import { FS_VERT, DOWN_FRAG, UP_FRAG, COMPOSITE_FRAG } from './shaders';

export class Post {
  hdr: THREE.WebGLRenderTarget;
  private mips: THREE.WebGLRenderTarget[] = [];
  private scene = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private quad: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private down: THREE.ShaderMaterial; private up: THREE.ShaderMaterial; private comp: THREE.ShaderMaterial;
  exposure = 1.0; bloom = 0.55; chroma = 0.0025;
  private levels: number;

  constructor(private r: THREE.WebGLRenderer, quality: 'high' | 'low') {
    const opts = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
    this.hdr = new THREE.WebGLRenderTarget(1, 1, { ...opts, depthBuffer: true, samples: quality === 'high' ? 4 : 0 });
    this.levels = quality === 'high' ? 6 : 5;
    for (let i = 0; i < this.levels; i++) this.mips.push(new THREE.WebGLRenderTarget(1, 1, opts));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    const mk = (frag: string, u: Record<string, THREE.IUniform>, blend: THREE.Blending = THREE.NoBlending) => new THREE.ShaderMaterial({ vertexShader: FS_VERT, fragmentShader: frag, uniforms: u, depthTest: false, depthWrite: false, blending: blend });
    this.down = mk(DOWN_FRAG, { uSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uThresh: { value: 0 } });
    this.up = mk(UP_FRAG, { uSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uW: { value: 1 } }, THREE.AdditiveBlending);
    this.comp = mk(COMPOSITE_FRAG, { uHDR: { value: null }, uBloom: { value: null }, uExposure: { value: 1 }, uBloomI: { value: 0.5 }, uChroma: { value: 0.0025 }, uTime: { value: 0 } });
    this.quad = new THREE.Mesh(g, this.down);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }
  resize(w: number, h: number) {
    this.hdr.setSize(w, h);
    let mw = w, mh = h;
    for (const m of this.mips) { mw = Math.max(1, mw >> 1); mh = Math.max(1, mh >> 1); m.setSize(mw, mh); }
  }
  private pass(mat: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null) {
    this.quad.material = mat;
    this.r.setRenderTarget(target);
    this.r.render(this.scene, this.cam);
  }
  render(time: number) {
    // downsample chain (first pass soft-thresholds so only genuinely bright light blooms)
    let src: THREE.WebGLRenderTarget = this.hdr;
    for (let i = 0; i < this.mips.length; i++) {
      this.down.uniforms.uSrc.value = src.texture;
      this.down.uniforms.uTexel.value.set(1 / src.width, 1 / src.height);
      this.down.uniforms.uThresh.value = i === 0 ? 0.9 : 0;
      this.pass(this.down, this.mips[i]);
      src = this.mips[i];
    }
    // upsample, accumulating into each larger level
    for (let i = this.mips.length - 1; i > 0; i--) {
      const s = this.mips[i], d = this.mips[i - 1];
      this.up.uniforms.uSrc.value = s.texture;
      this.up.uniforms.uTexel.value.set(1 / s.width, 1 / s.height);
      this.up.uniforms.uW.value = 0.85;
      this.r.autoClear = false;
      this.pass(this.up, d);
    }
    const u = this.comp.uniforms;
    u.uHDR.value = this.hdr.texture; u.uBloom.value = this.mips[0].texture;
    u.uExposure.value = this.exposure; u.uBloomI.value = this.bloom; u.uChroma.value = this.chroma; u.uTime.value = time % 100;
    this.pass(this.comp, null);
  }
  dispose() { this.hdr.dispose(); for (const m of this.mips) m.dispose(); }
}

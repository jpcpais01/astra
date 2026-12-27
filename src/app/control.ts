// Where the sky view points: moved by hand, slewing to a target, or following the device.
import { signal } from '@preact/signals';
import { SkyCamera, worldToAltAz } from '../core/camera';
import { AltAz, D2R, V3, add, clamp, cross, lerp, mul, normalize, wrap180, wrap360 } from '../core/math';
import type { Site } from '../core/time';

const WIDEST = 110, CLOSEST = 0.4;
export class SkyControl {
  alt = 38; az = 180; /** vertical field, degrees */ fov = 80;
  /** the shape of the view; a wide window would stretch the sky at its sides with a phone's tall field */ aspect = 0.5;
  private target: { alt: number; az: number; fov: number } | null = null;
  private vAlt = 0; private vAz = 0;
  /** Point the phone at the sky and the view follows */ readonly follow = signal(false);
  private phone: V3[] | null = null; private smooth: V3[] | null = null; private touching = false;
  /** kept centred on the selected object while time passes, until the view is moved by hand */ locked = false;

  get moving() { return !!this.target || this.follow.peek() || this.touching || Math.hypot(this.vAlt, this.vAz) > 0.01; }
  /** a comfortable field for this window, and the widest that still looks like a sky */
  get home() { return this.fit(80, 105); }
  private get widest() { return this.fit(WIDEST, 130); }
  private fit(fov: number, across: number) { return Math.min(fov, (2 * Math.atan(Math.tan((across * D2R) / 2) / Math.max(this.aspect, 0.01))) / D2R); }
  resize(aspect: number) {
    const home = Math.abs(this.fov / this.home - 1) < 0.02; this.aspect = aspect;
    if (home) this.fov = this.home;
    this.fov = Math.min(this.fov, this.widest);
  }

  aim(to: AltAz, fov = this.fov) { this.vAlt = this.vAz = 0; this.target = { alt: clamp(to.alt, -10, 89), az: to.az, fov: Math.min(fov, this.widest) }; this.locked = true; }
  /** The locked object has moved */
  track(to: AltAz) {
    if (!this.locked || this.follow.peek()) return;
    const alt = clamp(to.alt, -10, 89);
    if (this.target) this.target = { alt, az: to.az, fov: this.target.fov }; else { this.alt = alt; this.az = to.az; }
  }
  touch(down: boolean) { this.touching = down; if (down) { this.target = null; this.vAlt = this.vAz = 0; } }
  drag(dx: number, dy: number, height: number) {
    this.follow.value = false; this.locked = false;
    const k = this.fov / height;
    this.az = wrap360(this.az - (dx * k) / Math.max(Math.cos(this.alt * D2R), 0.2)); this.alt = clamp(this.alt + dy * k, -15, 89.5);
  }
  /** pixels per second on release */
  fling(vx: number, vy: number, height: number) {
    if (Math.hypot(vx, vy) > 200) { const k = this.fov / height; this.vAz = (-vx * k) / Math.max(Math.cos(this.alt * D2R), 0.2); this.vAlt = vy * k; }
  }
  zoom(factor: number) { this.fov = clamp(this.fov / factor, CLOSEST, this.widest); }
  /** Zooms while the sky under a point of the view stays there */
  zoomAt(factor: number, x: number, y: number, w: number, h: number) {
    if (this.follow.peek()) { this.zoom(factor); return; }
    const before = worldToAltAz(this.camera(w, h).unproject(x, y));
    this.target = null; this.vAlt = this.vAz = 0; this.zoom(factor);
    if (this.locked) return; // stays on the object it follows
    const after = worldToAltAz(this.camera(w, h).unproject(x, y));
    if (Math.abs(before.alt) < 80 && Math.abs(after.alt) < 80) { this.az = wrap360(this.az + wrap180(before.az - after.az)); this.alt = clamp(this.alt + before.alt - after.alt, -15, 89.5); }
  }
  zoomTo(to: AltAz, factor: number) { this.locked = false; this.target = { alt: to.alt, az: to.az, fov: clamp(this.fov / factor, CLOSEST, this.widest) }; }
  /** From the keyboard: a share of the view each way, and a zoom */
  nudge(right: number, up: number, zoom = 1) {
    const from = this.target ?? this, fov = clamp(from.fov / zoom, CLOSEST, this.widest);
    if (right || up) { this.follow.value = false; this.locked = false; }
    this.target = { alt: clamp(from.alt + up * fov * 0.2, -15, 89), az: wrap360(from.az + (right * fov * 0.2) / Math.max(Math.cos(from.alt * D2R), 0.2)), fov };
  }
  reset() { this.locked = false; this.target = { alt: clamp(this.alt, 20, 60), az: this.az, fov: this.home }; }

  /** Advance animations by dt seconds */
  step(dt: number) {
    const t = this.target;
    if (t) {
      const k = 1 - Math.exp(-dt * 5), d = wrap180(t.az - this.az);
      this.az = wrap360(this.az + d * k); this.alt += (t.alt - this.alt) * k; this.fov = Math.exp(lerp(Math.log(this.fov), Math.log(t.fov), k));
      if (Math.abs(d) < 0.01 && Math.abs(t.alt - this.alt) < 0.01 && Math.abs(t.fov / this.fov - 1) < 0.002) this.target = null;
    }
    if (!this.touching && Math.hypot(this.vAlt, this.vAz) > 0.01) {
      this.az = wrap360(this.az + this.vAz * dt); this.alt = clamp(this.alt + this.vAlt * dt, -15, 89.5);
      const f = Math.exp(-dt * 4); this.vAz *= f; this.vAlt *= f;
    }
    const p = this.phone;
    if (this.follow.peek() && p) {
      const s = this.smooth, k = 1 - Math.exp(-dt * 12);
      if (!s) this.smooth = p;
      else { const f = normalize(add(s[2], add(p[2], s[2], -1), k)), r = normalize(cross(f, add(s[1], add(p[1], s[1], -1), k))); this.smooth = [r, cross(r, f), f]; }
      const h = worldToAltAz(this.smooth![2]); this.alt = clamp(h.alt, -15, 89.5); this.az = h.az;
    } else this.smooth = null;
  }
  camera(w: number, h: number) {
    const s = this.smooth;
    return this.follow.peek() && s ? new SkyCamera(w, h, this.fov, s[0], s[1], s[2]) : SkyCamera.looking(w, h, this.fov, this.alt, this.az);
  }

  /** Feeds the device's orientation in. Returns a function that stops listening. */
  listen(site: Site): () => void {
    let decl = 0, stopped = false, turned: number | null = null;
    // the compass points to magnetic north; the World Magnetic Model turns it to true north
    import('geomagnetism').then((g) => { if (!stopped) decl = g.default.model(new Date(), { allowOutOfBoundsModel: true }).point([site.lat, site.lon]).decl * D2R; }).catch(() => {});
    const on = (e: DeviceOrientationEvent & { webkitCompassHeading?: number }) => {
      if (e.beta == null || e.gamma == null || e.alpha == null) return;
      let a = e.alpha;
      if (e.webkitCompassHeading != null) {
        // iOS turns freely from where it started and gives the compass apart: the difference is read with the phone held low, where the compass is sure
        if (turned == null || Math.abs(e.beta) < 50) { const d = wrap360(360 - e.webkitCompassHeading - e.alpha); turned = turned == null ? d : wrap360(turned + wrap180(d - turned) * 0.1); }
        a += turned;
      } else if (!e.absolute) return;
      this.phone = axes(a, e.beta, e.gamma, (screen.orientation?.angle ?? Number((window as { orientation?: number }).orientation ?? 0)), decl);
    };
    const name = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation';
    window.addEventListener(name, on as EventListener);
    return () => { stopped = true; window.removeEventListener(name, on as EventListener); this.phone = this.smooth = null; };
  }
  get listening() { return !!this.phone; }
}
/** The screen's right and up, and the direction out of its back, in the world frame (x east, y up, z south) */
export function axes(alpha: number, beta: number, gamma: number, turn: number, decl: number): V3[] {
  const [ca, cb, cg] = [alpha, beta, gamma].map((x) => Math.cos(x * D2R)), [sa, sb, sg] = [alpha, beta, gamma].map((x) => Math.sin(x * D2R));
  // columns of Rz(alpha) Rx(beta) Ry(gamma): the device's axes in east, north, up
  const x: V3 = [ca * cg - sa * sb * sg, sa * cg + ca * sb * sg, -cb * sg], y: V3 = [-sa * cb, ca * cb, sb], z: V3 = [ca * sg + sa * sb * cg, sa * sg - ca * sb * cg, cb * cg];
  const world = (v: V3): V3 => { const e = v[0] * Math.cos(decl) + v[1] * Math.sin(decl), n = -v[0] * Math.sin(decl) + v[1] * Math.cos(decl); return [e, v[2], -n]; };
  const c = Math.cos(turn * D2R), s = Math.sin(turn * D2R);
  return [world(add(mul(x, c), y, -s)), world(add(mul(x, s), y, c)), mul(world(z), -1)];
}

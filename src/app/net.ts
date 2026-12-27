// Survey pictures from CDS Strasbourg, kept on the device so a target opens at once the next time.
import { fmt } from '../core/math';

/** DSS2 colour survey imagery */
export const surveyUrl = (ra: number, dec: number, fovDeg: number, w: number, h: number) =>
  `https://alasky.cds.unistra.fr/hips-image-services/hips2fits?hips=CDS%2FP%2FDSS2%2Fcolor&width=${w}&height=${h}&fov=${fmt(fovDeg, 4)}&projection=TAN&coordsys=icrs&ra=${fmt(ra, 5)}&dec=${fmt(dec, 5)}&format=jpg`;

const STORE = 'astra-pictures';
const store = async () => { try { return await caches.open(STORE); } catch { return null; } }; // not available in some private windows
let running = 0;
const queue: (() => void)[] = [];
const asked = new Map<string, Promise<Blob | null>>();

async function load(url: string, wanted: () => boolean): Promise<Blob | null> {
  const c = await store(), hit = await c?.match(url).catch(() => undefined);
  if (hit) return hit.blob();
  // a few at a time, as a guest on a public service
  if (running >= 3) await new Promise<void>((r) => queue.push(r)); else running++;
  try {
    if (!wanted()) return null; // scrolled away while waiting its turn
    const r = await fetch(url, { signal: AbortSignal.timeout(35000) });
    if (!r.ok || !r.headers.get('content-type')?.startsWith('image')) return null;
    if (c) {
      await c.put(url, r.clone()).catch(() => {});
      // keep the newest hundred or so
      const keys = await c.keys(); if (keys.length > 120) await Promise.all(keys.slice(0, 30).map((k) => c.delete(k)));
    }
    return await r.blob();
  } catch { return null; } finally { const next = queue.shift(); if (next) next(); else running--; }
}
/** The picture at an address, or null when it can't be had now */
export function picture(url: string, wanted: () => boolean = () => true): Promise<Blob | null> {
  let p = asked.get(url);
  if (!p) { asked.set(url, (p = load(url, wanted))); p.finally(() => asked.delete(url)); }
  return p;
}

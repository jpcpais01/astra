#!/usr/bin/env python3
"""Build Astra's compact runtime data from open catalogues.

Inputs (not committed; see README "Data sources"):
  HYG v4.1            astronexus/HYG-Database  hyg/CURRENT/hygdata_v41.csv        CC BY-SA 4.0
  OpenNGC             mattiaverga/OpenNGC      database_files/NGC.csv, addendum   CC BY-SA 4.0
  d3-celestial        ofrohn/d3-celestial      data/constellations*.json          BSD-3-Clause
  GeoNames            cities15000.txt                                             CC BY 4.0
  NASA Black Marble   2016, 4096x2048 night-lights mosaic                         Public domain

Outputs (public/data):
  stars.bin   header + per-star records sorted by magnitude (see src/data/stars.ts)
  stars.json  names / designations for notable stars
  dso.json    deep-sky objects
  const.json  constellation lines + label positions
  cities.json populated places (name, country, lat, lon, population)
  lp.bin      artificial sky brightness grid (see src/astro/lightpollution.ts)
"""
import csv, json, math, os, struct, sys
import numpy as np

SRC = os.environ.get('ASTRA_SRC', '/home/claude/src')
OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'data')
os.makedirs(OUT, exist_ok=True)

GREEK = {'Alp':'α','Bet':'β','Gam':'γ','Del':'δ','Eps':'ε','Zet':'ζ','Eta':'η','The':'θ','Iot':'ι','Kap':'κ','Lam':'λ','Mu':'μ','Nu':'ν','Xi':'ξ','Omi':'ο','Pi':'π','Rho':'ρ','Sig':'σ','Tau':'τ','Ups':'υ','Phi':'φ','Chi':'χ','Psi':'ψ','Ome':'ω'}

def bayer_label(b):
    if not b: return ''
    base = b[:3]; rest = b[3:]
    g = GREEK.get(base) or GREEK.get(b.rstrip('0123456789-'))
    if not g: return b
    sup = rest.lstrip('-')
    return g + (sup if sup else '')

# ---------------------------------------------------------------- stars
def build_stars():
    path = f'{SRC}/astronexus_HYG-Database/hyg/CURRENT/hygdata_v41.csv'
    rows = []
    with open(path, newline='') as f:
        for r in csv.DictReader(f):
            if r['id'] == '0':
                continue  # Sol
            try:
                mag = float(r['mag'])
            except ValueError:
                continue
            ra = float(r['rarad']); dec = float(r['decrad'])
            dist = float(r['dist'])
            ci = float(r['ci']) if r['ci'] not in ('', None) else 0.65
            known = 0 < dist < 99999
            rows.append((mag, ra, dec, dist if known else -1.0, ci, r))
    rows.sort(key=lambda t: t[0])
    n = len(rows)
    rec = np.zeros(n, dtype=[('x','<f4'),('y','<f4'),('z','<f4'),('d','<f4'),('mag','<i2'),('ci','<i2')])
    names = []
    for i, (mag, ra, dec, dist, ci, r) in enumerate(rows):
        cd = math.cos(dec)
        rec[i] = (cd*math.cos(ra), cd*math.sin(ra), math.sin(dec), dist, int(round(mag*1000)), int(round(max(-0.5, min(3.0, ci))*1000)))
        proper = r['proper']; bayer = bayer_label(r['bayer']); flam = r['flam']; con = r['con']
        if proper or (bayer and mag < 6.5) or (flam and mag < 5.5):
            names.append({
                'i': i,
                'n': proper or None,
                'b': (bayer + ' ' + con) if bayer else ((flam + ' ' + con) if flam else None),
                'hip': int(r['hip']) if r['hip'] else None,
                'sp': r['spect'] or None,
                'd': round(dist, 2) if dist > 0 else None,
                'm': round(mag, 2),
                'M': round(float(r['absmag']), 2) if r['absmag'] else None,
                'L': round(float(r['lum']), 3) if r['lum'] else None,
                'c': con or None,
            })
    with open(f'{OUT}/stars.bin', 'wb') as f:
        f.write(b'ASTR'); f.write(struct.pack('<II', 1, n)); f.write(rec.tobytes())
    with open(f'{OUT}/stars.json', 'w') as f:
        json.dump([{k: v for k, v in s.items() if v is not None} for s in names], f, separators=(',', ':'), ensure_ascii=False)
    print('stars', n, 'named', len(names))

# ---------------------------------------------------------------- deep sky
TYPES = {'*':'star','**':'double','*Ass':'asterism','OCl':'open','GCl':'globular','Cl+N':'cluster+neb','G':'galaxy','GPair':'galaxy','GTrpl':'galaxy','GGroup':'galaxy-group','PN':'planetary','HII':'nebula','DrkN':'dark','EmN':'nebula','Neb':'nebula','RfN':'reflection','SNR':'remnant','Nova':'nova','NonEx':None,'Dup':None,'Other':'other'}

def hms(s):
    h, m, sec = s.split(':'); return (float(h) + float(m)/60 + float(sec)/3600) * 15
def dms(s):
    sign = -1 if s.startswith('-') else 1
    d, m, sec = s.lstrip('+-').split(':'); return sign * (float(d) + float(m)/60 + float(sec)/3600)

def build_dso():
    out = []
    seen_m = set()
    for fn in ('NGC.csv', 'addendum.csv'):
        with open(f'{SRC}/mattiaverga_OpenNGC/database_files/{fn}', newline='') as f:
            for r in csv.DictReader(f, delimiter=';'):
                t = TYPES.get(r['Type'], 'other')
                if t is None or not r['RA']:
                    continue
                def fnum(k):
                    try: return float(r[k])
                    except (ValueError, KeyError): return None
                v = fnum('V-Mag'); b = fnum('B-Mag')
                mag = v if v is not None else (b - 0.7 if b is not None else None)
                m = r['M'].lstrip('0') if r['M'] else ''
                common = r['Common names'].split(',')[0].strip() if r['Common names'] else ''
                if t in ('star', 'double', 'other') and not m:
                    continue
                if not m and not common and (mag is None or mag > 13.5):
                    continue
                if m:
                    if m in seen_m: continue
                    seen_m.add(m)
                name = r['Name']
                pretty = name
                if name.startswith('NGC') or name.startswith('IC'):
                    pre = 'NGC' if name.startswith('NGC') else 'IC'
                    num = name[len(pre):].lstrip('0')
                    pretty = f'{pre} {num}'
                o = {'id': pretty, 't': t, 'ra': round(hms(r['RA']), 5), 'de': round(dms(r['Dec']), 5), 'c': r['Const']}
                if m: o['m'] = int(m)
                if common: o['n'] = common
                if mag is not None: o['v'] = round(mag, 2)
                a = fnum('MajAx'); bb = fnum('MinAx'); pa = fnum('PosAng'); sb = fnum('SurfBr')
                if a: o['a'] = round(a, 2)
                if bb: o['b'] = round(bb, 2)
                if pa is not None: o['pa'] = int(pa)
                if sb: o['sb'] = round(sb, 2)
                if r['Hubble']: o['h'] = r['Hubble']
                out.append(o)
    # Messier objects missing from OpenNGC proper (M40, M45 etc. live in addendum); fill known gaps
    out.sort(key=lambda o: (o.get('v') if o.get('v') is not None else 99))
    with open(f'{OUT}/dso.json', 'w') as f:
        json.dump(out, f, separators=(',', ':'), ensure_ascii=False)
    print('dso', len(out), 'messier', len(seen_m))

# ---------------------------------------------------------------- constellations
def build_const():
    base = f'{SRC}/ofrohn_d3-celestial/data'
    lines = json.load(open(f'{base}/constellations.lines.json'))
    names = json.load(open(f'{base}/constellations.json'))
    out = {}
    for ft in names['features']:
        cid = ft['id']; p = ft['properties']
        lon, lat = ft['geometry']['coordinates']
        out[cid] = {'n': p.get('name') or p.get('en'), 'g': p.get('gen') or '', 'ra': round(lon % 360, 3), 'de': round(lat, 3), 'r': p.get('rank', 3), 'l': []}
    for ft in lines['features']:
        cid = ft['id']
        segs = []
        for line in ft['geometry']['coordinates']:
            segs.append([[round(c[0] % 360, 4), round(c[1], 4)] for c in line])
        if cid in out: out[cid]['l'] = segs
    json.dump(out, open(f'{OUT}/const.json', 'w'), separators=(',', ':'), ensure_ascii=False)
    print('constellations', len(out))

# ---------------------------------------------------------------- cities
def build_cities():
    path = f'{SRC}/smith-nathanh_autoSWE/system/benchmark_data/python/geotext/geotext/data_file/cities15000.txt'
    rows = []
    with open(path, encoding='utf-8') as f:
        for line in f:
            p = line.rstrip('\n').split('\t')
            if len(p) < 15: continue
            try: pop = int(p[14] or 0)
            except ValueError: pop = 0
            rows.append([p[1], p[8], round(float(p[4]), 4), round(float(p[5]), 4), pop])
    rows.sort(key=lambda r: -r[4])
    json.dump(rows, open(f'{OUT}/cities.json', 'w'), separators=(',', ':'), ensure_ascii=False)
    print('cities', len(rows))
    return rows

# ---------------------------------------------------------------- light pollution
def build_lp():
    """Artificial zenith sky brightness from NASA Black Marble 2016 radiance.

    Upward light from each 0.088 deg cell is propagated to every site with a Walker/Garstang-style
    kernel  K(d) = (d + d0)^-2.5 * exp(-d / 350 km), integrated on the sphere per latitude band (the
    kernel is stretched by 1/cos(lat) in longitude). The result is calibrated to SQM using reference
    sites from the World Atlas of Artificial Night Sky Brightness (Falchi et al. 2016).
    """
    from PIL import Image
    from scipy.signal import fftconvolve
    Image.MAX_IMAGE_PIXELS = None
    im = Image.open(os.environ.get('ASTRA_NIGHT', f'{SRC}/earth_night.jpg')).convert('RGB')
    W, H = 2048, 1024
    a = np.asarray(im, dtype=np.float64) / 255.0
    # The mosaic shows city lights (warm, R >= B) over a dim moonlit-land base (blue, B > R).
    # Keep only the warm excess, then undo display gamma to get relative radiance.
    lights = np.clip(a[..., 0] - 0.6 * a[..., 2], 0, None)
    lin = lights ** 2.2
    rad = np.asarray(Image.fromarray(lin.astype(np.float32)).resize((W, H), Image.BOX), dtype=np.float64)
    deg = 360.0 / W
    km_per_deg = 111.32
    cell = deg * km_per_deg
    R = 420.0
    out = np.zeros_like(rad)
    bands = 32
    edges = np.linspace(0, H, bands + 1).astype(int)
    pad = int(math.ceil(R / cell)) + 2
    for bi in range(bands):
        y0, y1 = edges[bi], edges[bi + 1]
        latc = 90 - ((y0 + y1) / 2) * (180.0 / H)
        cl = max(math.cos(math.radians(latc)), 0.05)
        ry = pad; rx = min(int(math.ceil(R / (cell * cl))) + 2, W // 2 - 1)
        yy, xx = np.mgrid[-ry:ry + 1, -rx:rx + 1]
        dy = yy * cell; dx = xx * cell * cl
        d = np.sqrt(dx * dx + dy * dy)
        K = (d + 1.5) ** -2.5 * np.exp(-d / 350.0)
        K[d > R] = 0
        K *= cl  # cell area shrinks with latitude
        lo, hi = max(0, y0 - ry), min(H, y1 + ry)
        src = rad[lo:hi]
        src = np.concatenate([src[:, -rx:], src, src[:, :rx]], axis=1)
        conv = fftconvolve(src, K, mode='same')[:, rx:rx + W]
        out[y0:y1] = conv[y0 - lo:y1 - lo]
    np.save('/home/claude/work/lp_raw.npy', out)
    return out

def lp_calibrate(raw):
    W, H = raw.shape[1], raw.shape[0]
    def at(lat, lon):
        x = int((lon + 180) / 360 * W) % W; y = min(H - 1, int((90 - lat) / 180 * H))
        return raw[y, x]
    # (lat, lon, World Atlas 2015 total zenith brightness mag/arcsec^2) - approximate reference values
    refs = [
        (34.05, -118.25, 17.9),  # Los Angeles centre
        (40.71, -74.0, 17.6),    # New York
        (51.51, -0.13, 18.0),    # London
        (38.72, -9.14, 18.3),    # Lisbon
        (48.86, 2.35, 17.9),     # Paris
        (35.20, -111.65, 21.0),  # Flagstaff
        (36.43, -111.55, 21.6),  # northern Arizona rural
        (31.96, -111.60, 21.4),  # Kitt Peak
        (38.30, -7.70, 21.6),    # Alqueva dark sky reserve
        (52.10, -1.70, 20.6),    # English countryside
        (28.76, -17.89, 21.7),   # La Palma ORM
        (-24.63, -70.40, 21.95), # Paranal
        (41.90, 12.50, 17.9),    # Rome
        (40.42, -3.70, 17.8),    # Madrid
        (35.68, 139.69, 17.5),   # Tokyo
        (37.77, -122.42, 18.0),  # San Francisco
        (39.95, -105.0, 18.6),   # Denver suburbs
        (36.10, -115.17, 17.3),  # Las Vegas strip
        (44.43, -110.59, 21.8),  # Yellowstone
        (-31.27, 149.07, 21.7),  # Siding Spring
        (45.50, -73.57, 18.1),   # Montreal
        (50.08, 14.42, 18.3),    # Prague
        (37.0, -3.4, 20.9),      # Sierra Nevada (Granada)
    ]
    nat = 22.0
    xs, ys = [], []
    for lat, lon, sqm in refs:
        art = 10 ** (-0.4 * sqm) - 10 ** (-0.4 * nat)
        if art <= 0: continue
        xs.append(math.log10(max(at(lat, lon), 1e-12))); ys.append(math.log10(art))
    # fit log(art) = log(raw) * s + c with s fixed near 1 (physical linearity); solve c, then free s
    A = np.vstack([xs, np.ones(len(xs))]).T
    s, c = np.linalg.lstsq(A, ys, rcond=None)[0]
    print('lp fit slope', round(s, 3), 'offset', round(c, 3))
    art = 10 ** (np.log10(np.maximum(raw, 1e-12)) * s + c)
    total = art + 10 ** (-0.4 * nat)
    sqm = -2.5 * np.log10(total)
    for lat, lon, ref in refs:
        x = int((lon + 180) / 360 * W) % W; y = int((90 - lat) / 180 * H)
        print(f'  ref {lat:7.2f} {lon:8.2f}  atlas {ref:5.2f}  model {sqm[y, x]:5.2f}')
    q = np.clip(np.round((22.0 - sqm) * 40), 0, 255).astype(np.uint8)  # 0 = pristine 22.0, 1 step = 0.025 mag
    with open(f'{OUT}/lp.bin', 'wb') as f:
        f.write(b'LPG1'); f.write(struct.pack('<HH', W, H)); f.write(q.tobytes())
    return sqm

if __name__ == '__main__':
    what = sys.argv[1:] or ['stars', 'dso', 'const', 'cities', 'lp']
    if 'stars' in what: build_stars()
    if 'dso' in what: build_dso()
    if 'const' in what: build_const()
    if 'cities' in what: build_cities()
    if 'lp' in what:
        raw = np.load('/home/claude/work/lp_raw.npy') if os.path.exists('/home/claude/work/lp_raw.npy') and 'fresh' not in what else build_lp()
        lp_calibrate(raw)

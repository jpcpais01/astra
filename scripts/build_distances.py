#!/usr/bin/env python3
"""Distances of the deep-sky catalogue, in light-years, for the Android app.

usage: build_distances.py NGC.csv addendum.csv named_objects.json public/data/dso.json out.txt

In order of trust:
  1. BEST: published measurements of the well-known objects (Gaia, Cepheids, red-giant tips, masers), rounded
  2. globular clusters: Baumgardt & Vasiliev, as tabulated by galpy (BSD licence)
  3. open clusters and planetary nebulae: Gaia parallaxes listed by OpenNGC (CC BY-SA 4.0)
  4. clusters and nebulae that belong to the Magellanic Clouds: the distance of the Cloud
  5. galaxies: OpenNGC redshifts, in the Local Group's frame with H0 = 70. Marked "~": good to a fifth or so.
     Too close for the expansion to tell, or no data at all: left out.
"""
import csv, json, math, re, sys

BEST = """
M1 6500|M8 4100|M16 5700|M17 5500|M20 4100|M24 10000|M27 1270|M42 1340|M43 1340|M45 444|M57 2570|M78 1350
M31 2.5e6|M32 2.5e6|M33 2.73e6|M110 2.69e6|M81 11.8e6|M82 11.5e6|M101 21e6|M51 28e6|M63 29e6|M64 17e6|M65 36e6|M66 36e6
M74 32e6|M77 45e6|M83 15e6|M94 14e6|M95 33e6|M96 35e6|M104 31e6|M105 35e6|M106 25e6
M49 55e6|M58 62e6|M59 49e6|M60 55e6|M61 52e6|M84 60e6|M85 58e6|M86 55e6|M87 54e6|M89 50e6|M90 54e6|M91 52e6|M98 46e6|M99 49e6|M100 53e6
NGC 2238 5000|NGC 7000 2600|IC 5070 2600|NGC 6960 2400|NGC 6992 2400|NGC 3372 7500|ESO056-115 163000|NGC 292 204000|NGC 2070 163000
C014 7500|IC 434 1300|C041 153|Mel111 280|NGC 2024 1300|NGC 1977 1300|NGC 1499 1300|NGC 2174 6400|NGC 2264 2350|IC 1805 6500|IC 1848 6500
IC 405 1500|IC 443 5000|IC 5146 2500|NGC 6888 5600|NGC 7023 1100|NGC 7635 8000|NGC 6357 5700|NGC 6334 5500|C009 2700|NGC 1909 900
NGC 6188 4000|IC 4604 450|IC 2944 6500|NGC 281 9200|IC 1396 3000|IC 2177 3700|HCG092 290e6|NGC 7293 655
NGC 5128 12e6|NGC 253 11.4e6|NGC 891 30e6|NGC 4565 39e6|NGC 4631 24e6|NGC 6946 25e6|NGC 7331 46e6|NGC 3628 35e6
NGC 55 6.5e6|NGC 300 6.1e6|NGC 247 11.7e6|NGC 2403 10.4e6|NGC 4449 13e6|NGC 4244 14e6|IC 342 11e6|NGC 185 2.05e6|NGC 147 2.4e6|IC 10 2.4e6
IC 1613 2.4e6|NGC 6822 1.6e6|NGC 4236 14.5e6|NGC 2976 11.7e6|NGC 3077 12.5e6|NGC 4945 12e6|NGC 1313 14e6|NGC 1097 45e6|NGC 1365 60e6
NGC 1316 62e6|NGC 2903 30e6|NGC 4038 72e6|NGC 4039 72e6|NGC 3115 32e6|NGC 5907 54e6|NGC 4214 9.7e6|NGC 1569 11e6|NGC 7793 12e6|NGC 6744 30e6
NGC 2841 46e6|NGC 4395 14e6|NGC 1399 65e6|NGC 5866 50e6|NGC 650 3400|NGC 3521 37e6|ESO356-004 460000|ESO351-030 280000
NGC 1980 1340|NGC 1981 1250|NGC 1973 1300|NGC 1975 1300|NGC 2071 1350|NGC 1999 1350|NGC 1555 470|IC 4592 450|NGC 2175 6400|NGC 7027 3000|NGC 3918 4900
"""
# their listed central star is another star, or the parallax can't be trusted
DOUBTFUL = {"IC 4406", "IC 2165", "NGC 5873", "NGC 6803", "NGC 6804"}
LY = 3.26156
C = 299792.458


def norm(s):
    m = re.match(r"(NGC|IC)\s*0*(\d+)(.*)", s)
    return f"{m[1]} {m[2]}{m[3]}" if m else s


def sep(ra1, de1, ra2, de2):
    a, b, c, d = map(math.radians, (ra1, de1, ra2, de2))
    return math.degrees(math.acos(min(1, math.sin(b) * math.sin(d) + math.cos(b) * math.cos(d) * math.cos(a - c))))


def local_group(v, ra, de):
    """Heliocentric velocity to the Local Group's frame (Karachentsev & Makarov 1996: 316 km/s towards l=93, b=-4)"""
    return v + 316 * math.cos(math.radians(sep(ra, de, 319.0, 48.0)))


def main(ngc, addendum, named, dso, out):
    table = {}
    for f in (ngc, addendum):
        for r in csv.DictReader(open(f, encoding="utf-8"), delimiter=";"):
            table[norm(r["Name"])] = r
    j = json.load(open(named))
    globular = {norm(n): j[n]["distance"] for n in j["_collections"]["MWglobularclusters"] if "distance" in j.get(n, {})}
    best = {}
    for e in BEST.replace("\n", "|").split("|"):
        if e.strip():
            k, d = e.strip().rsplit(" ", 1)
            best[k] = float(d)
    rows, used = [], set()
    for x in json.load(open(dso)):
        i, r = x["id"], table.get(x["id"], {})
        m = f"M{x['m']}" if x.get("m") else None
        z, pax = float(r.get("Redshift") or 0), float(r.get("Pax") or 0)
        d, rough = best.get(i) or best.get(m), False
        if d:
            used.add(i if i in best else m)
        elif x["t"] == "globular":
            d = globular.get(i, 0) * LY * 1000
        elif x["t"] in ("open", "cluster+neb") and pax > 0.15:
            d = 1000 * LY / (pax + 0.04)  # Gaia reads parallaxes slightly too small
        elif x["t"] == "planetary" and pax > 0.3 and i not in DOUBTFUL:
            d = 1000 * LY / (pax + 0.03); rough = True
        elif x["t"] in ("galaxy", "galaxy-group") and r.get("Redshift"):
            v = local_group(z * C, x["ra"], x["de"]); rough = True
            if sep(x["ra"], x["de"], 187.7, 12.39) < 8 and v < 2600:
                d = 54e6  # in the Virgo Cluster, where orbits swamp the expansion
            elif v > 700:
                q = v / C
                d = C / 70 * (q - 0.725 * q * q) * LY * 1e6  # the time light has travelled
        if not d and x["t"] not in ("galaxy", "galaxy-group", "double", "planetary"):  # what fills the Magellanic Clouds
            if sep(x["ra"], x["de"], 80.9, -69.76) < 5:
                d, rough = 163000, True
            elif sep(x["ra"], x["de"], 13.2, -72.8) < 2.2:
                d, rough = 204000, True
        if d:
            rows.append(f"{i}|{'~' if rough else ''}{float(f'{d:.3g}'):.0f}")
    for k in set(best) - used:  # objects the app adds itself
        rows.append(f"{k}|{best[k]:.0f}")
    open(out, "w").write("\n".join(sorted(rows)) + "\n")
    print(len(rows), "distances; not in the catalogue:", sorted(set(best) - used))


if __name__ == "__main__":
    main(*sys.argv[1:])

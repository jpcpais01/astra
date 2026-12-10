#!/usr/bin/env python3
"""Re-encode planet / moon / sky textures to WebP in two levels (full + 1k preview).
Sources and licences are listed in public/tex/CREDITS.md."""
import os, sys
from PIL import Image
Image.MAX_IMAGE_PIXELS = None
SRC = os.environ.get('ASTRA_SRC', '/home/claude/src')
SF = '/home/claude/tex_sf'
SSS = f'{SRC}/vivekmishra5699_solar'
RSS = f'{SRC}/rss/4096/PluginData'
OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'tex')
os.makedirs(OUT, exist_ok=True)

J = [
  # name, source, full width, quality
  ('sun', f'{SSS}/8k_sun.jpg', 4096, 82),
  ('mercury', f'{SSS}/8k_mercury.jpg', 8192, 80),
  ('venus', f'{SF}/venus_color.jpg', 4096, 84),
  ('venus_surface', f'{SF}/venus_surface.jpg', 4096, 82),
  ('earth', f'{SF}/earth_color.jpg', 8192, 84),
  ('earth_night', f'{SRC}/Enyss_Ersiss-System/assets/Planet textures/8k_earth_nightmap.jpg', 8192, 82),
  ('earth_clouds', f'{SF}/earth_clouds.jpg', 8192, 78),
  ('moon', f'{SF}/moon_color.jpg', 8192, 84),
  ('mars', f'{SF}/mars_color.jpg', 8192, 82),
  ('jupiter', f'{SF}/jupiter_color.jpg', 4096, 88),
  ('saturn', f'{SF}/saturn_color.jpg', 4096, 88),
  ('uranus', f'{SF}/uranus_color.jpg', 2048, 90),
  ('neptune', f'{SF}/neptune_color.jpg', 2048, 90),
  ('io', f'{SF}/io_color.jpg', 4096, 84),
  ('europa', f'{SF}/europa_color.jpg', 4096, 84),
  ('ganymede', f'{SF}/ganymede_color.jpg', 4096, 84),
  ('callisto', f'{SF}/callisto_color.jpg', 4096, 84),
  ('titan', f'{SF}/titan_color.jpg', 2048, 86),
  ('enceladus', f'{SF}/enceladus_color.jpg', 4096, 84),
  ('triton', f'{SF}/triton_color.jpg', 2048, 86),
  ('pluto', f'{SF}/pluto_color.jpg', 4096, 84),
  ('milkyway', f'{SF}/sky_milkyway.jpg', 8192, 84),
  # Real Solar System pack (CC BY-NC-SA) for bodies without a public-domain global map in our set
  ('mimas', f'{RSS}/MimasColor.dds', 4096, 84),
  ('tethys', f'{RSS}/TethysColor.dds', 4096, 84),
  ('dione', f'{RSS}/DioneColor.dds', 4096, 84),
  ('rhea', f'{RSS}/RheaColor.dds', 4096, 84),
  ('iapetus', f'{RSS}/IapetusColor.dds', 4096, 84),
  ('miranda', f'{RSS}/MirandaColor.dds', 4096, 84),
  ('ariel', f'{RSS}/ArielColor.dds', 4096, 84),
  ('umbriel', f'{RSS}/UmbrielColor.dds', 4096, 84),
  ('titania', f'{RSS}/TitaniaColor.dds', 4096, 84),
  ('oberon', f'{RSS}/OberonColor.dds', 4096, 84),
  ('phobos', f'{RSS}/PhobosColor.dds', 2048, 86),
  ('deimos', f'{RSS}/DeimosColor.dds', 2048, 86),
  ('charon', f'{RSS}/CharonColor.dds', 4096, 84),
  ('ceres', f'{RSS}/CeresColor.dds', 4096, 84),
  ('vesta', f'{RSS}/VestaColor.dds', 2048, 86),
]
GRAY = {'dione'}
only = set(sys.argv[1:])
for name, src, w, q in J:
    if only and name not in only: continue
    im = Image.open(src)
    im = im.convert('L') if (im.mode == 'L' or name in GRAY or name == 'earth_clouds') else im.convert('RGB')
    if im.width > w: im = im.resize((w, w // 2), Image.LANCZOS)
    im.save(f'{OUT}/{name}.webp', 'WEBP', quality=q, method=6)
    lo = im.resize((1024, 512), Image.LANCZOS)
    lo.save(f'{OUT}/{name}_lo.webp', 'WEBP', quality=86, method=6)
    print(name, im.size, os.path.getsize(f'{OUT}/{name}.webp') // 1024, 'KB')
# Saturn ring: 1D radial strip with alpha
r = Image.open(f'{SSS}/8k_saturn_ring_alpha.png').convert('RGBA')
r.resize((2048, 64), Image.LANCZOS).save(f'{OUT}/saturn_ring.png')
print('ring ok')

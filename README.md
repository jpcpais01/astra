# Astra

An all-in-one web app for astronomers and stargazers: plan a night under your own sky, explore the galaxy in 3D, and ask Astro, an AI guide who can drive the whole app.

## What's inside

**Sky tonight**: a physically based planner for any place and time.
- Pick a site on the map or search a city. Light pollution comes from a Black Marble model calibrated to the Falchi World Atlas, so each site gets a Bortle class and a zenith brightness in mag/arcsec².
- Weather comes from Open-Meteo: hourly cloud layers, humidity, wind and aerosol optical depth, plus a seeing estimate. Past dates use the historical archive.
- 119,625 HYG stars, OpenNGC deep-sky objects and the planets (astronomy-engine) are drawn on a WebGL sky dome, which also models extinction, twilight, moonlight and the Milky Way.
- Each target gets a visibility grade for your gear (telescope, eyepiece or camera sensor, lens). The grade weighs surface brightness against sky brightness, image scale, field of view, altitude and cloud cover, and the target card says when the object is best placed.
- The night timeline shows darkness, Moon up and cloud cover. You can also find darker sites nearby.

**Cosmos**: a seamless 3D zoom from planetary surfaces out to the Local Group.
- Planets and moons sit at their real positions and orientations for the chosen time. Their textures go up to 8k and stream in as you approach. Earth has clouds, night lights, an ocean glint and an atmosphere. Saturn's rings cast and receive shadows, and eclipses darken the bodies they fall on.
- Stars are placed in true 3D from parallaxes, and the focused star gets an animated photosphere.
- Nebulae are ray-marched volumes. The Milky Way is a procedural barred spiral built on the Reid et al. (2019) arm layout, with globular clusters and real galaxy images placed by RA/Dec and distance.
- Rendering uses an HDR pipeline with bloom and ACES tone mapping. The engine is camera-relative and works in float64, with logarithmic depth from metres to megaparsecs.

**Astro**: an agent on the Claude API with tools to read app state, set location, time and gear, search targets, show objects in the sky, fly the 3D camera, toggle layers, read the forecast and find dark sites. It can also search the web.

## Run it

```bash
npm install
npm run dev          # http://localhost:5173
```

Astro needs an Anthropic API key on the server side. Locally, put it in `.env.local` (which is git-ignored):

```
ANTHROPIC_API_KEY=sk-ant-...
# optional
ASTRO_MODEL=claude-opus-5-5
ASTRO_EFFORT=medium
```

The Vite dev server serves `/api/astro` through a small middleware, so the chat works with `npm run dev`.

## Deploy on Vercel

1. Import the repository in Vercel. It detects Vite, and `vercel.json` sets the build and the function limits.
2. In Project Settings > Environment Variables, add `ANTHROPIC_API_KEY`. `ASTRO_MODEL` and `ASTRO_EFFORT` are optional.
3. Deploy. `api/astro.ts` runs as a Node function and streams each turn to the browser as server-sent events. The key never reaches the client.

Note that `/api/astro` has no authentication or rate limiting yet. Anyone who finds the URL can spend tokens on your key, so set a spend limit in the Anthropic Console, or put the route behind auth, before you share the link widely.

## Project layout

```
api/astro.ts          Vercel function: one Claude turn per request, streamed as SSE
src/astro/            ephemerides, gear optics, sky quality, visibility grading
src/data/             catalogues, light pollution grid, weather
src/sky/              sky dome renderer (WebGL)
src/cosmos/           3D engine: bodies, stars, nebulae, galaxy, post-processing, UI
src/agent/            Astro chat UI, tool schema and tool runner (runs in the browser)
src/ui/               panels, top bar, credits
public/data/          compact runtime catalogues built by scripts/build_data.py
public/tex/           WebP textures built by scripts/build_textures.py (see CREDITS.md)
```

## Rebuilding data and textures

The built files are committed, so you only need this to change them. Put the source catalogues and images in a folder and point `ASTRA_SRC` at it:

```bash
ASTRA_SRC=/path/to/sources npm run data       # stars, DSOs, constellations, cities, light pollution
ASTRA_SRC=/path/to/sources npm run textures   # planet and moon maps
```

The input files and their licences are listed at the top of each script.

## Data sources and licences

The in-app Credits panel (the ⓘ button) lists every source. In short:
- HYG v4.1 and OpenNGC (CC BY-SA 4.0)
- d3-celestial constellations (BSD-3)
- Distances in the Android app: OpenNGC, galpy (BSD-3) and published values, built by `scripts/build_distances.py`
- astronomy-engine (MIT)
- Open-Meteo (CC BY 4.0)
- NASA, USGS and NOAA imagery (public domain)
- Solar System Scope textures, and ESA/Hubble and ESO galaxy images (CC BY 4.0)

The maps of fifteen smaller moons and asteroids come from the Real Solar System pack, which is CC BY-NC-SA, so non-commercial use only. Details are in `public/tex/CREDITS.md`.

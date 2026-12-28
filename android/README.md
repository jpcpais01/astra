# Astra for Android

A native, portrait-only observing app: Kotlin, Jetpack Compose and OpenGL ES 3. It covers the sky side of Astra
(tonight's conditions, the live sky, targets and gear). The Cosmos view and the Astro chat stay on the web.

- `core/` is plain Kotlin with no Android in it: positions, sky brightness, weather, gear and target ranking.
  It is a port of the web app's `src/astro`, tested against astronomy-engine.
- `app/` holds the screens (`ui/`), the sky renderer (`gl/`) and what the phone provides (`data/`).
- The catalogues and textures are copied from `../public` at build time, so web and Android share one source.
- `core/.../EphemerisTables.kt` and its test fixtures are generated: `node scripts/build_android_ephemeris.mjs`.

## Build

Needs JDK 17 or newer and the Android SDK (platform 36), with `ANDROID_HOME` set.

```sh
cd android
./gradlew :core:test           # the observing engine's tests
./gradlew :app:assembleDebug   # app/build/outputs/apk/debug
```

For a release, point these at the signing key (alias `astra`). It is not in the repository, and Android only accepts
an update signed with the same key as the installed app.

```sh
ASTRA_KEYSTORE=/path/astra.keystore ASTRA_KEYSTORE_PASSWORD=... ./gradlew :app:assembleRelease
```

Raise `versionCode` in `app/build.gradle.kts` for every release.

## The sky view

- "My view" (`core/OpenSky.kt`, `ui/ViewEditor.kt`) is a list of areas joined into one skyline. It is saved per place,
  grays out the rest of the sky, and targets are timed for when they cross it.
- "No city light" and "Perfect" change only how the sky is drawn. Targets are always judged for the real sky.
- Saved targets always show their dot and name, at any zoom and outside "My view". Tapping a name selects its object.
- Zooming in on a galaxy, nebula or cluster fetches its DSS2 photograph from CDS Strasbourg (`gl/SkyPhotos.kt`).

## Times

The app has one clock, "now". Only the slider in the sky view shows another moment, and leaving the sky resets it.
The slider (`core/Glide.kt`) moves by how far the finger goes, slowly at first, and its track never changes size.
The strip of days on Tonight plans another night for the whole app.

Every time is shown in the place's own time zone, summer and winter time included. `core/TimeZones.kt` finds the zone
from the coordinates without a network, and the phone supplies the clock-change rules.

## How targets are ranked

`core/Quality.kt` estimates how long a target must be shot with the chosen gear ("20 min") from its surface brightness, the
sky's brightness, the Moon and its height. A dark-sky time comes first, then light pollution and moonlight stretch it, so
the same target takes about four times longer in Bortle 8 than in Bortle 4. Eyepiece gear gets Easy, Visible or Hard. Lists put the best picks first.

## Gear facts

The DWARF 3 preset uses [DWARFLAB's published specifications](https://dwarflab.com/pages/explore-the-unknown).
The 15 s limit in alt-az mode is an estimate based on field rotation, not a published figure.

## Licences

Data and image credits are listed in the app (Tonight, info button) and in `public/tex/CREDITS.md`. The planet
theory in `core` is derived from Astronomy Engine (MIT, © Don Cross). Instrument Serif and Outfit are under the
SIL Open Font License 1.1. The time zone table in `core/src/main/resources` is
[tz-lookup](https://www.npmjs.com/package/@photostructure/tz-lookup) 11.8.0 (CC0).

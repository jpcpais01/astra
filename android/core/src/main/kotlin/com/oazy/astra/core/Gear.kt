// Observing gear: optics, eyepieces, cameras and mounts, and everything derived from them.
package com.oazy.astra.core

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min

data class Eyepiece(val f: Double, val afov: Double)
data class Camera(val id: String, val name: String, /** µm */ val px: Double, val w: Int, val h: Int, val qe: Double, val readNoise: Double, val mono: Boolean = false)

enum class Mount(val label: String, val tracks: Boolean) {
    HANDHELD("Handheld", false), TRIPOD("Fixed tripod", false), ALTAZ("Manual alt-az or Dobsonian", false),
    GOTO("Alt-az GoTo, tracking", true), TRACKER("Star tracker", true), EQ("Equatorial, guided", true),
}
enum class OpticKind { EYE, BINOCULAR, TELESCOPE, LENS }

data class Optic(
    val id: String, val name: String, val kind: OpticKind, /** mm */ val aperture: Double, /** mm */ val focal: Double,
    val obstruction: Double = 0.0, val transmission: Double = 0.9, val mag: Double? = null, val fov: Double? = null, val design: String = "",
)

/** A smart telescope's fixed facts, for advice that only applies to it */
data class SmartScope(
    /** longest single exposure, seconds */ val maxSub: Double, val maxSubEq: Double,
    val filters: List<Filter>, val facts: List<Pair<String, String>>,
) {
    data class Filter(val name: String, val note: String, val narrow: Boolean = false)
}

data class Gear(
    val optic: Optic, val camera: Camera? = null, val mount: Mount = Mount.ALTAZ, val barlow: Double = 1.0,
    val eyepieces: List<Eyepiece> = DEFAULT_EYEPIECES, /** planned total integration, minutes */ val minutes: Int = 60,
    /** visual use when false, even with a camera attached */ val imaging: Boolean = camera != null, val presetId: String? = null,
) {
    val focal get() = optic.focal * barlow
    val fRatio get() = focal / optic.aperture
    /** Dawes limit, arcsec */
    val dawes get() = 116 / optic.aperture
    val areaM2 get() = PI / 4 * (optic.aperture / 1000) * (optic.aperture / 1000) * (1 - optic.obstruction * optic.obstruction)
    val isImaging get() = imaging && camera != null
    val smart get() = GEAR_PRESETS.find { it.id == presetId }?.smart
    val name get() = GEAR_PRESETS.find { it.id == presetId }?.name ?: when {
        isImaging -> "${optic.name} + ${camera!!.name}"
        else -> optic.name
    }

    class Magnification(val label: String, val mag: Double, val tfov: Double, val exitPupil: Double)

    /** The magnifications this kit can really use, lowest first */
    val magnifications: List<Magnification> by lazy {
        when (optic.kind) {
            OpticKind.EYE -> listOf(Magnification("Naked eye", 1.0, 100.0, 7.0))
            OpticKind.BINOCULAR, OpticKind.LENS -> { val m = optic.mag ?: 1.0; listOf(Magnification("${fmt(m)}×", m, optic.fov ?: 5.0, optic.aperture / m)) }
            OpticKind.TELESCOPE -> eyepieces.ifEmpty { DEFAULT_EYEPIECES }.map {
                val m = focal / it.f
                Magnification("${fmt(it.f)} mm · ${fmt(m)}×", m, it.afov / m, optic.aperture / m)
            }.let { all -> all.filter { it.exitPupil <= 7.5 && it.mag <= optic.aperture * 2.1 }.ifEmpty { all.take(1) } }.sortedBy { it.mag }
        }
    }

    class Field(/** arcsec per pixel */ val scale: Double, /** degrees */ val w: Double, val h: Double)

    /** Sensor field of view */
    val field: Field? by lazy {
        camera?.let { c ->
            val s = 206.265 * c.px / (if (optic.kind == OpticKind.EYE) 6.0 else focal)
            Field(s, s * c.w / 3600, s * c.h / 3600)
        }
    }

    /** Longest sub-exposure (s) that keeps stars round on this mount towards a direction, and what limits it */
    fun maxSub(lat: Double, alt: Double, az: Double): Pair<Double, String> {
        val f = field ?: return 0.0 to ""
        val s = smart
        return when {
            // a fixed camera: stars trail across about two pixels
            !mount.tracks -> clamp(2.0 * f.scale / 15.04, 0.2, 30.0) to "star trailing"
            mount == Mount.GOTO -> {
                // field rotation: corner stars may smear by up to 1.5 px
                val rate = 15.04 * abs(cos(lat * D2R) * cos(az * D2R) / max(cos(alt * D2R), 0.02)) / 3600 * D2R // rad/s
                val corner = kotlin.math.hypot(camera!!.w / 2.0, camera.h / 2.0)
                val t = 1.5 / (corner * max(rate, 1e-9))
                val cap = s?.maxSub ?: 60.0
                if (t < cap) t to "field rotation" else cap to "alt-az mode"
            }
            else -> min(300.0, s?.maxSubEq ?: 300.0) to if (s != null) "the camera's EQ limit" else "tracking"
        }
    }
}

val DEFAULT_EYEPIECES = listOf(Eyepiece(32.0, 52.0), Eyepiece(25.0, 52.0), Eyepiece(15.0, 68.0), Eyepiece(9.0, 68.0), Eyepiece(6.0, 82.0))

val OPTICS = listOf(
    Optic("eye", "Naked eye", OpticKind.EYE, 7.0, 17.0, transmission = 1.0, mag = 1.0, fov = 100.0),
    Optic("b10x50", "10×50 binoculars", OpticKind.BINOCULAR, 50.0, 200.0, transmission = 0.85, mag = 10.0, fov = 6.5),
    Optic("b15x70", "15×70 binoculars", OpticKind.BINOCULAR, 70.0, 300.0, transmission = 0.85, mag = 15.0, fov = 4.4),
    Optic("dwarf3", "DWARF 3 telephoto", OpticKind.TELESCOPE, 35.0, 150.0, design = "ED refractor"),
    Optic("smart50", "50 mm f/5 smart scope", OpticKind.TELESCOPE, 50.0, 250.0, design = "Apo triplet"),
    Optic("r80", "80 mm f/6 apochromat", OpticKind.TELESCOPE, 80.0, 480.0, transmission = 0.92, design = "Refractor"),
    Optic("r102", "102 mm f/7 apochromat", OpticKind.TELESCOPE, 102.0, 714.0, transmission = 0.92, design = "Refractor"),
    Optic("n130", "130 mm f/5 Newtonian", OpticKind.TELESCOPE, 130.0, 650.0, 0.25, 0.82, design = "Newtonian"),
    Optic("d8", "8-inch f/6 Dobsonian", OpticKind.TELESCOPE, 203.0, 1200.0, 0.23, 0.82, design = "Newtonian"),
    Optic("d10", "10-inch f/5 Dobsonian", OpticKind.TELESCOPE, 254.0, 1270.0, 0.22, 0.82, design = "Newtonian"),
    Optic("d16", "16-inch f/4.5 Dobsonian", OpticKind.TELESCOPE, 406.0, 1828.0, 0.2, 0.82, design = "Newtonian"),
    Optic("sct8", "8-inch f/10 Schmidt-Cassegrain", OpticKind.TELESCOPE, 203.0, 2032.0, 0.34, 0.78, design = "SCT"),
    Optic("sct11", "11-inch f/10 Schmidt-Cassegrain", OpticKind.TELESCOPE, 280.0, 2800.0, 0.34, 0.78, design = "SCT"),
    Optic("rasa8", "8-inch f/2 astrograph", OpticKind.TELESCOPE, 203.0, 400.0, 0.4, 0.8, design = "Rowe-Ackermann"),
    Optic("l50", "50 mm f/1.8 lens", OpticKind.LENS, 27.8, 50.0),
    Optic("l135", "135 mm f/2 lens", OpticKind.LENS, 67.5, 135.0),
    Optic("l300", "300 mm f/4 lens", OpticKind.LENS, 75.0, 300.0, transmission = 0.88),
)
val CAMERAS = listOf(
    Camera("imx678", "Sony IMX678 (DWARF 3)", 2.0, 3840, 2160, 0.8, 1.0),
    Camera("imx462", "Sony IMX462 (smart scope)", 2.9, 1920, 1080, 0.8, 1.0),
    Camera("phone", "Smartphone, night mode", 1.0, 4000, 3000, 0.45, 2.5),
    Camera("apsc", "APS-C mirrorless", 3.9, 6000, 4000, 0.5, 2.5),
    Camera("ff", "Full-frame mirrorless", 5.9, 6000, 4000, 0.55, 2.2),
    Camera("asi2600mc", "ZWO ASI2600MC Pro", 3.76, 6248, 4176, 0.8, 1.0),
    Camera("asi2600mm", "ZWO ASI2600MM Pro, mono", 3.76, 6248, 4176, 0.91, 1.0, mono = true),
    Camera("asi533mc", "ZWO ASI533MC Pro", 3.76, 3008, 3008, 0.8, 1.0),
    Camera("asi585mc", "ZWO ASI585MC", 2.9, 3840, 2160, 0.8, 0.8),
    Camera("asi224mc", "ZWO ASI224MC, planetary", 3.75, 1304, 976, 0.75, 0.8),
)
fun optic(id: String) = OPTICS.first { it.id == id }
fun camera(id: String) = CAMERAS.first { it.id == id }

class GearPreset(val id: String, val name: String, val note: String, gear: Gear, val smart: SmartScope? = null) {
    val gear = gear.copy(presetId = id)
}

/** DWARFLAB's published figures: https://dwarflab.com/pages/explore-the-unknown */
private val DWARF3 = SmartScope(
    maxSub = 15.0, maxSubEq = 60.0,
    filters = listOf(
        SmartScope.Filter("VIS", "Daylight, the Moon, planets and star colour (430 to 650 nm)"),
        SmartScope.Filter("Astro", "Galaxies, clusters and reflection nebulae (430 to 690 nm)"),
        SmartScope.Filter("Dual-band", "Emission nebulae: passes H-alpha and O III, blocks most city light", narrow = true),
    ),
    facts = listOf(
        "Telephoto" to "35 mm f/4.3, 150 mm (737 mm equiv.)",
        "Wide camera" to "3.4 mm f/2, 6.7 mm (45 mm equiv.)",
        "Sensor" to "Sony IMX678 STARVIS 2, 3840 × 2160",
        "Tracking" to "Alt-az GoTo, EQ mode up to 60 s",
        "Battery and storage" to "10,000 mAh, 128 GB",
        "Size" to "222 × 142 × 65 mm, 1.35 kg",
    ),
)

val GEAR_PRESETS = listOf(
    GearPreset("dwarf3", "DWARF 3", "35 mm smart telescope by DWARFLAB", Gear(optic("dwarf3"), camera("imx678"), Mount.EQ), DWARF3),
    GearPreset("smart50", "Smart telescope 50 mm", "All-in-one, live stacking", Gear(optic("smart50"), camera("imx462"), Mount.GOTO)),
    GearPreset("eye", "Naked eye", "Dark-adapted, 7 mm pupil", Gear(optic("eye"), mount = Mount.HANDHELD, eyepieces = emptyList())),
    GearPreset("bino", "10×50 binoculars", "The classic first instrument", Gear(optic("b10x50"), mount = Mount.TRIPOD, eyepieces = emptyList())),
    GearPreset("dob8", "8-inch Dobsonian", "Visual deep-sky workhorse", Gear(optic("d8"))),
    GearPreset("sct8", "8-inch SCT, planetary camera", "High-resolution planets", Gear(optic("sct8"), camera("asi224mc"), Mount.GOTO, barlow = 2.0, minutes = 15)),
    GearPreset("apo80", "80 mm APO + ASI2600MC", "Wide-field deep-sky imaging", Gear(optic("r80"), camera("asi2600mc"), Mount.EQ, minutes = 240)),
    GearPreset("lens", "Camera + 135 mm lens", "On a star tracker", Gear(optic("l135"), camera("apsc"), Mount.TRACKER, minutes = 120)),
)

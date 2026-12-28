// How well can this observer see or image this object, from here, at this moment?
// Visual: contrast against the local sky vs the eye's threshold (a compact fit to Blackwell 1946 / Clark 1990), stellar
// limiting magnitude for points, resolution vs seeing for planets. Imaging: per-pixel SNR after the planned integration.
package com.oazy.astra.core

import kotlin.math.PI
import kotlin.math.ceil
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt
import kotlin.math.sqrt

enum class Kind { PLANET, MOON, DSO, STAR }

data class Target(
    val key: String, val kind: Kind, val name: String, /** other designations */ val alias: String, val type: String,
    val ra: Double, val dec: Double, val vec: V3, val mag: Double?,
    /** arcmin */ val a: Double? = null, val b: Double? = null, val pa: Double? = null, val sb: Double? = null,
    /** planets, arcsec */ val diam: Double? = null, val messier: Int? = null, val con: String? = null, val common: Boolean = false,
    val body: Body? = null, val star: StarName? = null, /** see [Showpieces] */ val tier: Int = 0, val fold: String = "",
)

class Conditions(val skySB: Double, val k: Double, val seeing: Double, val alt: Double, val az: Double, val sunAlt: Double, val lat: Double)

/** How much a target asks of you: the one judgement the app shows */
enum class Effort { EASY, MEDIUM, HARD, OUT_OF_REACH }

class Verdict(val score: Int, val notes: List<String>, val detail: List<Pair<String, String>>, /** contrast margin or SNR */ val margin: Double, val eyepiece: String? = null, /** exposure that makes a good picture of a deep-sky object */ val minutes: Int? = null, /** the same without light pollution or a Moon */ val darkMinutes: Int? = null) {
    val effort = when {
        minutes != null -> if (score <= 0 || minutes > LONGEST) Effort.OUT_OF_REACH else if (minutes <= 30) Effort.EASY else if (minutes <= 120) Effort.MEDIUM else Effort.HARD
        score >= 65 -> Effort.EASY; score >= 48 -> Effort.MEDIUM; score >= 30 -> Effort.HARD; else -> Effort.OUT_OF_REACH
    }
    val possible get() = effort != Effort.OUT_OF_REACH
    /** "20 min" of exposure, or how easy it is to see */
    val label get() = when {
        effort == Effort.OUT_OF_REACH -> if (score <= 0) "Not up" else if (minutes != null) "Over ${fmtMinutes(LONGEST)}" else "Too faint"
        minutes != null -> fmtMinutes(minutes)
        else -> when (effort) { Effort.EASY -> "Easy"; Effort.MEDIUM -> "Visible"; else -> "Hard" }
    }
}
/** The most exposure worth suggesting for one night */
const val LONGEST = 300
private val STEPS = intArrayOf(5, 10, 15, 20, 25, 30, 40, 50, 60, 90, 120, 150, 180, 240, 300)
private fun roundMinutes(m: Double) = STEPS.firstOrNull { it >= m * 0.9 } ?: Int.MAX_VALUE
fun fmtMinutes(m: Int) = if (m < 60) "$m min" else "${fmt(m / 60.0, if (m % 60 == 0) 0 else 1)} h"
/** exposure the signal is judged at; what a target needs follows from it */
private const val JUDGED = 60.0

private val TYPE_BOOST = mapOf(
    "galaxy" to 1.0, "galaxy-group" to 0.6, "globular" to 1.6, "open" to 1.8, "cluster+neb" to 1.2, "planetary" to 0.4, "nebula" to 0.4,
    "reflection" to 0.3, "remnant" to 0.2, "asterism" to 1.6, "double" to 2.0, "star" to 2.0, "dark" to -2.0,
)
/** Objects that shine in H-alpha and O III, where a dual-band filter wins */
fun isEmission(type: String) = type in setOf("nebula", "cluster+neb", "planetary", "remnant")

/** Mean surface brightness, V mag/arcsec² */
fun surfaceBrightness(t: Target): Double {
    t.sb?.let { return it - 0.7 } // OpenNGC gives B-band
    val a = t.a ?: 0.5; val b = t.b ?: (a * 0.75)
    return (t.mag ?: 13.5) + 2.5 * log10(PI / 4 * a * b * 3600)
}
private fun thresholdContrast(theta: Double, bgEye: Double): Double {
    val inf = 10.0.pow(-1.35 + 0.12 * (clamp(bgEye, 14.0, 27.0) - 18))
    return inf * sqrt(1 + ((25 + 8 * max(0.0, bgEye - 21)) / max(theta, 0.05)).pow(2))
}
private fun light(o: Optic) = o.transmission * (1 - o.obstruction * o.obstruction)
private fun pointLimit(g: Gear, m: Gear.Magnification, sky: Double): Double {
    val n = nelm(sky)
    if (g.optic.kind == OpticKind.EYE) return n
    return n + 5 * log10(g.optic.aperture / 7) + 2.5 * log10(light(g.optic)) + 1.28 * log10(7 / clamp(m.exitPupil, 0.5, 7.0))
}
private fun toScore(logMargin: Double) = clamp(50 + 40 * logMargin, 0.0, 100.0)
private fun seeingAt(c: Conditions) = c.seeing * airmass(max(c.alt, 5.0)).pow(0.6)

private fun finish(score: Double, c: Conditions, notes: MutableList<String>, detail: List<Pair<String, String>>, margin: Double, eyepiece: String? = null, need: Double? = null, dark: Double? = null): Verdict {
    if (c.alt < 0) return Verdict(0, listOf("Below the horizon"), detail, margin, eyepiece, need?.let(::roundMinutes), dark?.let(::roundMinutes))
    var s = score
    if (c.alt < 15) { s *= 0.55 + 0.03 * c.alt; notes.add(0, "Low in the sky at ${fmt(c.alt)}°") }
    return Verdict(s.roundToInt(), notes, detail, margin, eyepiece, need?.let(::roundMinutes), dark?.let(::roundMinutes))
}

/** Judges the view through clear air. Clouds are reported separately, so a cloudy forecast doesn't hide what is up. */
fun evaluate(t: Target, g: Gear, c: Conditions): Verdict = if (g.isImaging) evalImaging(t, g, c) else evalVisual(t, g, c)

private fun evalVisual(t: Target, g: Gear, c: Conditions): Verdict {
    val notes = ArrayList<String>(); val detail = ArrayList<Pair<String, String>>()
    val x = airmass(max(c.alt, 1.0))
    val eye = g.optic.kind == OpticKind.EYE; val scope = g.optic.kind == OpticKind.TELESCOPE
    if (t.kind == Kind.PLANET || t.kind == Kind.MOON) {
        val mag = (t.mag ?: 0.0) + c.k * x; val see = seeingAt(c); val diam = t.diam ?: 1.0
        var bestS = -1.0; var best = g.magnifications[0]; var bestLm = 0.0
        for (o in g.magnifications) {
            val lm = pointLimit(g, o, c.skySB); val vis = lm - mag
            val res = max(g.dawes, max(see, 60 / o.mag))
            var s = if (vis < 0) toScore(vis / 1.5 - 0.6) else if (eye) 62 + min(vis, 6.0) * 2 else toScore(log10(max(diam / res, 0.05) / 3))
            if (t.kind == Kind.MOON) s = max(s, if (eye) 78.0 else 92.0)
            if (s > bestS) { bestS = s; best = o; bestLm = lm }
        }
        if (!eye) detail += "Finest detail" to "${fmt(max(g.dawes, see), 1)}\""
        if (see > 2.5 && t.kind == Kind.PLANET && !eye) notes += "Unsteady air will blur detail"
        if (c.sunAlt > -6 && (t.mag ?: 0.0) > -3) notes += "The sky is still bright"
        return finish(bestS, c, notes, detail, bestLm - mag, if (scope) best.label else null)
    }
    val a = t.a ?: if (t.kind == Kind.STAR) 0.0 else 0.5; val b = t.b ?: (a * 0.75)
    val mag = (t.mag ?: 13.5) + c.k * x
    val sb = surfaceBrightness(t) - (TYPE_BOOST[t.type] ?: 0.5) + c.k * x
    val contrast = 10.0.pow(-0.4 * (sb - c.skySB))
    var margin = -1.0; var best = g.magnifications[0]
    for (o in g.magnifications) {
        var m: Double
        if (t.kind == Kind.STAR || a < 0.6 || t.type == "double") m = 10.0.pow(0.4 * (pointLimit(g, o, c.skySB) - mag))
        else {
            val dim = (min(o.exitPupil, 7.0) / 7).pow(2) * if (eye) 1.0 else light(g.optic)
            m = contrast / thresholdContrast(sqrt(a * b) * o.mag, c.skySB - 2.5 * log10(dim))
            // its total light still has to clear the stellar limit
            val lm = pointLimit(g, o, c.skySB) + if (eye) 0.0 else 1.0
            if (mag > lm) m *= 10.0.pow(-0.8 * (mag - lm))
            if (a > o.tfov * 57) m *= 0.75
        }
        if (m > margin) { margin = m; best = o }
    }
    val lm = log10(margin)
    if (a > best.tfov * 57 && !eye) notes += "Larger than the ${fmtSize(best.tfov * 60)} field"
    if (lm < 0.15 && lm > -0.2) notes += "Needs averted vision"
    if (c.skySB < 19.5 && t.kind == Kind.DSO && lm < 0.4) notes += "Washed out by the bright sky"
    if (!eye) detail += "Best view" to "${best.label}, ${fmtSize(best.tfov * 60)} field"
    detail += "Contrast" to "${fmt(margin, 1)}× the eye's limit"
    return finish(toScore(lm), c, notes, detail, margin, if (scope) best.label else null)
}

/** photons/s/m² for V = 0 across a broadband (~300 nm) filter */
private const val F0 = 1.0e10

private fun evalImaging(t: Target, g: Gear, c: Conditions): Verdict {
    val notes = ArrayList<String>(); val detail = ArrayList<Pair<String, String>>()
    val cam = g.camera!!; val f = g.field!!
    if (t.kind == Kind.PLANET || t.kind == Kind.MOON) {
        val lucky = max(g.dawes, seeingAt(c) * 0.55); val res = max(lucky, 2.2 * f.scale)
        val diam = t.diam ?: 1.0; val px = diam / f.scale
        var s = toScore(log10(max(diam / res, 0.05) / 3))
        detail += "Disk on sensor" to "${fmt(px)} px"
        detail += "Finest detail" to "${fmt(res, 1)}\""
        if (t.kind == Kind.MOON) { s = max(s, 80.0); if (diam / 3600 > f.h) notes += "Needs a mosaic for the full disk" }
        else if (px < 25) notes += "Small: only ${fmt(px)} pixels across"
        return finish(s, c, notes, detail, diam / res)
    }
    val x = airmass(max(c.alt, 1.0))
    val (sub, limit) = g.maxSub(c.lat, c.alt, c.az)
    val total = JUDGED * 60; val n = max(1.0, kotlin.math.floor(total / sub))
    // a dual-band filter keeps an emission nebula's light and drops most of the sky's
    val narrow = g.smart?.filters?.any { it.narrow } == true && isEmission(t.type)
    val area = g.areaM2 * g.optic.transmission * if (cam.mono) 1.0 else 0.6
    val sb = surfaceBrightness(t) - (TYPE_BOOST[t.type] ?: 0.5) * 0.6 + c.k * x
    val bin = max(1, (1.5 / f.scale).roundToInt()).toDouble()
    val px = f.scale * f.scale * bin * bin
    val obj = F0 * 10.0.pow(-0.4 * sb) * px * area * cam.qe * if (narrow) 0.6 else 1.0
    fun glow(sb: Double) = F0 * 10.0.pow(-0.4 * sb) * px * area * cam.qe * if (narrow) 0.12 else 1.0
    val sky = glow(c.skySB); val natural = min(glow(NATURAL_SKY), sky)
    val exposure = n * sub
    fun snrUnder(sky: Double) = obj * exposure / sqrt((obj + sky) * exposure + n * cam.readNoise * cam.readNoise * bin * bin + 0.002 * exposure * bin * bin)
    val snr = snrUnder(sky)
    // structure shows at lower signal when it spans many pixels
    var lm = log10(max(snr, 0.01) / 3.5) + 0.3 * log10(clamp((t.a ?: 1.0) / 5, 0.5, 12.0))
    if (t.kind == Kind.STAR) {
        lm = max(lm, 0.6)
        return finish(toScore(lm), c, notes, detail, snr)
    }
    val size = t.a ?: 1.0; val fill = size / (f.w * 60)
    if (fill > 1.05) { val (pw, ph) = mosaic(t, f); notes += "Needs a $pw × $ph mosaic"; lm -= 0.15 }
    else if (fill < 0.04) { notes += "Tiny in this field"; lm -= 0.25 * log10(0.04 / max(fill, 0.002)) }
    if (c.skySB < 19.5 && !narrow) notes += if (isEmission(t.type)) "Bright sky: a narrowband filter helps" else "Bright sky: give it more time"
    if (!g.mount.tracks) notes += "Untracked: short exposures only"
    detail += "Signal to noise" to "${fmt(snr, if (snr < 10) 1 else 0)} per pixel"
    detail += "Exposures" to "${fmt(n)} × ${fmt(sub, if (sub < 5) 1 else 0)} s"
    detail += "Exposure limit" to limit
    detail += "Fills" to "${(min(fill, 9.99) * 100).roundToInt()}% of the frame"
    val dark = darkExposure(lm + log10(snrUnder(natural) / snr))
    return finish(toScore(lm), c, notes, detail, snr, need = dark * ((obj + sky) / (obj + natural)).pow(SKY_COST), dark = dark)
}
/**
 * Minutes that make a picture worth keeping under a natural, moonless sky. Signal over noise grows with the square root of
 * time, but the judgement is of an object's average surface: a faint one shows its bright heart sooner, and even a bright
 * one gains from a proper stack.
 */
private fun darkExposure(lm: Double) = max(10.0, JUDGED * 10.0.pow(2 * (0.2 - lm)).pow(0.6))
/**
 * How light pollution and moonlight stretch that time. The same picture takes as much longer as there is more light behind
 * the target (power 1, about 2.5 times per magnitude); a little less is asked, as nobody expects a dark-sky picture from a city.
 */
private const val SKY_COST = 0.75

/** Panels needed to cover a target, with 15% overlap */
fun mosaic(t: Target, f: Gear.Field): Pair<Int, Int> {
    val w = (t.a ?: 1.0) / 60; val h = (t.b ?: (t.a ?: 1.0)) / 60
    fun n(size: Double, field: Double) = if (size <= field) 1 else ceil((size - field) / (field * 0.85)).toInt() + 1
    return n(w, f.w) to n(h, f.h)
}

/** Which built-in filter to use, for smart telescopes that have them */
fun filterFor(t: Target, s: SmartScope): SmartScope.Filter? = when {
    s.filters.isEmpty() -> null
    t.kind == Kind.PLANET || t.kind == Kind.MOON || t.kind == Kind.STAR -> s.filters.first()
    isEmission(t.type) -> s.filters.firstOrNull { it.narrow } ?: s.filters.last()
    else -> s.filters.getOrNull(1) ?: s.filters.first()
}

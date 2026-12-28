// Sky background: light pollution, twilight, moonlight and extinction, in V mag/arcsec².
// Moonlight follows Krisciunas & Schaefer (1991, PASP 103, 1033). Twilight is a fit to measured SQM curves.
package com.oazy.astra.core

import kotlin.math.abs
import kotlin.math.acos
import kotlin.math.asin
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.floor
import kotlin.math.ln
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt

const val NATURAL_SKY = 21.9

fun magToNL(m: Double) = 34.08 * exp(20.7233 - 0.92104 * m)
fun nlToMag(b: Double) = (20.7233 - ln(b / 34.08)) / 0.92104

fun bortle(sqm: Double) = when {
    sqm >= 21.99 -> 1; sqm >= 21.89 -> 2; sqm >= 21.69 -> 3; sqm >= 20.49 -> 4; sqm >= 19.5 -> 5
    sqm >= 18.94 -> 6; sqm >= 18.38 -> 7; sqm >= 17.8 -> 8; else -> 9
}
val BORTLE_NAMES = listOf("", "Excellent dark site", "Truly dark site", "Rural sky", "Rural to suburban", "Suburban sky", "Bright suburb", "Suburban to urban", "City sky", "Inner-city sky")

/** Naked-eye limiting magnitude at the zenith */
fun nelm(sqm: Double) = 7.93 - 5 * log10(10.0.pow(4.316 - sqm / 5) + 1)

/** Airmass (Kasten & Young 1989) */
fun airmass(alt: Double): Double {
    if (alt <= -1) return 40.0
    val h = max(alt, 0.0)
    return 1 / (sin(h * D2R) + 0.50572 * (h + 6.07995).pow(-1.6364))
}

/** V-band extinction (mag per airmass) from elevation, aerosols and humidity */
fun extinctionK(elev: Double, aod: Double?, rh: Double?): Double {
    val aerosol = if (aod != null) 1.0857 * aod * 0.8 else 0.12 * exp(-elev / 1500)
    return 0.1451 * exp(-elev / 7996) + 0.016 + aerosol + (if (rh != null) max(0.0, (rh - 60) / 40) * 0.05 else 0.0)
}

private val TWILIGHT = arrayOf(
    -18.5 to 25.0, -18.0 to 23.6, -16.0 to 22.0, -14.0 to 20.6, -12.0 to 19.0, -10.0 to 17.2, -8.0 to 15.2, -6.0 to 13.0,
    -4.0 to 10.8, -2.0 to 8.8, 0.0 to 7.3, 5.0 to 5.5, 20.0 to 3.8, 90.0 to 3.0,
)
/** Twilight at the zenith (mag/arcsec²), or null in full darkness */
fun twilightMag(sunAlt: Double): Double? {
    if (sunAlt <= -18.5) return null
    for (i in 1 until TWILIGHT.size) if (sunAlt <= TWILIGHT[i].first) {
        val (a0, m0) = TWILIGHT[i - 1]; val (a1, m1) = TWILIGHT[i]
        return lerp(m0, m1, (sunAlt - a0) / (a1 - a0))
    }
    return 3.0
}

/**
 * How much of the Moon's light gets through the air, 0..1. Krisciunas & Schaefer's path stops at 5 airmasses, which would
 * switch a rising Moon on at once; the true path is near 40 at the horizon, so its light grows from nothing.
 */
fun moonThrough(alt: Double, k: Double): Double {
    val up = clamp((alt + 0.8) / 1.6, 0.0, 1.0) // the disc clearing the horizon
    return if (up <= 0) 0.0 else up * up * (3 - 2 * up) * 10.0.pow(-0.4 * k * airmass(max(alt, 0.0)))
}

fun moonlightNL(phaseAngle: Double, rho: Double, zTarget: Double, moonAlt: Double, k: Double): Double {
    val through = moonThrough(moonAlt, k)
    if (through <= 0) return 0.0
    val a = abs(phaseAngle)
    val i = 10.0.pow(-0.4 * (3.84 + 0.026 * a + 4e-9 * a * a * a * a))
    val r = max(rho, 0.5)
    val f = 10.0.pow(5.36) * (1.06 + cos(r * D2R).pow(2)) + 10.0.pow(6.15 - r / 40)
    fun x(z: Double) = 1 / sqrt(1 - 0.96 * sin(min(z, 89.9) * D2R).pow(2))
    return f * i * through * (1 - 10.0.pow(-0.4 * k * x(zTarget)))
}

class SkyContext(
    /** moonless zenith brightness of the site */ val sqmSite: Double,
    val sunAlt: Double, val moonAlt: Double, val moonAz: Double, val moonPhaseAngle: Double,
    val k: Double, /** 0..1 */ val cloud: Double, /** arcsec */ val seeing: Double,
) {
    /** Sky surface brightness towards a direction */
    fun brightnessAt(alt: Double, az: Double): Double {
        val x = min(airmass(max(alt, 3.0)), 12.0)
        var nl = magToNL(sqmSite - 2.5 * log10(lerp(1.0, x, 0.62)))
        twilightMag(sunAlt)?.let { nl += magToNL(it - 2.5 * log10(lerp(1.0, x, 0.4))) }
        if (moonAlt > -1) {
            val ma = moonAlt * D2R; val ta = alt * D2R
            val rho = acos(clamp(sin(ma) * sin(ta) + cos(ma) * cos(ta) * cos((moonAz - az) * D2R), -1.0, 1.0)) * R2D
            nl += moonlightNL(moonPhaseAngle, rho, 90 - max(alt, 0.0), moonAlt, k)
        }
        return nlToMag(nl)
    }
    val zenith by lazy { brightnessAt(90.0, 0.0) }
}

fun seeingWord(s: Double) = when { s < 0.9 -> "Excellent"; s < 1.4 -> "Good"; s < 2.0 -> "Average"; s < 3.0 -> "Poor"; else -> "Bad" }
fun transparencyWord(k: Double) = when { k < 0.17 -> "Excellent"; k < 0.22 -> "Good"; k < 0.3 -> "Average"; k < 0.4 -> "Hazy"; else -> "Poor" }

/** Zenith sky brightness grid (NASA Black Marble 2016 propagated and calibrated to the World Atlas, see scripts/build_data.py) */
class LightPollution(private val w: Int, private val h: Int, private val q: ByteArray, private val offset: Int) {
    private fun at(x: Int, y: Int) = (q[offset + y * w + ((x % w) + w) % w].toInt() and 0xff).toDouble()

    fun sqm(lat: Double, lon: Double, elev: Double = 0.0): Double {
        val fx = (lon + 180) / 360 * w - 0.5; val fy = (90 - lat) / 180 * h - 0.5
        val x0 = floor(fx).toInt(); val y0 = floor(fy).toInt().coerceIn(0, h - 2)
        val tx = fx - x0; val ty = clamp(fy - y0, 0.0, 1.0)
        val v = lerp(lerp(at(x0, y0), at(x0 + 1, y0), tx), lerp(at(x0, y0 + 1), at(x0 + 1, y0 + 1), tx), ty)
        val nat = 10.0.pow(-0.4 * 22.0)
        // artificial light above the natural sky, reduced by elevation
        val art = max(0.0, 10.0.pow(-0.4 * (22 - v / 40)) - nat) * exp(-max(0.0, elev) / 2300)
        return -2.5 * log10(art + 10.0.pow(-0.4 * NATURAL_SKY))
    }

    class DarkSite(val lat: Double, val lon: Double, val sqm: Double, val km: Double)

    /** The darkest few places within a radius, kept apart from each other */
    fun darkSites(lat: Double, lon: Double, radiusKm: Double = 120.0, count: Int = 4): List<DarkSite> {
        val here = sqm(lat, lon)
        val found = ArrayList<DarkSite>()
        val dLat = radiusKm / 111.32
        var y = lat - dLat
        while (y <= lat + dLat) {
            val c = max(0.1, cos(y * D2R)); val dLon = radiusKm / (111.32 * c)
            var x = lon - dLon
            while (x <= lon + dLon) {
                val km = distanceKm(lat, lon, y, x)
                if (km <= radiusKm) sqm(y, x).let { if (it > here + 0.15) found += DarkSite(y, wrap180(x), it, km) }
                x += 0.18 / c
            }
            y += 0.18
        }
        // each extra 50 km has to buy at least a tenth of a magnitude
        found.sortByDescending { it.sqm - it.km * 0.002 }
        val out = ArrayList<DarkSite>()
        for (s in found) if (out.size < count && out.all { distanceKm(it.lat, it.lon, s.lat, s.lon) > radiusKm / 4 }) out += s
        return out
    }

    /** Glow of surrounding towns above the horizon: sqrt-encoded azimuth × altitude (0..40°) table and its peak in nL */
    class Domes(val width: Int, val height: Int, val pixels: ByteArray, val peakNL: Double)

    fun domes(site: Site): Domes {
        val na = 128; val nh = 32; val nd = 36
        val nat = 10.0.pow(-0.4 * 22.0)
        val d = DoubleArray(na * nh)
        val la0 = site.lat * D2R
        for (i in 0 until na) {
            val az = i * 2 * Math.PI / na
            for (k in 0 until nd) {
                val dist = 4 * 75.0.pow(k / (nd - 1.0)); val dl = dist / 6371
                val la = asin(sin(la0) * cos(dl) + cos(la0) * sin(dl) * cos(az))
                val lo = site.lon * D2R + atan2(sin(az) * sin(dl) * cos(la0), cos(dl) - sin(la0) * sin(la))
                val art = max(0.0, 10.0.pow(-0.4 * sqm(la * R2D, lo * R2D)) - nat) / nat
                if (art < 0.02) continue
                val th0 = kotlin.math.atan(7 / dist) * R2D + 1.2
                val weight = art * (dist / 10).pow(-0.9) * (dist / nd)
                for (j in 0 until nh) d[j * na + i] += weight * exp(-(j / (nh - 1.0)) * 40 / th0)
            }
        }
        val mean0 = d.take(na).average()
        val artSite = max(0.0, 10.0.pow(-0.4 * sqm(site.lat, site.lon)) - nat) / nat
        val scale = if (mean0 > 0) max(artSite, 0.02) * magToNL(NATURAL_SKY) * 5 / mean0 else 0.0
        val peak = d.max()
        return Domes(na, nh, ByteArray(na * nh) { if (peak > 0) Math.round(sqrt(d[it] / peak) * 255).toInt().toByte() else 0 }, peak * scale)
    }

    companion object {
        fun parse(b: ByteArray): LightPollution {
            val bb = java.nio.ByteBuffer.wrap(b).order(java.nio.ByteOrder.LITTLE_ENDIAN)
            return LightPollution(bb.getShort(4).toInt(), bb.getShort(6).toInt(), b, 8)
        }
    }
}

fun distanceKm(la1: Double, lo1: Double, la2: Double, lo2: Double): Double {
    val h = sin((la2 - la1) * D2R / 2).pow(2) + cos(la1 * D2R) * cos(la2 * D2R) * sin((lo2 - lo1) * D2R / 2).pow(2)
    return 2 * 6371 * asin(min(1.0, sqrt(h)))
}

package com.oazy.astra.core

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.acos
import kotlin.math.asin
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.pow
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.math.sqrt

// Small numeric helpers. Angles are in degrees unless a name says otherwise.
const val D2R = PI / 180
const val R2D = 180 / PI

fun clamp(x: Double, a: Double, b: Double) = if (x < a) a else if (x > b) b else x
fun lerp(a: Double, b: Double, t: Double) = a + (b - a) * t
fun wrap360(x: Double) = ((x % 360) + 360) % 360
fun wrap180(x: Double): Double { val w = wrap360(x); return if (w > 180) w - 360 else w }

/** A 3-vector. Immutable, in double precision. */
data class V3(val x: Double, val y: Double, val z: Double) {
    operator fun plus(o: V3) = V3(x + o.x, y + o.y, z + o.z)
    operator fun minus(o: V3) = V3(x - o.x, y - o.y, z - o.z)
    operator fun times(k: Double) = V3(x * k, y * k, z * k)
    operator fun unaryMinus() = V3(-x, -y, -z)
    infix fun dot(o: V3) = x * o.x + y * o.y + z * o.z
    infix fun cross(o: V3) = V3(y * o.z - z * o.y, z * o.x - x * o.z, x * o.y - y * o.x)
    fun length() = sqrt(x * x + y * y + z * z)
    fun normalized() = this * (1 / length())
}

/** Row-major 3×3 matrix: out = M · v */
class M3(val m: DoubleArray) {
    constructor(vararg rows: V3) : this(DoubleArray(9) { i -> rows[i / 3].let { r -> when (i % 3) { 0 -> r.x; 1 -> r.y; else -> r.z } } })

    operator fun times(v: V3) = V3(
        m[0] * v.x + m[1] * v.y + m[2] * v.z,
        m[3] * v.x + m[4] * v.y + m[5] * v.z,
        m[6] * v.x + m[7] * v.y + m[8] * v.z,
    )
    operator fun times(b: M3) = M3(DoubleArray(9) { i ->
        val r = i / 3; val c = i % 3
        m[r * 3] * b.m[c] + m[r * 3 + 1] * b.m[3 + c] + m[r * 3 + 2] * b.m[6 + c]
    })
    fun transposed() = M3(doubleArrayOf(m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]))
}

/** Unit vector for equatorial RA/Dec in the J2000 frame (x to RA 0h, z to the north pole) */
fun radecToVec(ra: Double, dec: Double): V3 {
    val c = cos(dec * D2R)
    return V3(c * cos(ra * D2R), c * sin(ra * D2R), sin(dec * D2R))
}
fun angSep(a: V3, b: V3) = acos(clamp(a dot b, -1.0, 1.0)) * R2D

/** J2000 equatorial to galactic (IAU 1958 / Hipparcos definition) */
val EQ2GAL = M3(doubleArrayOf(
    -0.0548755604162154, -0.8734370902348850, -0.4838350155487132,
    0.4941094278755837, -0.4448296299600112, 0.7469822444972189,
    -0.8676661490190047, -0.1980763734312015, 0.4559837761750669,
))

/** B-V colour index to sRGB (Ballesteros temperature, blackbody fit), brightest channel = 1 */
fun bvToRgb(bv: Double): FloatArray {
    val k = 46 * (1 / (0.92 * bv + 1.7) + 1 / (0.92 * bv + 0.62))
    val r: Double; val g: Double; val b: Double
    if (k <= 66) {
        r = 255.0; g = 99.4708025861 * ln(k) - 161.1195681661
        b = if (k <= 19) 0.0 else 138.5177312231 * ln(k - 10) - 305.0447927307
    } else {
        r = 329.698727446 * (k - 60).pow(-0.1332047592); g = 288.1221695283 * (k - 60).pow(-0.0755148492); b = 255.0
    }
    val c = doubleArrayOf(r, g, b).map { clamp(it, 0.0, 255.0) }
    val m = max(c[0], max(c[1], c[2]))
    return FloatArray(3) { (c[it] / m).toFloat() }
}

data class AltAz(val alt: Double, val az: Double)

/** Horizontal vector (x north, y west, z zenith) to altitude and azimuth (north through east) */
fun horToAltAz(h: V3) = AltAz(asin(clamp(h.z, -1.0, 1.0)) * R2D, wrap360(atan2(-h.y, h.x) * R2D))

private val AZ_NAMES = arrayOf("N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW")
fun azName(az: Double) = AZ_NAMES[(wrap360(az) / 22.5).roundToInt() % 16]

fun fmt(x: Double, digits: Int = 0): String = String.format(java.util.Locale.US, "%.${digits}f", x)

fun fmtDec(deg: Double): String {
    val total = (abs(deg) * 3600).roundToInt()
    return "%s%d° %02d' %02d\"".format(if (deg < 0) "−" else "+", total / 3600, total / 60 % 60, total % 60)
}
fun fmtRa(deg: Double): String {
    val tenths = (wrap360(deg) / 15 * 36000).roundToInt() % (24 * 36000)
    return "%02dh %02dm %02d.%ds".format(tenths / 36000, tenths / 600 % 60, tenths / 10 % 60, tenths % 10)
}
/** Angular size from arcminutes */
fun fmtSize(arcmin: Double?): String = when {
    arcmin == null || arcmin <= 0 -> "—"
    arcmin >= 600 -> "${fmt(arcmin / 60)}°"
    arcmin >= 60 -> "${fmt(arcmin / 60, 1)}°"
    arcmin >= 10 -> "${fmt(arcmin)}'"
    arcmin >= 1 -> "${fmt(arcmin, 1)}'"
    else -> "${fmt(arcmin * 60)}\""
}
fun fmtHours(h: Double): String {
    val min = (h * 60).roundToInt()
    return when { min <= 0 -> "0 h"; min < 60 -> "$min min"; min % 60 == 0 -> "${min / 60} h"; else -> "${min / 60} h ${"%02d".format(min % 60)}" }
}
internal fun frac(x: Double) = x - floor(x)

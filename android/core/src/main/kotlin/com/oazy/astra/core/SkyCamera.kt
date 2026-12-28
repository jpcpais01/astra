package com.oazy.astra.core

import kotlin.math.asin
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.sin
import kotlin.math.tan

/** Horizontal (x north, y west, z zenith) to the sky view's world frame: x east, y up, z south */
val HOR2WORLD = M3(doubleArrayOf(0.0, -1.0, 0.0, 0.0, 0.0, 1.0, -1.0, 0.0, 0.0))

fun altAzToWorld(alt: Double, az: Double) = V3(sin(az * D2R) * cos(alt * D2R), sin(alt * D2R), -cos(az * D2R) * cos(alt * D2R))
fun worldToAltAz(v: V3) = AltAz(asin(clamp(v.y, -1.0, 1.0)) * R2D, wrap360(atan2(v.x, -v.z) * R2D))

/** Lifts a true direction to where refraction shows it */
fun refracted(w: V3): V3 {
    val alt = asin(clamp(w.y, -1.0, 1.0)) * R2D
    val a = (alt + Ephemeris.refraction(alt)) * D2R
    val h = hypot(w.x, w.z).coerceAtLeast(1e-9)
    return V3(w.x / h * cos(a), sin(a), w.z / h * cos(a))
}

/** A pinhole view of the sky dome. [fov] is vertical, in degrees; pixels run right and down from the top left. */
class SkyCamera(val width: Double, val height: Double, val fov: Double, val right: V3, val up: V3, val fwd: V3) {
    val tanY = tan(fov * D2R / 2)
    val tanX = tanY * width / height
    val pxPerDeg = height / 2 / tanY * D2R

    class Point(val x: Double, val y: Double)
    fun project(w: V3): Point? {
        val z = w dot fwd
        if (z < 0.02) return null
        return Point((1 + (w dot right) / z / tanX) / 2 * width, (1 - (w dot up) / z / tanY) / 2 * height)
    }
    fun unproject(x: Double, y: Double) = (fwd + right * ((2 * x / width - 1) * tanX) + up * ((1 - 2 * y / height) * tanY)).normalized()

    /** column-major view-projection for the GPU */
    fun viewProjection(): FloatArray {
        val n = 0.01; val f = 10.0; val a = -(f + n) / (f - n); val b = -2 * f * n / (f - n)
        fun col(r: Double, u: Double, d: Double) = listOf(r / tanX, u / tanY, -a * d, d)
        return (col(right.x, up.x, fwd.x) + col(right.y, up.y, fwd.y) + col(right.z, up.z, fwd.z) + listOf(0.0, 0.0, b, 0.0)).map { it.toFloat() }.toFloatArray()
    }

    companion object {
        fun looking(width: Double, height: Double, fov: Double, alt: Double, az: Double): SkyCamera {
            val f = altAzToWorld(alt, az)
            val r = V3(cos(az * D2R), 0.0, sin(az * D2R))
            return SkyCamera(width, height, fov, r, r cross f, f)
        }
    }
}

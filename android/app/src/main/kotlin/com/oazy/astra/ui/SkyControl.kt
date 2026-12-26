package com.oazy.astra.ui

import android.content.Context
import android.hardware.GeomagneticField
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.oazy.astra.core.*
import com.oazy.astra.core.Target
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.hypot
import kotlin.math.ln

/** Where the sky view points: dragged by hand, slewing to a target, or following the phone. Used on the main thread only. */
class SkyControl {
    var alt = 38.0; private set
    var az = 180.0; private set
    /** vertical field, degrees */
    var fov = 80.0; private set
    private class Aim(val alt: Double, val az: Double, val fov: Double)
    private var target: Aim? = null
    private var vAlt = 0.0
    private var vAz = 0.0

    /** Point the phone at the sky and the view follows */
    var follow by mutableStateOf(false)
    /** the phone's axes in the world frame, smoothed */
    private var phone: Array<V3>? = null
    private var smooth: Array<V3>? = null
    private var touching = false

    /** kept centred on the selected object while time passes, until the view is moved by hand */
    var locked = false; private set

    val moving get() = target != null || follow || touching || hypot(vAlt, vAz) > 0.01

    fun aim(to: AltAz, fov: Double? = null) { vAlt = 0.0; vAz = 0.0; target = Aim(clamp(to.alt, -10.0, 89.0), to.az, fov ?: this.fov); locked = true }
    /** The locked object has moved */
    fun track(to: AltAz) {
        if (!locked || follow) return
        val a = clamp(to.alt, -10.0, 89.0); val t = target
        if (t != null) target = Aim(a, to.az, t.fov) else { alt = a; az = to.az }
    }
    fun face(az: Double) { this.az = az }

    fun touch(down: Boolean) { touching = down; if (down) { target = null; vAlt = 0.0; vAz = 0.0 } }
    fun drag(dx: Float, dy: Float, height: Float) {
        follow = false; locked = false
        val k = fov / height
        az = wrap360(az - dx * k / cos(alt * D2R).coerceAtLeast(0.2))
        alt = clamp(alt + dy * k, -15.0, 89.5)
    }
    /** pixels per second on release */
    fun fling(vx: Float, vy: Float, height: Float) {
        val k = fov / height
        if (hypot(vx, vy) > 200) { vAz = -vx * k / cos(alt * D2R).coerceAtLeast(0.2); vAlt = vy * k }
    }
    fun zoom(factor: Float) { fov = clamp(fov / factor, 0.4, 110.0) }
    fun zoomTo(to: AltAz, factor: Double) { locked = false; target = Aim(to.alt, to.az, clamp(fov / factor, 0.4, 110.0)) }
    fun reset() { locked = false; target = Aim(alt.coerceIn(20.0, 60.0), az, 80.0) }

    /** Advance animations by dt seconds */
    fun step(dt: Double) {
        target?.let { t ->
            val k = 1 - exp(-dt * 5)
            val d = wrap180(t.az - az)
            az = wrap360(az + d * k); alt += (t.alt - alt) * k; fov = exp(lerp(ln(fov), ln(t.fov), k))
            if (abs(d) < 0.01 && abs(t.alt - alt) < 0.01 && abs(t.fov / fov - 1) < 0.002) target = null
        }
        if (!touching && hypot(vAlt, vAz) > 0.01) {
            az = wrap360(az + vAz * dt); alt = clamp(alt + vAlt * dt, -15.0, 89.5)
            val f = exp(-dt * 4); vAz *= f; vAlt *= f
        }
        val p = phone
        if (follow && p != null) {
            val s = smooth
            val k = 1 - exp(-dt * 12)
            smooth = if (s == null) p else {
                val f = (s[2] + (p[2] - s[2]) * k).normalized()
                val u0 = s[1] + (p[1] - s[1]) * k
                val r = (f cross u0).normalized()
                arrayOf(r, r cross f, f)
            }
            smooth!![2].let { val h = worldToAltAz(it); alt = clamp(h.alt, -15.0, 89.5); az = h.az }
        } else smooth = null
    }

    fun camera(w: Double, h: Double): SkyCamera {
        val s = smooth
        return if (follow && s != null) SkyCamera(w, h, fov, s[0], s[1], s[2]) else SkyCamera.looking(w, h, fov, alt, az)
    }

    /** Feeds the phone's orientation in; returns a function that stops listening, or null when there is no usable sensor */
    fun listen(context: Context, site: Site): (() -> Unit)? {
        val sm = context.getSystemService(SensorManager::class.java)
        val sensor = sm.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR) ?: sm.getDefaultSensor(Sensor.TYPE_GEOMAGNETIC_ROTATION_VECTOR) ?: return null
        val decl = GeomagneticField(site.lat.toFloat(), site.lon.toFloat(), site.elev.toFloat(), System.currentTimeMillis()).declination.toDouble() * D2R
        val m = FloatArray(9)
        val l = object : SensorEventListener {
            override fun onAccuracyChanged(s: Sensor?, a: Int) {}
            override fun onSensorChanged(e: SensorEvent) {
                SensorManager.getRotationMatrixFromVector(m, e.values)
                // device axis i in east, north, up of magnetic north, turned to true north
                fun axis(i: Int): V3 {
                    val x = m[i].toDouble(); val y = m[3 + i].toDouble(); val z = m[6 + i].toDouble()
                    val east = x * cos(decl) + y * kotlin.math.sin(decl); val north = -x * kotlin.math.sin(decl) + y * cos(decl)
                    return V3(east, z, -north)
                }
                phone = arrayOf(axis(0), axis(1), -axis(2))
            }
        }
        sm.registerListener(l, sensor, SensorManager.SENSOR_DELAY_GAME)
        return { sm.unregisterListener(l); phone = null; smooth = null }
    }
}

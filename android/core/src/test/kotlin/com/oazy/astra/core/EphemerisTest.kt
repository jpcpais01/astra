package com.oazy.astra.core

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import kotlin.math.abs

/** Checks the Kotlin port against astronomy-engine itself (fixtures from scripts/build_android_ephemeris.mjs) */
class EphemerisTest {
    private val cases = JSONArray(javaClass.getResource("/ephemeris.json")!!.readText()).objects()
    private fun vec(a: JSONArray) = V3(a.getDouble(0), a.getDouble(1), a.getDouble(2))
    private fun each(f: (JSONObject, Site, Ephemeris.Frame) -> Unit) = cases.forEach {
        val s = Site(it.getDouble("lat"), it.getDouble("lon"), it.getDouble("h"), "")
        f(it, s, Ephemeris.Frame(it.getLong("t"), s))
    }

    @Test fun orientation() = each { c, _, f ->
        assertEquals(c.getDouble("gast"), f.gast, 1e-9)
        val m = c.getJSONArray("M")
        for (i in 0..8) assertEquals(m.getDouble(i), f.toHor.m[i], 1e-9)
    }

    @Test fun bodies() = each { c, _, f ->
        for (b in Body.entries) {
            val e = c.getJSONObject("bodies").getJSONObject(b.name); val a = f.body(b)
            assertEquals("$b direction, arcsec", 0.0, (a.vec - radecToVec(e.getDouble("ra"), e.getDouble("dec"))).length() * R2D * 3600, 0.01)
            assertEquals("$b distance", e.getDouble("dist"), a.distAU, 1e-8)
            if (b != Body.Sun) {
                assertEquals("$b magnitude", e.getDouble("mag"), a.mag, 1e-6)
                assertEquals("$b phase", e.getDouble("phase"), a.phase, 1e-8)
                assertEquals("$b elongation", e.getDouble("elong"), a.elongation, 1e-6)
            }
            assertEquals("$b pole", 0.0, (a.north - vec(e.getJSONArray("north"))).length(), 1e-7)
        }
        assertEquals(c.getDouble("moonPhase"), Ephemeris.moonPhase(c.getLong("t")), 1e-6)
    }

    @Test fun jupiterMoons() = each { c, _, f ->
        Ephemeris.jupiterMoons(f.t).forEachIndexed { i, v -> assertEquals(0.0, (v - vec(c.getJSONArray("jup").getJSONArray(i))).length(), 1e-9) }
    }

    @Test fun riseAndSet() = each { c, s, f ->
        fun check(name: String, b: Body, up: Boolean, alt: Double? = null) {
            val got = Ephemeris.crossing(b, s, f.t, up, alt)
            if (c.isNull(name)) assertNull("$name at ${s.lat}", got)
            else assertEquals("$name at ${s.lat}, seconds", 0.0, abs(c.getLong(name) - got!!) / 1000.0, 15.0) // the original also thins refraction with elevation
        }
        check("sunset", Body.Sun, false); check("sunrise", Body.Sun, true); check("moonrise", Body.Moon, true); check("moonset", Body.Moon, false)
        check("dusk", Body.Sun, false, -18.0); check("dawn", Body.Sun, true, -18.0)
    }
}

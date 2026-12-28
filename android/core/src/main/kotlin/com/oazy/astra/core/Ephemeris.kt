// Positions of the Sun, Moon and planets for an observer on Earth.
// A Kotlin port of the parts of astronomy-engine that Astra needs, checked against the original in EphemerisTest.
// astronomy-engine: Copyright (c) 2019-2023 Don Cross, MIT License, https://github.com/cosinekitty/astronomy
package com.oazy.astra.core

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.acos
import kotlin.math.asin
import kotlin.math.atan
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.log10
import kotlin.math.sin
import kotlin.math.sqrt
import kotlin.math.tan

data class Site(
    val lat: Double, val lon: Double, val elev: Double, val name: String, val country: String? = null,
    val tz: String? = null, val gps: Boolean = false,
)

enum class Body(val radiusKm: Double, internal val series: () -> Array<Array<DoubleArray>>) {
    Sun(695700.0, { error("the Sun is the origin") }),
    Moon(1737.4, { error("the Moon has its own theory") }),
    Mercury(2439.7, { Vsop.MERCURY }),
    Venus(6051.8, { Vsop.VENUS }),
    Mars(3389.5, { Vsop.MARS }),
    Jupiter(69911.0, { Vsop.JUPITER }),
    Saturn(58232.0, { Vsop.SATURN }),
    Uranus(25362.0, { Vsop.URANUS }),
    Neptune(24622.0, { Vsop.NEPTUNE }),
}
val PLANETS = listOf(Body.Mercury, Body.Venus, Body.Mars, Body.Jupiter, Body.Saturn, Body.Uranus, Body.Neptune)

class BodyState(
    val body: Body, val ra: Double, val dec: Double, val vec: V3, val alt: Double, val az: Double, val distAU: Double,
    /** apparent diameter, arcsec */ val diam: Double,
    val mag: Double, /** lit fraction */ val phase: Double, val phaseAngle: Double, val elongation: Double, val north: V3,
)

object Ephemeris {
    private const val PI2 = 2 * PI
    private const val ASEC = 4.848136811095359935899141e-6
    private const val ARC = 3600 * (180 / PI)
    const val KM_PER_AU = 1.4959787069098932e+8
    private const val C_AUDAY = 173.1446326846693
    private const val J2000_MS = 946728000000L
    private const val DAY_MS = 86400000.0

    private fun ut(ms: Long) = (ms - J2000_MS) / DAY_MS
    private fun deltaT(ut: Double): Double { // Espenak & Meeus, 2005 to 2150
        val y = 2000 + (ut - 14) / 365.24217
        val u = y - 2000
        if (y < 2005) return 63.86 + u * (0.3345 + u * (-0.060374 + u * (0.0017275 + u * (0.000651814 + u * 0.00002373599))))
        if (y < 2050) return 62.92 + 0.32217 * u + 0.005589 * u * u
        val c = (y - 1820) / 100
        return -20 + 32 * c * c - 0.5628 * (2150 - y)
    }
    private fun ttOfUt(ut: Double) = ut + deltaT(ut) / 86400

    // ---- Earth orientation
    private class Tilt(val dpsi: Double, val ee: Double, val mobl: Double, val tobl: Double)

    private fun meanObliquity(tt: Double): Double {
        val t = tt / 36525
        return (((((-0.0000000434 * t - 0.000000576) * t + 0.00200340) * t - 0.0001831) * t - 46.836769) * t + 84381.406) / 3600
    }
    private fun tilt(tt: Double): Tilt { // IAU 2000B nutation, truncated
        val t = tt / 36525
        fun arg(x: Double) = (x % (360 * 3600.0)) * ASEC
        val elp = arg(1287104.79305 + t * 129596581.0481)
        val f = arg(335779.526232 + t * 1739527262.8478)
        val d = arg(1072260.70369 + t * 1602961601.2090)
        val om = arg(450160.398036 - t * 6962890.5431)
        var dp = (-172064161.0 - 174666.0 * t) * sin(om) + 33386.0 * cos(om)
        var de = (92052331.0 + 9086.0 * t) * cos(om) + 15377.0 * sin(om)
        var a = 2 * (f - d + om)
        dp += (-13170906.0 - 1675.0 * t) * sin(a) - 13696.0 * cos(a); de += (5730336.0 - 3015.0 * t) * cos(a) - 4587.0 * sin(a)
        a = 2 * (f + om)
        dp += (-2276413.0 - 234.0 * t) * sin(a) + 2796.0 * cos(a); de += (978459.0 - 485.0 * t) * cos(a) + 1374.0 * sin(a)
        a = 2 * om
        dp += (2074554.0 + 207.0 * t) * sin(a) - 698.0 * cos(a); de += (-897492.0 + 470.0 * t) * cos(a) - 291.0 * sin(a)
        dp += (1475877.0 - 3633.0 * t) * sin(elp) + 11817.0 * cos(elp); de += (73871.0 - 184.0 * t) * cos(elp) - 1924.0 * sin(elp)
        val dpsi = -0.000135 + dp * 1e-7; val deps = 0.000388 + de * 1e-7
        val mob = meanObliquity(tt)
        return Tilt(dpsi, dpsi * cos(mob * D2R) / 15, mob, mob + deps / 3600)
    }
    /** J2000 to mean equator of date */
    private fun precession(tt: Double): M3 {
        val t = tt / 36525
        val eps0 = 84381.406
        val psia = ((((-0.0000000951 * t + 0.000132851) * t - 0.00114045) * t - 1.0790069) * t + 5038.481507) * t * ASEC
        val omegaa = (((((0.0000003337 * t - 0.000000467) * t - 0.00772503) * t + 0.0512623) * t - 0.025754) * t + eps0) * ASEC
        val chia = ((((-0.0000000560 * t + 0.000170663) * t - 0.00121197) * t - 2.3814292) * t + 10.556403) * t * ASEC
        val sa = sin(eps0 * ASEC); val ca = cos(eps0 * ASEC); val sb = sin(-psia); val cb = cos(-psia)
        val sc = sin(-omegaa); val cc = cos(-omegaa); val sd = sin(chia); val cd = cos(chia)
        return M3(doubleArrayOf(
            cd * cb - sb * sd * cc, cd * sb * ca + sd * cc * cb * ca - sa * sd * sc, cd * sb * sa + sd * cc * cb * sa + ca * sd * sc,
            -sd * cb - sb * cd * cc, -sd * sb * ca + cd * cc * cb * ca - sa * cd * sc, -sd * sb * sa + cd * cc * cb * sa + ca * cd * sc,
            sb * sc, -sc * cb * ca - sa * cc, -sc * cb * sa + cc * ca,
        ))
    }
    /** mean to true equator of date */
    private fun nutation(k: Tilt): M3 {
        val cobm = cos(k.mobl * D2R); val sobm = sin(k.mobl * D2R); val cobt = cos(k.tobl * D2R); val sobt = sin(k.tobl * D2R)
        val c = cos(k.dpsi * ASEC); val s = sin(k.dpsi * ASEC)
        return M3(doubleArrayOf(
            c, -s * cobm, -s * sobm,
            s * cobt, c * cobm * cobt + sobm * sobt, c * sobm * cobt - cobm * sobt,
            s * sobt, c * cobm * sobt - sobm * cobt, c * sobm * sobt + cobm * cobt,
        ))
    }
    private fun gast(ut: Double, tt: Double, k: Tilt): Double {
        val t = tt / 36525
        val era = wrap360(360 * ((0.7790572732640 + 0.00273781191135448 * ut + ut % 1) % 1))
        val st = 15 * k.ee + 0.014506 + (((((-0.0000000368 * t - 0.000029956) * t - 0.00000044) * t + 1.3915817) * t + 4612.156534) * t)
        return wrap360(st / 3600 + era) / 15
    }

    // ---- bodies, J2000 equatorial, AU
    private fun series(f: Array<DoubleArray>, t: Double, angle: Boolean): Double {
        var p = 1.0; var sum = 0.0
        for (s in f) {
            var x = 0.0; var i = 0
            while (i < s.size) { x += s[i] * cos(s[i + 1] + t * s[i + 2]); i += 3 }
            sum += if (angle) (p * x) % PI2 else p * x
            p *= t
        }
        return sum
    }
    private fun helio(model: Array<Array<DoubleArray>>, tt: Double): V3 {
        val t = tt / 365250
        val lon = series(model[0], t, true); val lat = series(model[1], t, false); val r = series(model[2], t, false)
        val x = r * cos(lat) * cos(lon); val y = r * cos(lat) * sin(lon); val z = r * sin(lat)
        return V3(
            x + 0.000000440360 * y - 0.000000190919 * z,
            -0.000000479966 * x + 0.917482137087 * y - 0.397776982902 * z,
            0.397776982902 * y + 0.917482137087 * z,
        )
    }
    private fun helio(b: Body, tt: Double) = if (b == Body.Sun) V3(0.0, 0.0, 0.0) else helio(b.series(), tt)

    private fun geoMoon(tt: Double): V3 {
        val t = tt / 36525; val t2 = t * t
        fun sine(phi: Double) = sin(PI2 * phi)
        val s1 = sine(0.19833 + 0.05611 * t); val s2 = sine(0.27869 + 0.04508 * t); val s3 = sine(0.16827 - 0.36903 * t)
        val s4 = sine(0.34734 - 5.37261 * t); val s5 = sine(0.10498 - 5.37899 * t); val s6 = sine(0.42681 - 0.41855 * t); val s7 = sine(0.14943 - 5.37511 * t)
        val dl0 = 0.84 * s1 + 0.31 * s2 + 14.27 * s3 + 7.26 * s4 + 0.28 * s5 + 0.24 * s6
        val dl = 2.94 * s1 + 0.31 * s2 + 14.27 * s3 + 9.34 * s4 + 1.12 * s5 + 0.83 * s6
        val dls = -6.40 * s1 - 1.89 * s6
        val df = 0.21 * s1 + 0.31 * s2 + 14.27 * s3 - 88.70 * s4 - 15.30 * s5 + 0.24 * s6 - 1.86 * s7
        val dgam = -3332e-9 * sine(0.59734 - 5.37261 * t) - 539e-9 * sine(0.35498 - 5.37899 * t) - 64e-9 * sine(0.39943 - 5.37511 * t)
        val l0 = PI2 * frac(0.60643382 + 1336.85522467 * t - 0.00000313 * t2) + dl0 / ARC
        val f = PI2 * frac(0.25909118 + 1342.22782980 * t - 0.00000892 * t2) + df / ARC
        val args = doubleArrayOf(
            PI2 * frac(0.37489701 + 1325.55240982 * t + 0.00002565 * t2) + dl / ARC,
            PI2 * frac(0.99312619 + 99.99735956 * t - 0.00000044 * t2) + dls / ARC,
            f,
            PI2 * frac(0.82736186 + 1236.85308708 * t - 0.00000397 * t2) + (dl0 - dls) / ARC,
        )
        val facs = doubleArrayOf(1.000002208, 0.997504612 - 0.002495388 * t, 1.000002708 + 139.978 * dgam, 1.0)
        // powers of e^(i·arg): index [argument][multiple], negative multiples are conjugates
        val co = Array(4) { DoubleArray(7) }; val si = Array(4) { DoubleArray(7) }
        for (i in 0..3) {
            co[i][0] = 1.0; co[i][1] = cos(args[i]) * facs[i]; si[i][1] = sin(args[i]) * facs[i]
            for (j in 2..6) { co[i][j] = co[i][j - 1] * co[i][1] - si[i][j - 1] * si[i][1]; si[i][j] = si[i][j - 1] * co[i][1] + co[i][j - 1] * si[i][1] }
        }
        var tx = 0.0; var ty = 0.0
        fun term(p: Int, q: Int, r: Int, s: Int) {
            tx = 1.0; ty = 0.0
            for (i in 0..3) {
                val n = when (i) { 0 -> p; 1 -> q; 2 -> r; else -> s }
                if (n == 0) continue
                val c = co[i][abs(n)]; val sn = if (n < 0) -si[i][-n] else si[i][n]
                val x = tx * c - ty * sn; ty = ty * c + tx * sn; tx = x
            }
        }
        var dlam = 0.0; var ds = 0.0; var gam1c = 0.0; var sinpi = 3422.7
        for (m in MOON_TERMS) {
            term(m[4].toInt(), m[5].toInt(), m[6].toInt(), m[7].toInt())
            dlam += m[0] * ty; ds += m[1] * ty; gam1c += m[2] * tx; sinpi += m[3] * tx
        }
        fun n(c: Double, p: Int, q: Int, r: Int, s: Int): Double { term(p, q, r, s); return c * ty }
        val nn = n(-526.069, 0, 0, 1, -2) + n(-3.352, 0, 0, 1, -4) + n(44.297, 1, 0, 1, -2) + n(-6.000, 1, 0, 1, -4) + n(20.599, -1, 0, 1, 0) +
            n(-30.598, -1, 0, 1, -2) + n(-24.649, -2, 0, 1, 0) + n(-2.000, -2, 0, 1, -2) + n(-22.571, 0, 1, 1, -2) + n(10.985, 0, -1, 1, -2)
        dlam += 0.82 * sine(0.7736 - 62.5512 * t) + 0.31 * sine(0.0466 - 125.1025 * t) + 0.35 * sine(0.5785 - 25.1042 * t) + 0.66 * sine(0.4591 + 1335.8075 * t) +
            0.64 * sine(0.3130 - 91.5680 * t) + 1.14 * sine(0.1480 + 1331.2898 * t) + 0.21 * sine(0.5918 + 1056.5859 * t) + 0.44 * sine(0.5784 + 1322.8595 * t) +
            0.24 * sine(0.2275 - 5.7374 * t) + 0.28 * sine(0.2965 + 2.6929 * t) + 0.33 * sine(0.3132 + 6.3368 * t)
        val s = f + ds / ARC
        val lat = ((1.000002708 + 139.978 * dgam) * (18518.511 + 1.189 + gam1c) * sin(s) - 6.24 * sin(3 * s) + nn) / ARC
        val lon = l0 + dlam / ARC
        val dist = ARC * (6378.1366 / KM_PER_AU) / (0.999953253 * sinpi)
        // ecliptic of date to equator of date to J2000
        val ob = meanObliquity(tt) * D2R
        val x = dist * cos(lat) * cos(lon); val y = dist * cos(lat) * sin(lon); val z = dist * sin(lat)
        return precession(tt).transposed() * V3(x, y * cos(ob) - z * sin(ob), y * sin(ob) + z * cos(ob))
    }

    /** Geocentric vector with light-time, and aberration when asked */
    private fun geoVector(b: Body, tt: Double, aberration: Boolean = true): V3 {
        if (b == Body.Moon) return geoMoon(tt)
        val fixed = helio(Vsop.EARTH, tt)
        var t = tt
        repeat(10) {
            val v = helio(b, t) - (if (aberration) helio(Vsop.EARTH, t) else fixed)
            val t2 = tt - v.length() / C_AUDAY
            if (abs(t2 - t) < 1e-9) return v
            t = t2
        }
        return helio(b, t) - (if (aberration) helio(Vsop.EARTH, t) else fixed)
    }
    private fun angle(a: V3, b: V3) = acos(clamp((a dot b) / (a.length() * b.length()), -1.0, 1.0)) * R2D

    /** The sky frame for one instant and place. Everything that needs sidereal time or nutation is shared here. */
    class Frame(val t: Long, val site: Site) {
        private val ut = ut(t)
        internal val tt = ttOfUt(ut)
        private val tilt = tilt(tt)
        private val toDate = nutation(tilt) * precession(tt)
        /** Greenwich apparent sidereal time, hours */
        val gast = gast(ut, tt, tilt)
        /** local sidereal time, degrees */
        val lst = wrap360(gast * 15 + site.lon)
        /** J2000 equatorial to horizontal (x north, y west, z zenith) */
        val toHor: M3
        private val observer: V3

        init {
            val th = lst * D2R; val ph = site.lat * D2R
            val hor = M3(V3(-sin(ph) * cos(th), -sin(ph) * sin(th), cos(ph)), V3(sin(th), -cos(th), 0.0), V3(cos(ph) * cos(th), cos(ph) * sin(th), sin(ph)))
            toHor = hor * toDate
            val flat = 0.996647180302104
            val c = 1 / hypot(cos(ph), flat * sin(ph))
            val ach = 6378.1366 * c + site.elev / 1000; val ash = 6378.1366 * flat * flat * c + site.elev / 1000
            observer = toDate.transposed() * V3(ach * cos(ph) * cos(th) / KM_PER_AU, ach * cos(ph) * sin(th) / KM_PER_AU, ash * sin(ph) / KM_PER_AU)
        }
        fun altAz(eq: V3) = horToAltAz(toHor * eq)
        /** Topocentric J2000 vector, AU */
        fun topocentric(b: Body) = geoVector(b, tt) - observer
        /** Airless altitude of the body's centre */
        fun altitude(b: Body) = altAz(topocentric(b).normalized()).alt

        fun body(b: Body): BodyState {
            val v = topocentric(b)
            val dist = v.length(); val u = v * (1 / dist)
            val h = altAz(u)
            var mag = -26.74; var phase = 1.0; var pa = 0.0; var elong = 0.0
            if (b != Body.Sun) {
                val earth = helio(Vsop.EARTH, tt)
                val gc: V3; val hc: V3
                if (b == Body.Moon) { gc = geoMoon(tt); hc = earth + gc } else { hc = helio(b, tt); gc = hc - earth }
                pa = angle(gc, hc)
                phase = (1 + cos(pa * D2R)) / 2
                mag = magnitude(b, pa, hc.length(), gc, tt)
                elong = angle(geoVector(Body.Sun, tt), geoVector(b, tt))
            }
            return BodyState(
                b, wrap360(atan2(u.y, u.x) * R2D), asin(clamp(u.z, -1.0, 1.0)) * R2D, u, h.alt + refraction(h.alt), h.az, dist,
                2 * atan(b.radiusKm / (dist * KM_PER_AU)) * R2D * 3600, mag, phase, pa, elong, northPole(b, tt),
            )
        }
    }

    private fun magnitude(b: Body, pa: Double, helio: Double, gc: V3, tt: Double): Double {
        val geo = gc.length(); val x = pa / 100
        val d = 5 * log10(helio * geo)
        return when (b) {
            Body.Mercury -> -0.60 + x * (4.98 + x * (-4.88 + x * 3.02)) + d
            Body.Venus -> (if (pa < 163.6) -4.47 + x * (1.03 + x * (0.57 + x * 0.13)) else 0.98 - 1.02 * x) + d
            Body.Mars -> -1.52 + 1.60 * x + d
            Body.Jupiter -> -9.40 + 0.50 * x + d
            Body.Uranus -> -7.19 + 0.25 * x + d
            Body.Neptune -> -6.87 + d
            Body.Saturn -> {
                val (lon, lat) = ecliptic(gc, tt)
                val ir = D2R * 28.06; val nr = D2R * (169.51 + 3.82e-5 * tt)
                val s = abs(sin(lat * D2R) * cos(ir) - cos(lat * D2R) * sin(ir) * sin(lon * D2R - nr))
                -9.0 + 0.044 * pa + s * (-2.6 + 1.2 * s) + d
            }
            Body.Moon -> {
                val r = pa * D2R
                -12.717 + 1.49 * r + 0.0431 * r * r * r * r + 5 * log10(helio * geo / (385000.6 / KM_PER_AU))
            }
            Body.Sun -> -26.74
        }
    }
    /** True ecliptic longitude and latitude of date */
    private fun ecliptic(v: V3, tt: Double): Pair<Double, Double> {
        val k = tilt(tt)
        val e = nutation(k) * (precession(tt) * v)
        val c = cos(k.tobl * D2R); val s = sin(k.tobl * D2R)
        val y = e.y * c + e.z * s; val z = -e.y * s + e.z * c
        return wrap360(atan2(y, e.x) * R2D) to atan2(z, hypot(e.x, y)) * R2D
    }
    /** Moon phase as the ecliptic longitude it leads the Sun by: 0 new, 90 first quarter, 180 full */
    fun moonPhase(t: Long): Double {
        val tt = ttOfUt(ut(t))
        return wrap360(ecliptic(geoMoon(tt), tt).first - ecliptic(geoVector(Body.Sun, tt, false), tt).first)
    }

    /** North pole of rotation, J2000 (IAU WGCCRE 2015) */
    private fun northPole(b: Body, d: Double): V3 {
        val t = d / 36525
        fun s(deg: Double) = sin(deg * D2R)
        fun c(deg: Double) = cos(deg * D2R)
        return when (b) {
            Body.Sun -> radecToVec(286.13, 63.87)
            Body.Mercury -> radecToVec(281.0103 - 0.0328 * t, 61.4155 - 0.0049 * t)
            Body.Venus -> radecToVec(272.76, 67.16)
            Body.Moon -> {
                val e1 = 125.045 - 0.0529921 * d; val e2 = 250.089 - 0.1059842 * d; val e3 = 260.008 + 13.0120009 * d; val e4 = 176.625 + 13.3407154 * d
                val e6 = 311.589 + 26.4057084 * d; val e7 = 134.963 + 13.0649930 * d; val e10 = 15.134 - 0.1589763 * d; val e13 = 25.053 + 12.9590088 * d
                radecToVec(
                    269.9949 + 0.0031 * t - 3.8787 * s(e1) - 0.1204 * s(e2) + 0.0700 * s(e3) - 0.0172 * s(e4) + 0.0072 * s(e6) - 0.0052 * s(e10) + 0.0043 * s(e13),
                    66.5392 + 0.0130 * t + 1.5419 * c(e1) + 0.0239 * c(e2) - 0.0278 * c(e3) + 0.0068 * c(e4) - 0.0029 * c(e6) + 0.0009 * c(e7) + 0.0008 * c(e10) - 0.0009 * c(e13),
                )
            }
            Body.Mars -> radecToVec(
                317.269202 - 0.10927547 * t + 0.000068 * s(198.991226 + 19139.4819985 * t) + 0.000238 * s(226.292679 + 38280.8511281 * t) +
                    0.000052 * s(249.663391 + 57420.7251593 * t) + 0.000009 * s(266.183510 + 76560.6367950 * t) + 0.419057 * s(79.398797 + 0.5042615 * t),
                54.432516 - 0.05827105 * t + 0.000051 * c(122.433576 + 19139.9407476 * t) + 0.000141 * c(43.058401 + 38280.8753272 * t) +
                    0.000031 * c(57.663379 + 57420.7517205 * t) + 0.000005 * c(79.476401 + 76560.6495004 * t) + 1.591274 * c(166.325722 + 0.5042615 * t),
            )
            Body.Jupiter -> {
                val ja = 99.360714 + 4850.4046 * t; val jb = 175.895369 + 1191.9605 * t; val jc = 300.323162 + 262.5475 * t; val jd = 114.012305 + 6070.2476 * t; val je = 49.511251 + 64.3000 * t
                radecToVec(
                    268.056595 - 0.006499 * t + 0.000117 * s(ja) + 0.000938 * s(jb) + 0.001432 * s(jc) + 0.000030 * s(jd) + 0.002150 * s(je),
                    64.495303 + 0.002413 * t + 0.000050 * c(ja) + 0.000404 * c(jb) + 0.000617 * c(jc) - 0.000013 * c(jd) + 0.000926 * c(je),
                )
            }
            Body.Saturn -> radecToVec(40.589 - 0.036 * t, 83.537 - 0.004 * t)
            Body.Uranus -> radecToVec(257.311, -15.175)
            Body.Neptune -> { val n = 357.85 + 52.316 * t; radecToVec(299.36 + 0.70 * s(n), 43.46 - 0.51 * c(n)) }
        }
    }

    private val JUP_EQJ = M3(doubleArrayOf(
        9.99432765338654e-01, 3.03959428906285e-02, -1.44994559663353e-02,
        -3.36771074697641e-02, 9.02057912352809e-01, -4.30299169409101e-01,
        0.0, 4.30543388542295e-01, 9.02569881273754e-01,
    ))
    /** Io, Europa, Ganymede, Callisto relative to Jupiter's centre, J2000 equatorial, AU */
    fun jupiterMoons(time: Long): List<V3> {
        val t = ttOfUt(ut(time)) + 18262.5
        return JUPITER_MOONS.map { m ->
            fun each(s: DoubleArray, f: (Double, Double) -> Unit) { var i = 0; while (i < s.size) { f(s[i], s[i + 1] + t * s[i + 2]); i += 3 } }
            var a = 0.0; var al = m.al[0] + t * m.al[1]; var k = 0.0; var h = 0.0; var q = 0.0; var p = 0.0
            each(m.a) { amp, arg -> a += amp * cos(arg) }
            each(m.l) { amp, arg -> al += amp * sin(arg) }
            each(m.z) { amp, arg -> k += amp * cos(arg); h += amp * sin(arg) }
            each(m.zeta) { amp, arg -> q += amp * cos(arg); p += amp * sin(arg) }
            al = ((al % PI2) + PI2) % PI2
            var ee = al + k * sin(al) - h * cos(al)
            for (i in 0 until 30) { val de = (al - ee + k * sin(ee) - h * cos(ee)) / (1 - k * cos(ee) - h * sin(ee)); ee += de; if (abs(de) < 1e-12) break }
            val dle = h * cos(ee) - k * sin(ee); val psi = 1 / (1 + sqrt(1 - k * k - h * h))
            val x = a * (cos(ee) - k - psi * h * dle); val y = a * (sin(ee) - h + psi * k * dle)
            val f2 = 2 * sqrt(1 - q * q - p * p)
            JUP_EQJ * V3(x * (1 - 2 * p * p) + y * 2 * p * q, x * 2 * p * q + y * (1 - 2 * q * q), (q * y - x * p) * f2)
        }
    }

    /** Bennett refraction, degrees, for a true altitude */
    fun refraction(alt: Double) = if (alt < -1.5) 0.0 else 1.02 / tan((alt + 10.3 / (alt + 5.11)) * D2R) / 60

    /** First time after [from] (within [hours]) that the body crosses [altitude], going up (+1) or down (-1) */
    fun crossing(b: Body, site: Site, from: Long, up: Boolean, altitude: Double? = null, hours: Int = 24): Long? {
        fun f(t: Long): Double {
            val v = Frame(t, site).let { fr -> fr.topocentric(b).let { it.length() to fr.altAz(it.normalized()).alt } }
            // the upper limb with 34' of refraction, unless a plain altitude is asked for
            val h0 = altitude ?: (-34.0 / 60 - asin((if (b == Body.Moon) 1738.1 else b.radiusKm) / KM_PER_AU / v.first) * R2D)
            return if (up) v.second - h0 else h0 - v.second
        }
        val step = 10 * 60000L
        var t0 = from; var f0 = f(t0)
        for (i in 1..hours * 6) {
            val t1 = from + i * step; val f1 = f(t1)
            if (f0 < 0 && f1 >= 0) {
                var a = t0; var z = t1
                while (z - a > 500) { val m = (a + z) / 2; if (f(m) < 0) a = m else z = m }
                return z
            }
            t0 = t1; f0 = f1
        }
        return null
    }
}

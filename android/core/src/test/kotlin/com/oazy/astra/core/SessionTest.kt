package com.oazy.astra.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.time.LocalDate
import kotlin.math.abs

class SessionTest {
    private val data = File("../../public/data")
    private val catalog = Catalog(
        Catalog.parseStars(File(data, "stars.bin").readBytes()), Catalog.parseStarNames(File(data, "stars.json").readText()),
        Catalog.parseConstellations(File(data, "const.json").readText()), Catalog.parseDsos(File(data, "dso.json").readText()),
    )
    private val lp = LightPollution.parse(File(data, "lp.bin").readBytes())
    private val lisbon = Site(38.7223, -9.1393, 50.0, "Lisbon", "PT", "Europe/Lisbon")
    private val alentejo = lisbon.copy(lat = 38.4, lon = -7.5, name = "Monsaraz")
    private fun preset(id: String) = GEAR_PRESETS.first { it.id == id }.gear
    private fun session(site: Site, gear: Gear, date: LocalDate = LocalDate.of(2026, 12, 9), w: Weather? = null) =
        Session(site, gear, w, lp.sqm(site.lat, site.lon, site.elev), Night(site, date), catalog)

    @Test fun dwarf3Optics() {
        val g = preset("dwarf3"); val f = g.field!!
        assertEquals(4.3, g.fRatio, 0.05)
        assertEquals(2.75, f.scale, 0.01)
        assertEquals(2.93, f.w, 0.01); assertEquals(1.65, f.h, 0.01)
        assertEquals(60.0, g.maxSub(38.7, 50.0, 180.0).first, 0.0)
        // in alt-az mode the field turns fastest near the meridian
        val altaz = g.copy(mount = Mount.GOTO)
        assertTrue(altaz.maxSub(38.7, 70.0, 180.0).first < 10)
        assertEquals(15.0, altaz.maxSub(38.7, 40.0, 90.0).first, 0.0)
    }

    @Test fun darkness() {
        val n = Night(lisbon, LocalDate.of(2026, 12, 9))
        assertEquals("17:14", hm(n.sunset!!)); assertEquals("07:43", hm(n.sunrise!!))
        assertTrue(n.hasDarkness && n.darkHours in 11.0..11.6)
        assertTrue("new Moon that day", n.moonLit < 0.02)
        val iceland = Night(Site(64.15, -21.94, 20.0, "Reykjavík", tz = "Atlantic/Reykjavik"), LocalDate.of(2026, 6, 21))
        assertTrue(!iceland.hasDarkness && iceland.window.last > iceland.window.first)
        val north = Night(Site(78.22, 15.65, 10.0, "Longyearbyen", tz = "Arctic/Longyearbyen"), LocalDate.of(2026, 6, 21))
        assertEquals(null, north.sunset)
        Night(north.site, LocalDate.of(2026, 12, 21)).let { assertTrue(it.darkHours > 10) }
    }
    private fun hm(t: Long) = java.time.Instant.ofEpochMilli(t).atZone(lisbon.zone).let { "%02d:%02d".format(it.hour, it.minute) }

    /** The eye's setting and the light it sees have to rise together, or a rising Moon flashes */
    @Test fun moonriseWithoutAFlash() {
        val s = session(lisbon, preset("dwarf3"), LocalDate.of(2026, 12, 27)); val rise = s.night.moonrise!!
        fun steps(f: (Snapshot) -> Double) = (-60..90).map { f(s.snapshot(rise + it * 60000L, SkyLight.entries.first { l -> l != SkyLight.REAL && l != SkyLight.PERFECT })) }
        for (alt in listOf(20.0, 45.0, 90.0)) for (az in listOf(60.0, 180.0, 270.0))
            steps { it.ctx.brightnessAt(alt, az) }.zipWithNext { a, b -> assertTrue("$a to $b mag in a minute", abs(a - b) < 0.06) }
        assertEquals(0.0, moonThrough(-1.0, 0.2), 0.0); assertTrue(moonThrough(0.0, 0.2) < 0.01); assertTrue(moonThrough(60.0, 0.2) > 0.75)
    }

    @Test fun summerAndWinterTime() {
        // a place picked from the list, with no forecast yet to say what its time zone is
        val s = Site(38.7223, -9.1393, 50.0, "Lisbon", "PT")
        fun at(site: Site, t: Long) = java.time.Instant.ofEpochMilli(t).atZone(site.zone).toLocalTime()
        fun near(h: Int, m: Int, t: java.time.LocalTime) = assertTrue("$t", abs(t.toSecondOfDay() / 60 - (h * 60 + m)) <= 2)
        near(17, 18, at(s, Night(s, LocalDate.of(2026, 12, 21)).sunset!!)); near(21, 5, at(s, Night(s, LocalDate.of(2026, 6, 21)).sunset!!))
        // the night the clocks go forward: sunset in winter time, sunrise in summer time
        val change = Night(s, LocalDate.of(2027, 3, 27)); near(18, 55, at(s, change.sunset!!)); near(7, 28, at(s, change.sunrise!!))
        assertEquals(LocalDate.of(2027, 3, 27), s.nightDate(change.sunrise!!))
        for ((lat, lon, z) in listOf(Triple(37.74, -25.67, "Atlantic/Azores"), Triple(32.65, -16.91, "Atlantic/Madeira"), Triple(41.15, -8.61, "Europe/Lisbon"), Triple(40.42, -3.70, "Europe/Madrid"), Triple(-23.55, -46.63, "America/Sao_Paulo"), Triple(-33.87, 151.21, "Australia/Sydney"), Triple(28.61, 77.21, "Asia/Kolkata")))
            assertEquals(z, TimeZones.name(lat, lon))
        assertEquals("Europe/Madrid", s.copy(tz = "Europe/Madrid").zone.id); assertEquals("Europe/Lisbon", s.copy(tz = "Not/AZone").zone.id)
    }

    @Test fun lightPollution() {
        assertTrue(bortle(lp.sqm(lisbon.lat, lisbon.lon)) >= 7)
        assertTrue(bortle(lp.sqm(alentejo.lat, alentejo.lon)) <= 4)
        val dark = lp.darkSites(lisbon.lat, lisbon.lon)
        assertTrue(dark.isNotEmpty() && dark.all { it.km <= 120 && it.sqm > lp.sqm(lisbon.lat, lisbon.lon) })
    }

    @Test fun rankingForDwarf3() {
        val s = session(alentejo, preset("dwarf3")); val at = s.snapshot(s.night.middle)
        val t0 = System.nanoTime()
        val r = (at.solarTargets() + catalog.planned).map { s.rank(it, at) }.sortedByDescending { it.pick }
        println("ranked ${r.size} in ${(System.nanoTime() - t0) / 1000000} ms")
        s.highlights(r, 8).forEach { println("  %-26s pick %5.1f best %3d %s".format(it.target.name, it.pick, it.best!!.verdict.score, it.best!!.verdict.notes)) }
        val top = r.take(20).map { it.target.messier }
        assertTrue("winter show-pieces lead", 42 in top && 31 in top && 45 in top)
        val m42 = r.first { it.target.messier == 42 }
        assertTrue(m42.best!!.alt > 40)
        assertEquals("Dual-band", filterFor(m42.target, s.gear.smart!!)!!.name)
        assertEquals("Astro", filterFor(r.first { it.target.messier == 31 }.target, s.gear.smart!!)!!.name)
    }

    @Test fun cityVersusCountry() {
        fun score(site: Site, m: Int) = session(site, preset("dob8")).let { s -> s.rank(catalog.dsos.first { it.messier == m }, s.snapshot(s.night.middle)).best!!.verdict.score }
        assertTrue(score(alentejo, 33) > score(lisbon, 33) + 15)
    }

    @Test fun exposureTable() {
        for ((name, site, d) in listOf(Triple("Lisbon Moon", lisbon, LocalDate.of(2026, 12, 27)), Triple("Lisbon", lisbon, LocalDate.of(2027, 1, 7)), Triple("Alentejo", alentejo, LocalDate.of(2027, 1, 7)), Triple("Lisbon July", lisbon, LocalDate.of(2027, 7, 4)))) {
            val s = session(site, preset("dwarf3"), d); val at = s.snapshot(s.night.middle)
            val r = (at.solarTargets() + catalog.planned).map { s.rank(it, at) }.sortedByDescending { it.pick }
            println("== $name possible ${r.count { it.best?.verdict?.possible == true }}")
            println(r.filter { it.target.kind == Kind.DSO && (it.target.tier > 0) && it.best != null }.joinToString("; ") { "${it.target.name} ${it.best!!.verdict.label}" })
        }
    }

    @Test fun shootingTimeFollowsTheBortleClass() {
        // one sky per Bortle class, without a Moon
        val skies = listOf(22.0, 21.9, 21.8, 21.1, 20.0, 19.2, 18.6, 18.1, 17.5)
        skies.forEachIndexed { i, q -> assertEquals(i + 1, bortle(q)) }
        fun minutes(name: String) = skies.map { q -> evaluate(catalog.dsos.first { it.name == name }, preset("dwarf3"), Conditions(q, 0.2, 1.8, 65.0, 180.0, -40.0, 38.7)).also { v -> assertTrue(v.darkMinutes!! <= v.minutes!!) } }
        for (n in listOf("Pleiades", "Orion Nebula", "Hercules Cluster", "Andromeda Galaxy", "Whirlpool Galaxy", "Rosette Nebula", "North America Nebula", "Double Cluster")) {
            val v = minutes(n); println("%-22s".format(n) + v.joinToString("") { "%10s".format(it.label) })
            v.zipWithNext { x, y -> assertTrue("$n takes no less under a brighter sky", y.minutes!! >= x.minutes!!) }
            assertTrue("$n takes much longer in a city than in the country", v[7].minutes!! >= 2 * v[3].minutes!!)
        }
    }

    @Test fun search() {
        assertEquals(31, catalog.search("m31").first().messier)
        assertEquals(31, catalog.search("Andromeda gal").first().messier)
        assertEquals(31, catalog.search("ngc224").first().messier)
        assertEquals("Betelgeuse", catalog.search("betel").first().name)
        assertEquals(1, catalog.search("M 1").first().messier)
    }

    @Test fun altitudeCurveMatchesFrame() {
        val s = session(lisbon, preset("dwarf3")); val t = catalog.dsos.first { it.messier == 42 }
        val curve = s.path(t).map { it.alt }
        for (i in 0..144 step 12) assertEquals(Ephemeris.Frame(s.night.samples[i].t, lisbon).altAz(t.vec).alt, curve[i], 0.02)
    }

    @Test fun cloudsMoveTheBestTimeButNotTheEffort() {
        val night = Night(alentejo, LocalDate.of(2026, 12, 9))
        fun hours(cloud: (Int) -> Double) = Weather(List(30) { Hour(night.start + (it - 2) * HOUR, cloud(it), 0.0, 0.0, 0.0, 8.0, 60.0, 2.0, 5.0, 8.0, 60.0, 0.0, null) }, 200.0, "Europe/Lisbon", 0)
        // overcast until 01:00, then clear
        val w = hours { if (it < 15) 95.0 else 5.0 }
        val s = session(alentejo, preset("dwarf3"), w = w)
        val m31 = s.rank(catalog.dsos.first { it.messier == 31 }, s.snapshot(night.middle))
        assertTrue(m31.best!!.cloud!! < 0.3 && m31.best!!.verdict.effort <= Effort.MEDIUM)
        val o = Session.outlook(night, w)
        assertNotNull(o.clear); assertTrue(abs(o.clear!!.first - (night.start + 13 * HOUR)) < HOUR)
        assertEquals(0.0, Session.outlook(night, hours { 0.0 }).cloud!!, 1e-9)
        assertTrue(Session.outlook(night, hours { 100.0 }).clear == null)
    }

    @Test fun timeSliderStartsHeavyAndNeverJumps() {
        assertTrue("barely moves at first", Glide.weighted(4.0) in 0.1..0.5)
        assertEquals("then keeps up with the finger", 1.0, Glide.weighted(151.0) - Glide.weighted(150.0), 0.01)
        assertEquals(-Glide.weighted(30.0), Glide.weighted(-30.0), 1e-12)
        var last = 0.0; for (i in 1..200) { val w = Glide.weighted(i * 0.5); assertTrue(w - last in 0.0..0.5); last = w }
        var at = 0.0; repeat(30) { at = Glide.step(at, 100.0, 1 / 60.0) }; assertTrue(at in 99.0..100.0)
        // a sky for every frame of a drag: this has to be quick
        val s = session(lisbon, preset("dwarf3")); repeat(50) { s.snapshot(s.night.middle + it).planets }
        val t0 = System.nanoTime(); repeat(200) { s.snapshot(s.night.middle + it * 60000L).planets }; println("one sky: %.2f ms".format((System.nanoTime() - t0) / 2e8))
    }

    @Test fun cameraRoundTrip() {
        val cam = SkyCamera.looking(1080.0, 2000.0, 70.0, 35.0, 200.0)
        val p = cam.project(altAzToWorld(35.0, 200.0))!!
        assertEquals(540.0, p.x, 1e-6); assertEquals(1000.0, p.y, 1e-6)
        val right = cam.project(altAzToWorld(35.0, 205.0))!!; assertTrue("azimuth grows to the right", right.x > 600)
        val high = cam.project(altAzToWorld(45.0, 200.0))!!; assertTrue(high.y < 900)
        val back = worldToAltAz(cam.unproject(right.x, right.y))
        assertEquals(35.0, back.alt, 1e-9); assertEquals(205.0, back.az, 1e-9)
        // the matrix the GPU gets agrees with project()
        val m = cam.viewProjection(); val v = altAzToWorld(50.0, 210.0); val q = cam.project(v)!!
        fun row(r: Int) = m[r] * v.x + m[4 + r] * v.y + m[8 + r] * v.z + m[12 + r]
        assertEquals(q.x, (1 + row(0) / row(3)) / 2 * 1080, 1e-2); assertEquals(q.y, (1 - row(1) / row(3)) / 2 * 2000, 1e-2)
    }

    @Test fun parsesForecast() {
        val w = Weather.parse("""{"elevation":57.0,"timezone":"Europe/Lisbon","hourly":{"time":[1000000,1003600],"cloud_cover":[10,30],"temperature_2m":[9.5,null],"wind_speed_250hPa":[100,null]}}""", null, 0)
        assertEquals(20.0, w.at(1001800000L)!!.cloud, 1e-9)
        assertEquals(100.0, w.at(1001800000L)!!.jet!!, 1e-9)
        assertEquals(null, w.at(1L))
        // a missing hour doesn't shift the ones after it
        val gap = Weather.parse("""{"hourly":{"time":[1000000,1003600,1007200,1010800],"cloud_cover":[10,null,30,50]}}""", null, 0)
        assertEquals(50.0, gap.at(1010800000L)!!.cloud, 1e-9); assertEquals(20.0, gap.at(1003600000L)!!.cloud, 1e-9)
    }

    @Test fun openSkyJoinsAreas() {
        // a tower to the south, lower roofs on both sides, and a window that crosses north
        val o = OpenSky(true, listOf(Opening(140.0, 170.0, 10.0, 70.0), Opening(170.0, 190.0, 45.0, 70.0), Opening(350.0, 20.0, 30.0, 60.0)))
        assertTrue(o.sees(20.0, 150.0)); assertTrue(!o.sees(20.0, 180.0)); assertTrue(o.sees(50.0, 180.0)); assertTrue(!o.sees(20.0, 200.0))
        assertTrue(o.sees(40.0, 355.0)); assertTrue(o.sees(40.0, 5.0)); assertTrue(!o.sees(40.0, 25.0)); assertTrue(OpenSky(false).sees(1.0, 0.0))
        // a dragged edge clicks onto its neighbour
        assertEquals(170.0, o.turn(1, true, 172.5).areas[1].from, 0.0)
        assertEquals(190.0, o.extended(1).areas.last().from, 0.0)
        // targets are timed for when they cross the open part
        val s = Session(lisbon, preset("dwarf3"), null, 18.0, Night(lisbon, LocalDate.of(2026, 12, 9)), catalog, o)
        val orion = catalog.dsos.first { it.messier == 42 }; val b = s.rank(orion, s.snapshot(s.night.middle)).best!!
        assertTrue(o.sees(b.alt, b.az))
        // and judged by it at any moment, with no more exposure than the time in view
        val late = s.night.samples.first { x -> s.path(orion)[((x.t - s.night.start) / 600000).toInt()].let { it.alt > 20 && !o.sees(it.alt, it.az) } }
        assertTrue(!s.rank(orion, s.snapshot(late.t)).now.verdict.possible)
        val seen = s.inView(s.path(orion)); assertTrue(seen.any { b.t in it })
        assertEquals(seen.sumOf { it.last - it.first } / 60000.0, s.rank(orion, s.snapshot(b.t)).minutes!!.toDouble(), 20.0)
        val i = ((b.t - s.night.start) / 600000).toInt(); assertEquals(b.az, s.path(orion)[i].az, 4.0); assertEquals(b.alt, s.path(orion)[i].alt, 3.0)
    }
}

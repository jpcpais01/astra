// An observing session: the night at a site, conditions at any instant, and every target ranked for the chosen gear.
package com.oazy.astra.core

import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import kotlin.math.abs
import kotlin.math.asin
import kotlin.math.cos
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt
import kotlin.math.sin

const val HOUR = 3600000L

/** The site's clock, summer and winter time included */
val Site.zone: ZoneId get() = tz?.let(TimeZones::zone) ?: TimeZones.at(lat, lon)
fun Site.nightDate(t: Long): LocalDate = Instant.ofEpochMilli(t).atZone(zone).minusHours(12).toLocalDate()

/** One night, from local noon to the next noon */
class Night(val site: Site, val date: LocalDate) {
    val start: Long = date.atTime(12, 0).atZone(site.zone).toInstant().toEpochMilli()
    val end: Long = start + 24 * HOUR

    val sunset = Ephemeris.crossing(Body.Sun, site, start, false)
    val sunrise = Ephemeris.crossing(Body.Sun, site, sunset ?: start, true)?.takeIf { it < end }
    val moonrise = Ephemeris.crossing(Body.Moon, site, start, true)
    val moonset = Ephemeris.crossing(Body.Moon, site, start, false)

    class Sample(val t: Long, val sunAlt: Double, val moon: AltAz, val lst: Double) { val moonAlt get() = moon.alt }
    /** every 10 minutes through the 24 hours */
    val samples: List<Sample> = List(145) { i ->
        val t = start + i * 10 * 60000L
        val f = Ephemeris.Frame(t, site)
        Sample(t, f.altitude(Body.Sun), f.altAz(f.topocentric(Body.Moon).normalized()), f.lst)
    }
    private val lowestSun = samples.minBy { it.sunAlt }
    val middle get() = lowestSun.t

    private fun edge(alt: Double, dusk: Boolean): Long? {
        if (lowestSun.sunAlt > alt) return null
        val mid = samples.indexOf(lowestSun)
        val idx = if (dusk) (mid downTo 1).firstOrNull { samples[it - 1].sunAlt > alt } else (mid until samples.lastIndex).firstOrNull { samples[it + 1].sunAlt > alt }
        idx ?: return if (dusk) start else end
        val a = samples[if (dusk) idx - 1 else idx]; val b = samples[if (dusk) idx else idx + 1]
        return a.t + ((alt - a.sunAlt) / (b.sunAlt - a.sunAlt) * (b.t - a.t)).toLong()
    }
    /** astronomical darkness, Sun below -18° */
    val dusk = edge(-18.0, true)
    val dawn = edge(-18.0, false)
    private val nautical = edge(-12.0, true)?.let { a -> edge(-12.0, false)?.let { a to it } }
    private val civil = edge(-6.0, true)?.let { a -> edge(-6.0, false)?.let { a to it } }

    /** The hours worth observing: full darkness, or the deepest twilight a summer night offers */
    val window: LongRange = when {
        dusk != null && dawn != null -> dusk..dawn
        nautical != null -> nautical.first..nautical.second
        civil != null -> civil.first..civil.second
        else -> middle - HOUR..middle + HOUR
    }
    val hasDarkness = dusk != null
    val darkHours = if (dusk != null && dawn != null) (dawn - dusk) / HOUR.toDouble() else 0.0
    val moonFreeHours = samples.count { it.sunAlt < -18 && it.moonAlt < 0 } / 6.0
    val moonPhase = Ephemeris.moonPhase(middle)
    val moonLit = (1 - cos(moonPhase * D2R)) / 2
}

fun moonPhaseName(p: Double) = when {
    p < 11.25 || p >= 348.75 -> "New Moon"; p < 78.75 -> "Waxing crescent"; p < 101.25 -> "First quarter"; p < 168.75 -> "Waxing gibbous"
    p < 191.25 -> "Full Moon"; p < 258.75 -> "Waning gibbous"; p < 281.25 -> "Last quarter"; else -> "Waning crescent"
}

/** Sky state at one instant */
class Snapshot(val t: Long, val site: Site, weather: Weather?, siteSqm: Double, light: SkyLight = SkyLight.REAL) {
    val sqm = if (light == SkyLight.REAL) siteSqm else NATURAL_SKY
    private val perfect = light == SkyLight.PERFECT
    val frame = Ephemeris.Frame(t, site)
    val sun = frame.body(Body.Sun)
    val moon = frame.body(Body.Moon)
    val planets by lazy { PLANETS.map(frame::body) }
    val hour = weather?.at(t)
    val seeing = hour?.seeing ?: 1.8
    val ctx = SkyContext(
        sqm, sun.alt, if (perfect) -90.0 else moon.alt, moon.az, moon.phaseAngle, if (perfect) extinctionK(site.elev, 0.03, null) else extinctionK(site.elev, hour?.aod, hour?.humidity),
        if (perfect) 0.0 else (hour?.cloud ?: 0.0) / 100, seeing,
    )
    val nelm get() = nelm(ctx.zenith)

    fun conditions(h: AltAz) = Conditions(ctx.brightnessAt(h.alt, h.az), ctx.k, seeing, h.alt, h.az, sun.alt, site.lat)
    fun solarTargets(): List<Target> = (listOf(moon) + planets).map(::bodyTarget)
}

fun bodyTarget(b: BodyState) = Target(
    "planet:${b.body.name}", if (b.body == Body.Moon) Kind.MOON else Kind.PLANET, if (b.body == Body.Moon) "The Moon" else b.body.name,
    if (b.body == Body.Moon) "${(b.phase * 100).roundToInt()}% lit" else "${fmt(b.diam, 1)}″ disk", if (b.body == Body.Moon) "moon" else "planet",
    b.ra, b.dec, b.vec, b.mag, diam = b.diam, common = true, body = b.body, fold = b.body.name.lowercase(),
)

class Moment(val t: Long, val alt: Double, val az: Double, val verdict: Verdict, /** 0..1 or null without a forecast */ val cloud: Double?)
class Ranked(val target: Target, val now: Moment, val best: Moment?, /** ordering for tonight's list */ val pick: Double, /** minutes it spends in the open part of the sky, when that is limited */ val minutes: Int? = null) {
    val key get() = target.key
}

class Outlook(val date: LocalDate, val score: Int, val cloud: Double?, val moonLit: Double, val moonPhase: Double, /** longest clear run in the dark hours */ val clear: LongRange?) {
    val word get() = when { score >= 80 -> "Excellent"; score >= 62 -> "Good"; score >= 42 -> "Mixed"; score >= 22 -> "Poor"; (cloud ?: 0.0) > 0.6 -> "Clouded out"; else -> "Poor" }
    val grade get() = when { score >= 80 -> 5; score >= 62 -> 4; score >= 42 -> 2; score >= 22 -> 1; else -> 0 }
}

class Session(val site: Site, val gear: Gear, val weather: Weather?, val sqm: Double, val night: Night, private val catalog: Catalog, /** what can be seen from the spot */ val open: OpenSky = OpenSky()) {
    /** Instants spread over the observing window, with the full sky state at each: closer together when a target may only cross a gap */
    private val steps: List<Snapshot> by lazy {
        val w = night.window; val span = (w.last - w.first).coerceAtLeast(1)
        val n = if (open.on) (span / STEP).toInt().coerceIn(2, 96) else (span / (45 * 60000L)).toInt().coerceIn(2, 16)
        (0..n).map { Snapshot(w.first + span * it / n, site, weather, sqm) }
    }
    fun snapshot(t: Long, light: SkyLight = SkyLight.REAL) = Snapshot(t, site, weather, sqm, light)

    private val gears = java.util.concurrent.ConcurrentHashMap<Int, Gear>()
    /** the same kit, with no more exposure time than the target spends in view */
    private fun within(minutes: Int?) = if (minutes == null || !gear.isImaging || minutes >= gear.minutes) gear else gears.getOrPut(minutes) { gear.copy(minutes = minutes.coerceAtLeast(1)) }

    private fun moment(t: Target, s: Snapshot, minutes: Int?): Moment {
        // the Moon and planets move against the stars, so take their place at that instant
        val live = t.body?.let { b -> bodyTarget(if (b == Body.Moon) s.moon else s.planets.first { it.body == b }) } ?: t
        val h = s.frame.altAz(live.vec)
        val seen = evaluate(live, within(minutes), s.conditions(h))
        return Moment(s.t, h.alt, h.az, if (h.alt < 0 || open.sees(h.alt, h.az)) seen else Verdict(0, listOf("Outside your view"), seen.detail, seen.margin), s.hour?.let { it.cloud / 100 })
    }

    fun rank(t: Target, now: Snapshot): Ranked {
        var best: Moment? = null; var bestValue = 0.0
        val up = steps.map { it to it.frame.altAz(if (t.body == Body.Moon) it.moon.vec else t.vec) }.filter { (_, h) -> h.alt >= 8 && open.sees(h.alt, h.az) }.map { (s, h) -> s to h.alt }
        // for the thousands of minor objects, only the most promising moment is judged in full
        val minor = t.kind == Kind.DSO && t.tier == 0 && t.messier == null && !t.common
        val minutes = if (open.on) (up.size * STEP / 60000).toInt() else null
        val tries = if (minor) listOfNotNull(up.maxByOrNull { (s, alt) -> (min(alt, 60.0) + 20) * (1 - 0.7 * s.ctx.cloud) * if (s.moon.alt > 0) 1 - 0.3 * s.moon.phase else 1.0 }) else if (up.size > 17) List(17) { up[it * (up.size - 1) / 16] } else up
        for ((s, alt) in tries) {
            val m = moment(t, s, minutes)
            // prefer clear and high: the same grade is worth more nearer the zenith
            val value = (m.verdict.score + alt * 0.06) * (1 - 0.7 * (m.cloud ?: 0.0)) + 0.01
            if (value > bestValue) { bestValue = value; best = m }
        }
        return Ranked(t, moment(t, now, minutes), best, best?.let { pick(t, it) } ?: -1.0, minutes)
    }

    /** A show-piece ordering: how good it will look, how sought-after it is and how well it fits the frame */
    private fun pick(t: Target, m: Moment): Double {
        var p = min(m.verdict.score, 88) + min(m.alt, 60.0) * 0.1
        p += when (t.kind) {
            Kind.MOON -> 14.0
            Kind.PLANET -> if ((t.mag ?: 9.0) < 2.5) 18.0 else -10.0
            Kind.STAR -> if (gear.optic.kind == OpticKind.EYE) -14.0 else -45.0
            Kind.DSO -> when {
                t.tier == 1 -> 30.0; t.tier == 2 -> 17.0
                t.type == "double" || t.type == "asterism" -> -25.0
                t.messier != null -> 6.0; t.common -> 0.0; else -> -12.0
            }
        }
        if (t.kind == Kind.DSO) {
            val field = if (gear.isImaging) gear.field!!.w else gear.magnifications.first().tfov
            val fill = (t.a ?: 1.0) / 60 / field
            p += when { fill > 2 -> -14.0; fill > 1.05 -> -4.0; fill > 0.15 -> 6.0; fill > 0.06 -> 0.0; gear.optic.kind == OpticKind.EYE -> 0.0; else -> -10.0 }
        }
        return p
    }


    /** Re-judges the current moment only; the night's best times stay as they are */
    fun refresh(all: List<Ranked>, now: Snapshot): List<Ranked> = all.map { Ranked(it.target, moment(it.target, now, it.minutes), it.best, it.pick, it.minutes) }

    /** The best few, kept varied: no more than three of a type, and never two in the same patch of sky */
    fun highlights(all: List<Ranked>, count: Int): List<Ranked> {
        val out = ArrayList<Ranked>()
        for (r in all) {
            if (out.size >= count) break
            val b = r.best ?: continue
            if (b.verdict.grade < 2 || r.target.kind == Kind.STAR) continue
            if (out.count { it.target.type == r.target.type } >= 3) continue
            if (out.any { angSep(it.target.vec, r.target.vec) < 1.5 }) continue
            out += r
        }
        return out
    }

    fun find(key: String, at: Snapshot): Target? = if (key.startsWith("planet:")) at.solarTargets().firstOrNull { it.key == key } else catalog.fixed(key)

    /** Where it goes through the night, one point per night sample */
    fun path(t: Target): List<AltAz> {
        if (t.body == Body.Moon) return night.samples.map { it.moon }
        // to of-date coordinates once, then rotate by sidereal time
        val f = Ephemeris.Frame(night.middle, site); val h = f.altAz(t.vec)
        val phi = site.lat * D2R; val alt = h.alt * D2R; val az = h.az * D2R
        val sinDec = clamp(sin(phi) * sin(alt) + cos(phi) * cos(alt) * cos(az), -1.0, 1.0); val dec = asin(sinDec)
        val ha0 = kotlin.math.atan2(-sin(az) * cos(alt), sin(alt) * cos(phi) - cos(alt) * cos(az) * sin(phi)) * R2D
        return night.samples.map { x ->
            val ha = (ha0 + wrap180(x.lst - f.lst)) * D2R
            AltAz(asin(clamp(sin(phi) * sinDec + cos(phi) * cos(dec) * cos(ha), -1.0, 1.0)) * R2D, wrap360(kotlin.math.atan2(-sin(ha) * cos(dec), sinDec * cos(phi) - cos(dec) * cos(ha) * sin(phi)) * R2D))
        }
    }

    /** When a target on this [path] is in the open part of the sky during the observing hours, to the minute */
    fun inView(path: List<AltAz>): List<LongRange> {
        val out = ArrayList<LongRange>(); var from: Long? = null
        for (k in 0..(path.size - 1) * 10) {
            val i = min(k / 10, path.size - 2); val f = k / 10.0 - i; val t = night.start + k * 60000L
            val alt = lerp(path[i].alt, path[i + 1].alt, f); val az = path[i].az + wrap180(path[i + 1].az - path[i].az) * f
            val seen = t in night.window && alt >= 8 && open.sees(alt, az)
            if (seen && from == null) from = t
            if (!seen && from != null) { out += from!!..t; from = null }
        }
        from?.let { out += it..night.end }
        return out
    }

    companion object {
        private const val STEP = 15 * 60000L
        fun outlook(night: Night, weather: Weather?): Outlook {
            val dark = night.samples.filter { it.t in night.window }.ifEmpty { listOf(night.samples[night.samples.size / 2]) }
            val hours = dark.map { weather?.at(it.t) }
            val known = hours.filterNotNull()
            val cloud = if (known.size < dark.size / 2 || known.isEmpty()) null else known.map { it.cloud / 100 }.average()
            var s = 100 * (1 - (cloud ?: 0.0)).pow(1.15)
            val moonUp = dark.count { it.moonAlt > 0 } / dark.size.toDouble()
            s -= 24 * night.moonLit * moonUp
            if (known.isNotEmpty()) s -= clamp((known.map { it.seeing }.average() - 1.8) * 6, 0.0, 12.0)
            if (!night.hasDarkness) s = min(s, 45.0)
            // longest run under 30% cloud
            var run: Int = -1; var best: IntRange? = null
            for (i in 0..dark.size) {
                val ok = i < dark.size && (hours[i]?.cloud ?: 100.0) < 30
                if (ok && run < 0) run = i
                if (!ok && run >= 0) { val r = run..(i - 1); if (best == null || r.last - r.first > best.last - best.first) best = r; run = -1 }
            }
            return Outlook(night.date, clamp(s, 0.0, 100.0).roundToInt(), cloud, night.moonLit, night.moonPhase, best?.takeIf { it.last - it.first >= 4 }?.let { dark[it.first].t..dark[it.last].t })
        }
    }
}

/** Limiting magnitude of the sky view at a field of view: the naked eye, reaching deeper as you zoom in */
fun zoomLimit(nelm: Double, fov: Double) = min(11.5, nelm + 3.4 * log10(max(1.0, 60 / fov)))

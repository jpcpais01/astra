package com.oazy.astra.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.unit.dp
import com.oazy.astra.AstraModel
import com.oazy.astra.core.*
import com.oazy.astra.core.Target
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

@Composable
fun TargetScreen(m: AstraModel, key: String) {
    val s = m.session; val r = remember(key, s, m.ranked) { m.ranked(key) }
    Column(Modifier.fillMaxSize().background(Color.Black)) {
        if (s == null || r == null) { Loading("Reading the sky"); return@Column }
        val t = r.target; val clock = LocalClock.current
        val snap = remember(s, m.time / 60000) { s.snapshot(m.time) }
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState())) {
            Preview(m, s, t, snap)
            Column(Modifier.padding(horizontal = 20.dp).padding(top = 18.dp, bottom = 24.dp)) {
                T(t.name, Type.title)
                T(if (t.kind == Kind.MOON) moonPhaseName(s.night.moonPhase) else listOfNotNull(typeName(t), t.con?.let { m.catalog?.constellations?.get(it)?.name }?.let { "in $it" }, t.alias.ifEmpty { null }).joinToString(" · "), Type.small, palette.ink3, Modifier.padding(top = 4.dp))

                val b = r.best
                Row(Modifier.fillMaxWidth().padding(top = 18.dp), Arrangement.SpaceBetween, Alignment.CenterVertically) {
                    T(b?.verdict?.label ?: if (s.open.on) "Not in your view" else "Not up at night", Type.heading, palette.grade(b?.verdict?.grade ?: 0))
                    if (b != null) T("with ${s.gear.name}", Type.small, palette.ink3, Modifier.padding(start = 12.dp), lines = 1)
                }
                if (b != null) {
                    T("Best at ${clock.time(b.t)}, ${place(b.alt, b.az)}." + if ((b.cloud ?: 0.0) > 0.5) " Clouds are likely then." else "", Type.body, palette.ink2, Modifier.padding(top = 4.dp))
                    b.verdict.notes.forEach { T("$it.", Type.small, palette.ink3, Modifier.padding(top = 2.dp)) }
                } else T(if (s.open.on) "It doesn't spend any useful time in the sky you marked as your view on this night." else "It stays too low to observe from here on this night.", Type.body, palette.ink2, Modifier.padding(top = 4.dp))

                if (s.open.on && b != null) seen(s, t).takeIf { it.isNotEmpty() }?.let { v -> T("In your view ${v.joinToString(" and ") { "from ${clock.range(it)}" }}.", Type.body, palette.ink2, Modifier.padding(top = 4.dp)) }
                HeightCard(m, s, r)
                if (t.kind != Kind.STAR) if (s.gear.isImaging) Shoot(m, s, r) else Look(s, r)
                Heading("Details", Modifier.padding(top = 18.dp))
                Column {
                    for ((i, f) in facts(m, t, r, snap).withIndex()) { if (i > 0) Rule(); Fact(f.first, f.second) }
                }
            }
        }
        Row(Modifier.fillMaxWidth().background(Color.Black).navigationBarsPadding().padding(horizontal = 16.dp, vertical = 10.dp), Arrangement.spacedBy(10.dp)) {
            val saved = key in m.saved
            SolidButton(if (saved) "Saved" else "Save", icon = if (saved) Icons.Saved else Icons.Save, quiet = true) { m.toggleSaved(key) }
            SolidButton("Show in the sky", Modifier.weight(1f), Icons.Aim) { m.showInSky(key) }
        }
    }
}

@Composable
private fun seen(s: Session, t: Target) = remember(s, t.key) { s.inView(s.path(t)).filter { it.last - it.first >= 5 * 60000L } }

/** What the gear sees: the photograph with the sensor or eyepiece field drawn to scale */
@Composable
private fun Preview(m: AstraModel, s: Session, t: Target, snap: Snapshot) = Box(Modifier.fillMaxWidth().aspectRatio(1.05f).background(Color.Black)) {
    val g = s.gear; val p = palette; val cat = m.catalog
    var photo by remember(t.key) { mutableStateOf(false) }
    var caption = ""
    when {
        t.body != null -> {
            val b = if (t.body == Body.Moon) snap.moon else snap.planets.first { it.body == t.body }
            GlobePicture(b.body, b.phaseAngle, isWaxing(b, snap), 640, Modifier.align(Alignment.Center).fillMaxWidth(0.68f).aspectRatio(1f))
            caption = if (t.body == Body.Moon) "${(b.phase * 100).roundToInt()}% lit" else "${fmt(b.diam, 1)}″ across, ${(b.phase * 100).roundToInt()}% lit"
        }
        t.kind == Kind.STAR && cat != null -> StarPicture(cat, t, Modifier.fillMaxSize())
        else -> {
            val size = (t.a ?: 3.0) / 60
            val f = g.field; val circle = if (g.isImaging) 0.0 else g.magnifications.firstOrNull { it.tfov > size * 1.2 && it.mag > 1 }?.tfov ?: g.magnifications.first().tfov
            val showField = if (g.isImaging) f!!.w < max(size * 12, 0.6) else circle < max(size * 14, 1.2)
            val fov = min(14.0, if (!showField) max(size * 2.2, 0.15) else if (g.isImaging) max(f!!.w * 1.22, size * 1.25) else max(circle * 1.12, size * 1.25))
            SkyPicture(m.net, cat, t, fov, 720, Modifier.fillMaxWidth().aspectRatio(1f)) { photo = it }
            if (showField) Canvas(Modifier.fillMaxWidth().aspectRatio(1f)) {
                val px = this.size.width / fov
                if (g.isImaging) {
                    val w = (f!!.w * px).toFloat(); val h = (f.h * px).toFloat(); val o = Offset(center.x - w / 2, center.y - h / 2)
                    // dim what falls outside the frame
                    val out = Color.Black.copy(alpha = 0.5f)
                    drawRect(out, Offset.Zero, Size(this.size.width, max(0f, o.y))); drawRect(out, Offset(0f, o.y + h), Size(this.size.width, max(0f, this.size.height - o.y - h)))
                    drawRect(out, Offset(0f, o.y), Size(max(0f, o.x), h)); drawRect(out, Offset(o.x + w, o.y), Size(max(0f, this.size.width - o.x - w), h))
                    drawRoundRect(p.ink.copy(alpha = 0.9f), o, Size(w, h), CornerRadius(3.dp.toPx()), Stroke(1.2.dp.toPx()))
                } else drawCircle(p.ink.copy(alpha = 0.8f), (circle / 2 * px).toFloat(), style = Stroke(1.2.dp.toPx()))
            }
            caption = when {
                !showField -> "${fmtSize(fov * 60)} across"
                g.isImaging -> "One ${g.name} frame, ${fmt(f!!.w, 1)}° × ${fmt(f.h, 1)}°"
                else -> "The ${fmtSize(circle * 60)} view"
            } + if (photo) ". Photo: DSS2" else ""
        }
    }
    Box(Modifier.fillMaxWidth().height(110.dp).background(Brush.verticalGradient(listOf(Color.Black.copy(alpha = 0.7f), Color.Transparent))))
    Box(Modifier.align(Alignment.BottomCenter).fillMaxWidth().height(70.dp).background(Brush.verticalGradient(listOf(Color.Transparent, Color.Black))))
    T(caption, Type.label, palette.ink2, Modifier.align(Alignment.BottomStart).padding(horizontal = 20.dp), lines = 1)
    RoundButton(Icons.Back, "Back", Modifier.statusBarsPadding().padding(8.dp), glass = true) { m.opened = null }
}

@Composable
private fun HeightCard(m: AstraModel, s: Session, r: Ranked) {
    val clock = LocalClock.current; val n = s.night
    val path = remember(s, r.key) { s.path(r.target) }; val alts = remember(path) { DoubleArray(path.size) { path[it].alt } }
    var probe by remember(r.key, n) { mutableStateOf<Long?>(null) }
    val t = probe ?: if (m.time in n.span()) m.time else r.best?.t ?: n.middle
    val at = path[((t - n.start) / 600000.0).roundToInt().coerceIn(0, path.lastIndex)]; val alt = at.alt
    Panel(Modifier.fillMaxWidth().padding(top = 18.dp), padding = 14.dp) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 4.dp), Arrangement.SpaceBetween) {
            T("Height above the horizon", Type.small, palette.ink3)
            T("${clock.time(t)}, ${if (alt < 0) "below" else "${fmt(alt)}° ${azName(at.az)}"}${if (alt > 0 && !s.open.sees(alt, at.az)) ", hidden" else ""}", Type.small, palette.ink, lines = 1)
        }
        Spacer(Modifier.height(10.dp))
        NightChart(n, m.weather, m.time, altitudes = alts, visible = if (s.open.on) { i -> s.open.sees(path[i].alt, path[i].az) } else null, best = r.best?.t, probe = probe, label = "Height of ${r.target.name} through the night") { probe = it }
    }
}

@Composable
private fun Shoot(m: AstraModel, s: Session, r: Ranked) {
    val g = s.gear; val t = r.target; val at = r.best ?: return
    val (sub, limit) = g.maxSub(s.site.lat, at.alt, at.az); val solar = t.kind != Kind.DSO
    Heading("How to shoot it", Modifier.padding(top = 18.dp))
    if (!solar) { Segments(listOf(30 to "30 min", 60 to "1 h", 120 to "2 h", 240 to "4 h"), g.minutes) { m.choose(g.copy(minutes = it)) }; Spacer(Modifier.height(6.dp)) }
    val open = if (s.open.on) (seen(s, t).sumOf { it.last - it.first } / 60000).toInt() else Int.MAX_VALUE
    val rows = buildList {
        if (open < g.minutes && !solar) add("Time in view" to "${fmtHours(open / 60.0)}, less than the time you planned")
        g.smart?.let { sm -> filterFor(t, sm)?.let { add("Filter" to "${it.name}. ${it.note}.") } }
        if (solar) add("Method" to if (t.kind == Kind.MOON) "Very short exposures, stacked. Lower the gain until the bright limb keeps its detail." else "Record a short video and stack the sharpest frames.")
        else {
            val e = if (sub < 5) fmt(sub, 1) else fmt(sub)
            add("Exposures" to "${max(1, (min(g.minutes, open) * 60 / sub).toInt())} × $e s" + if (g.smart != null && g.mount == Mount.EQ) " in EQ mode" else "")
            if (g.mount == Mount.GOTO || !g.mount.tracks) add("Exposure limit" to "$e s, set by $limit")
            val (w, h) = mosaic(t, g.field!!)
            add("Framing" to if (w * h > 1) "$w × $h mosaic with 15% overlap" else "Fits in one frame, filling ${(min(1.0, (t.a ?: 1.0) / 60 / g.field!!.w) * 100).roundToInt()}% of its width")
        }
        at.verdict.detail.filter { it.first in setOf("Signal to noise", "Disk on sensor", "Finest detail") }.forEach(::add)
    }
    rows.forEachIndexed { i, (a, b) -> if (i > 0) Rule(); Fact(a, b) }
}
@Composable
private fun Look(s: Session, r: Ranked) {
    val at = r.best ?: return
    Heading("How to see it", Modifier.padding(top = 18.dp))
    (at.verdict.detail + listOfNotNull(if (r.target.kind == Kind.DSO && s.gear.optic.kind != OpticKind.EYE) "Tip" to "Give your eyes 20 minutes in the dark, and look slightly to the side of it." else null)).forEachIndexed { i, (a, b) -> if (i > 0) Rule(); Fact(a, b) }
}

private fun facts(m: AstraModel, t: Target, r: Ranked, snap: Snapshot) = buildList {
    add("Now" to place(r.now.alt, r.now.az).replaceFirstChar { it.uppercase() } + if (r.now.alt > 0 && !m.open.sees(r.now.alt, r.now.az)) ", outside your view" else "")
    magnitude(t.mag)?.let { add("Magnitude" to it) }
    if (t.a != null) add("Size" to if (t.b != null && t.b != t.a) "${fmtSize(t.a)} × ${fmtSize(t.b)}" else fmtSize(t.a))
    if (t.kind == Kind.DSO && t.mag != null && t.a != null) add("Surface brightness" to "${fmt(surfaceBrightness(t), 1)} mag/arcsec²")
    t.body?.let { b ->
        val x = if (b == Body.Moon) snap.moon else snap.planets.first { it.body == b }
        add("Distance" to if (b == Body.Moon) "%,d km".format(java.util.Locale.US, (x.distAU * Ephemeris.KM_PER_AU).roundToInt()) else "${fmt(x.distAU, 2)} AU")
    }
    t.star?.let { x -> x.dist?.let { add("Distance" to "${fmt(it * 3.2616)} light-years") }; x.spectral?.let { add("Spectral type" to it) } }
    add("Right ascension" to fmtRa(t.ra)); add("Declination" to fmtDec(t.dec))
}

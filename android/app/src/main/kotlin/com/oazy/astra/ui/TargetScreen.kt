package com.oazy.astra.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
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
        val snap = remember(s, m.moment / 60000) { s.snapshot(m.moment) }
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState())) {
            Preview(m, s, t, snap)
            Column(Modifier.padding(horizontal = 20.dp).padding(top = 18.dp, bottom = 24.dp)) {
                T(t.name, Type.title)
                T(if (t.kind == Kind.MOON) moonPhaseName(s.night.moonPhase) else listOfNotNull(typeName(t), t.con?.let { m.catalog?.constellations?.get(it)?.name }?.let { "in $it" }, t.alias.ifEmpty { null }).joinToString(" · "), Type.small, palette.ink3, Modifier.padding(top = 4.dp))

                val b = r.best; val v = b?.verdict
                T(when {
                    v == null -> if (s.open.on) "Not in your view" else "Not up tonight"
                    v.minutes != null -> "${v.label} to shoot"
                    t.kind == Kind.MOON -> "Easy, just a snapshot"
                    s.gear.isImaging && t.kind == Kind.PLANET -> if (v.notes.any { it.startsWith("Small") }) "Easy, but tiny" else "Easy"
                    else -> when (v.effort) { Effort.EASY -> "Easy to see"; Effort.MEDIUM -> "Visible"; Effort.HARD -> "Hard to see"; else -> v.label }
                }, Type.heading, effortColor(v?.effort ?: Effort.OUT_OF_REACH), Modifier.padding(top = 18.dp))
                if (b != null) {
                    T("Best at ${clock.time(b.t)}, ${place(b.alt, b.az)}." + if ((b.cloud ?: 0.0) > 0.5) " Clouds are likely then." else "", Type.body, palette.ink2, Modifier.padding(top = 4.dp))
                } else T(if (s.open.on) "It doesn't cross the sky you marked as your view this night." else "It stays too low to see from here this night.", Type.body, palette.ink2, Modifier.padding(top = 4.dp))

                if (s.open.on && b != null) seen(s, t).takeIf { it.isNotEmpty() }?.let { v -> T("In your view ${v.joinToString(" and ") { "from ${clock.range(it)}" }}.", Type.body, palette.ink2, Modifier.padding(top = 4.dp)) }
                HeightCard(m, s, r)
                if (t.kind != Kind.STAR && r.best?.verdict?.score != 0) if (s.gear.isImaging) Shoot(s, r) else Look(s, r)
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

/** What the gear sees: the target at its true size in the sensor's or eyepiece's field, and a close look when that is tiny */
@Composable
private fun Preview(m: AstraModel, s: Session, t: Target, snap: Snapshot) = Box(Modifier.fillMaxWidth().aspectRatio(1.05f).background(Color.Black)) {
    val g = s.gear; val f = remember(t.key, t.diam, g) { framing(t, g) }
    var photo by remember(t.key) { mutableStateOf(false) }
    FramedPicture(m.net, m.catalog, t, snap, g, 720, Modifier.fillMaxWidth().aspectRatio(1f)) { photo = it }
    val field = when { f.w == null -> "${fmtSize(f.fov * 60)} across"; f.circle -> "What you see, ${fmtSize(f.w * 60)} across"; else -> "One ${g.name} frame, ${fmt(f.w, 1)}° × ${fmt(f.h!!, 1)}°" }
    val caption = field + if (photo && t.body == null) ". Photo: DSS2" else ""
    Box(Modifier.fillMaxWidth().height(110.dp).background(Brush.verticalGradient(listOf(Color.Black.copy(alpha = 0.7f), Color.Transparent))))
    Box(Modifier.align(Alignment.BottomCenter).fillMaxWidth().height(70.dp).background(Brush.verticalGradient(listOf(Color.Transparent, Color.Black))))
    val small = f.size > 0 && f.size / f.fov < 0.09
    T(caption, Type.label, palette.ink2, Modifier.align(Alignment.BottomStart).padding(start = 20.dp, end = if (small) 96.dp else 20.dp), lines = 1)
    if (small) Row(Modifier.align(Alignment.BottomEnd).padding(end = 16.dp), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) {
        T("Close-up", Type.label, palette.ink3, lines = 1)
        CloseUp(m.net, m.catalog, t, snap, Modifier.size(74.dp).clip(CircleShape).border(1.dp, palette.ink.copy(alpha = 0.35f), CircleShape))
    }
    RoundButton(Icons.Back, "Back", Modifier.statusBarsPadding().padding(8.dp), glass = true) { m.opened = null }
}

@Composable
private fun HeightCard(m: AstraModel, s: Session, r: Ranked) {
    val n = s.night; val path = remember(s, r.key) { s.path(r.target) }; val alts = remember(path) { DoubleArray(path.size) { path[it].alt } }
    val now = m.now.takeIf { m.date == m.today && it in n.span() }
    Panel(Modifier.fillMaxWidth().padding(top = 18.dp), padding = 14.dp) {
        T("Height through the night", Type.small, palette.ink3, Modifier.padding(horizontal = 4.dp))
        Spacer(Modifier.height(10.dp))
        NightChart(n, m.weather, now, altitudes = alts, visible = if (s.open.on) { i -> s.open.sees(path[i].alt, path[i].az) } else null, best = r.best?.t, label = "Height of ${r.target.name} through the night")
        Row(Modifier.padding(start = 4.dp, top = 8.dp), Arrangement.spacedBy(16.dp)) {
            if (r.best != null) Key(palette.good, "Best time")
            if (now != null) Key(palette.sun, "Now")
            Key(palette.ink4, "Moon")
        }
    }
}

@Composable
private fun Shoot(s: Session, r: Ranked) {
    val g = s.gear; val t = r.target; val at = r.best ?: return
    val (sub, _) = g.maxSub(s.site.lat, at.alt, at.az); val need = at.verdict.minutes
    Heading("How to shoot it", Modifier.padding(top = 18.dp))
    val open = if (s.open.on) (seen(s, t).sumOf { it.last - it.first } / 60000).toInt() else Int.MAX_VALUE
    val rows = buildList {
        g.smart?.let { sm -> filterFor(t, sm)?.let { add("Filter" to it.name) } }
        if (need == null) add("Method" to if (t.kind == Kind.MOON) "Very short exposures" else "A short video, stacked")
        else {
            val total = min(need, LONGEST)
            add("Exposures" to "${max(1, (total * 60 / sub).toInt())} × ${if (sub < 5) fmt(sub, 1) else fmt(sub)} s" + if (g.smart != null && g.mount == Mount.EQ) " in EQ mode" else "")
            val b = bortle(s.sqm); val dark = at.verdict.darkMinutes
            add("Light pollution" to "Bortle $b" + if (dark != null && dark < need) ". Only ${fmtMinutes(dark)} in a dark sky" else "")
            if (open < total) add("In your view for" to "${fmtMinutes(open)}, so spread it over several nights")
            val (w, h) = mosaic(t, g.field!!)
            if (w * h > 1) add("Framing" to "$w × $h mosaic")
        }
    }
    rows.forEachIndexed { i, (a, b) -> if (i > 0) Rule(); Fact(a, b) }
}
@Composable
private fun Look(s: Session, r: Ranked) {
    val at = r.best ?: return
    Heading("How to see it", Modifier.padding(top = 18.dp))
    (at.verdict.detail.filter { it.first == "Best view" }.map { "Eyepiece" to it.second } + listOfNotNull(if (r.target.kind == Kind.DSO && s.gear.optic.kind != OpticKind.EYE) "Tip" to "Give your eyes 20 minutes in the dark, and look slightly to the side of it." else null)).forEachIndexed { i, (a, b) -> if (i > 0) Rule(); Fact(a, b) }
}

private fun facts(m: AstraModel, t: Target, r: Ranked, snap: Snapshot) = buildList {
    if (m.date == m.today) add("Right now" to place(r.now.alt, r.now.az).replaceFirstChar { it.uppercase() } + if (r.now.alt > 0 && !m.open.sees(r.now.alt, r.now.az)) ", outside your view" else "")
    val b = if (t.body == Body.Moon) snap.moon else snap.planets.firstOrNull { it.body == t.body }
    if (b != null) add("Distance" to (if (b.body == Body.Moon) "%,d km".format(java.util.Locale.US, (b.distAU * Ephemeris.KM_PER_AU).roundToInt()) else "${fmt(b.distAU, 2)} AU") + ", ${fmtLightTime(b.distAU)}")
    else Distances.of(t)?.let { add("Distance" to fmtDistance(it)) }
    magnitude(t.mag)?.let { add("Magnitude" to it) }
    if (t.a != null) add("Size" to if (t.b != null && t.b != t.a) "${fmtSize(t.a)} × ${fmtSize(t.b)}" else fmtSize(t.a))
}

package com.oazy.astra.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.clickable
import com.oazy.astra.AstraModel
import com.oazy.astra.core.*
import com.oazy.astra.core.Target
import com.oazy.astra.data.Store
import kotlin.math.max
import kotlin.math.min

private enum class Part(val title: String) { CHOOSE("Choose your gear"), CUSTOM("Build your own"), SPECS("Specifications"), OPTIC("Telescope or lens"), CAMERA("Camera"), MOUNT("Mount"), BARLOW("Barlow or reducer") }

@Composable
fun GearScreen(m: AstraModel) {
    val g = m.gear; var part by remember { mutableStateOf<Part?>(null) }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).statusBarsPadding().padding(horizontal = 16.dp).padding(top = 14.dp, bottom = 24.dp)) {
        T(g.name, Type.title, modifier = Modifier.padding(horizontal = 4.dp))
        T(GEAR_PRESETS.find { it.id == g.presetId }?.note ?: "Your own setup", Type.small, palette.ink3, Modifier.padding(horizontal = 4.dp, vertical = 4.dp))
        Panel(Modifier.fillMaxWidth().padding(top = 10.dp), padding = 16.dp) {
            FieldDiagram(g)
            Spacer(Modifier.height(14.dp))
            Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(8.dp)) { numbers(g).forEach { (a, b) -> Column(Modifier.weight(1f)) { T(b, Type.name, lines = 1); T(a, Type.label, palette.ink3, lines = 1) } } }
        }
        if (g.smart != null && (g.mount == Mount.EQ || g.mount == Mount.GOTO)) Segments(listOf(Mount.EQ to "EQ mode", Mount.GOTO to "Alt-az mode"), g.mount, Modifier.padding(top = 12.dp)) { m.choose(g.copy(mount = it)) }
        Panel(Modifier.fillMaxWidth().padding(top = 12.dp), padding = 0.dp) {
            Pick("Change gear", g.name) { part = Part.CHOOSE }
            Rule(Modifier.padding(start = 18.dp)); Pick("Build your own", "Telescope, camera and mount") { part = Part.CUSTOM }
            if (g.smart != null) { Rule(Modifier.padding(start = 18.dp)); Pick("Specifications", "Filters, sensor and tracking") { part = Part.SPECS } }
        }
    }
    part?.let { p ->
        fun set(n: Gear) { m.choose(n.copy(presetId = null)); part = Part.CUSTOM }
        val piece = p in setOf(Part.OPTIC, Part.CAMERA, Part.MOUNT, Part.BARLOW)
        Sheet(p.title, { part = if (piece) Part.CUSTOM else null }) {
            if (p == Part.CUSTOM) {
                Pick("Telescope or lens", g.optic.name) { part = Part.OPTIC }
                Rule(Modifier.padding(start = 18.dp)); Pick("Camera", g.camera?.takeIf { g.imaging }?.name ?: "None, observing by eye") { part = Part.CAMERA }
                Rule(Modifier.padding(start = 18.dp)); Pick("Mount", g.mount.label) { part = Part.MOUNT }
                if (g.optic.kind == OpticKind.TELESCOPE) { Rule(Modifier.padding(start = 18.dp)); Pick("Barlow or reducer", barlow(g.barlow)) { part = Part.BARLOW } }
            }
            if (p == Part.OPTIC) Custom(g) { set(g.copy(optic = it)) }
            LazyColumn(Modifier.heightIn(max = 520.dp)) {
                when (p) {
                    Part.CHOOSE -> items(GEAR_PRESETS) { Choice(it.name, it.note, it.id == g.presetId) { m.choose(it.gear); part = null } }
                    Part.SPECS -> g.smart?.let { x -> items(x.filters.map { it.name + " filter" to it.note } + x.facts) { (a, b) -> Fact(a, b, Modifier.padding(horizontal = 20.dp)) } }
                    Part.CUSTOM -> {}
                    Part.OPTIC -> items(OPTICS) { Choice(it.name, it.design.ifEmpty { null }, it.id == g.optic.id) { set(g.copy(optic = it, camera = g.camera.takeIf { _ -> it.kind != OpticKind.BINOCULAR }, imaging = g.imaging && it.kind != OpticKind.BINOCULAR, barlow = 1.0)) } }
                    Part.CAMERA -> { item { Choice("None", "Observing by eye", !g.isImaging) { set(g.copy(camera = null, imaging = false)) } }; items(CAMERAS) { Choice(it.name, "${it.w} × ${it.h}, ${fmt(it.px, 2)} µm pixels", g.isImaging && it.id == g.camera?.id) { set(g.copy(camera = it, imaging = true)) } } }
                    Part.MOUNT -> items(Mount.entries) { Choice(it.label, null, it == g.mount) { set(g.copy(mount = it)) } }
                    Part.BARLOW -> items(listOf(0.63, 0.8, 1.0, 2.0, 3.0)) { Choice(barlow(it), null, it == g.barlow) { set(g.copy(barlow = it)) } }
                }
            }
        }
    }
}
private fun barlow(x: Double) = when { x == 1.0 -> "None"; x < 1 -> "${fmt(x, 2)}× reducer"; else -> "${fmt(x)}× Barlow" }

@Composable
private fun Pick(title: String, value: String, onClick: () -> Unit) = Row(Modifier.fillMaxWidth().clickable(role = Role.Button, onClick = onClick).heightIn(min = 60.dp).padding(start = 18.dp, end = 14.dp, top = 10.dp, bottom = 10.dp), verticalAlignment = Alignment.CenterVertically) {
    Column(Modifier.weight(1f)) { T(title, Type.small, palette.ink3); T(value, Type.strong, lines = 1) }
    Glyph(Icons.Next, null, size = 18.dp, tint = palette.ink3)
}

/** Any telescope, from its aperture and focal length */
@Composable
private fun Custom(g: Gear, onSet: (Optic) -> Unit) {
    val mine = g.optic.id == Store.CUSTOM
    var a by remember { mutableStateOf(if (mine) fmt(g.optic.aperture) else "") }; var f by remember { mutableStateOf(if (mine) fmt(g.optic.focal) else "") }
    val av = a.toDoubleOrNull(); val fv = f.toDoubleOrNull(); val ok = av != null && fv != null && av in 20.0..1000.0 && fv in 50.0..10000.0
    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) {
        Field(a, "Aperture", Modifier.weight(1f), keyboard = KeyboardType.Number, clear = false) { a = it.filter { c -> c.isDigit() }.take(4) }
        Field(f, "Focal", Modifier.weight(1f), keyboard = KeyboardType.Number, clear = false) { f = it.filter { c -> c.isDigit() }.take(5) }
        SolidButton("Use", quiet = !ok, enabled = ok) { onSet(Store.customOptic(av!!, fv!!)) }
    }
    T("Type your telescope's aperture and focal length in mm, or pick one below.", Type.label, palette.ink3, Modifier.padding(horizontal = 20.dp, vertical = 4.dp))
}

private fun numbers(g: Gear): List<Pair<String, String>> = buildList {
    if (g.optic.kind == OpticKind.EYE && !g.isImaging) { add("Magnification" to "1×"); add("Pupil" to "7 mm"); add("Sees detail of" to "1'"); return@buildList }
    add("Aperture" to "${fmt(g.optic.aperture)} mm")
    if (g.isImaging) { add("Focal ratio" to "f/${fmt(g.fRatio, 1)}"); add("Per pixel" to "${fmt(g.field!!.scale, 2)}\"") }
    else {
        val m = g.magnifications; add("Magnification" to if (m.size > 1) "${fmt(m.first().mag)}–${fmt(m.last().mag)}×" else "${fmt(m[0].mag)}×"); add("Widest field" to "${fmt(m[0].tfov, 1)}°")
    }
}

/** The field of view to scale, beside things everyone knows the size of */
@Composable
private fun FieldDiagram(g: Gear) {
    val p = palette; val measure = rememberTextMeasurer(); val f = g.field.takeIf { g.isImaging }; val tf = g.magnifications.first().tfov
    val w = f?.w ?: tf; val h = f?.h ?: tf
    Canvas(Modifier.fillMaxWidth().height(if (f != null) 190.dp else 210.dp)) {
        val px = min(size.width / max(w * 1.04, 0.62), size.height / max(h * 1.04, 0.62)).toFloat(); val c = center
        val fw = (w * px).toFloat(); val fh = (h * px).toFloat()
        // Andromeda and the Moon, where they fit
        if (w > 1.2) {
            val a = 3.0f * px / 2; val b = 1.0f * px / 2; val x = c.x - fw * 0.06f
            rotate(-24f, Offset(x, c.y)) { drawOval(Brush.radialGradient(0f to p.sun.copy(alpha = 0.75f), 0.12f to p.sun.copy(alpha = 0.32f), 0.7f to p.sun.copy(alpha = 0.12f), 1f to p.sun.copy(alpha = 0f), center = Offset(x, c.y), radius = a), Offset(x - a, c.y - b), Size(a * 2, b * 2)) }
        }
        val r = 0.26f * px; val moon = if (w > 1.2) Offset(c.x + fw / 2 - r * 1.7f, c.y - fh / 2 + r * 1.7f).let { if (w > 12) Offset(c.x + fw * 0.2f, c.y - fh * 0.25f) else it } else c
        drawCircle(p.moon.copy(alpha = 0.9f), max(r, 1.5.dp.toPx()), moon)
        if (f != null) drawRoundRect(p.ink, Offset(c.x - fw / 2, c.y - fh / 2), Size(fw, fh), CornerRadius(5.dp.toPx()), Stroke(1.5.dp.toPx())) else drawCircle(p.ink, fw / 2, c, style = Stroke(1.5.dp.toPx()))
        val text = if (f != null) "${fmt(w, if (w < 1) 2 else 1)}° × ${fmt(h, if (h < 1) 2 else 1)}°" else if (w >= 90) "The whole sky" else "${fmt(w, 1)}°"
        val l = measure.measure(text, Type.label.copy(color = p.ink)); val at = Offset(c.x - l.size.width / 2, c.y + fh / 2 - l.size.height - 8.dp.toPx())
        drawRoundRect(p.card.copy(alpha = 0.75f), at - Offset(6.dp.toPx(), 2.dp.toPx()), Size(l.size.width + 12.dp.toPx(), l.size.height + 4.dp.toPx()), CornerRadius(8.dp.toPx())); drawText(l, topLeft = at)
    }
    T(if (w > 1.2) "Field of view to scale, with the Andromeda Galaxy and the Moon" else "Field of view to scale, over the Moon", Type.label, p.ink3, Modifier.padding(top = 8.dp))
}

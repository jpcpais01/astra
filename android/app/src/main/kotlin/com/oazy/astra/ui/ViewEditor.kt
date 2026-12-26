// Marks out the part of the sky that can be seen from the spot: several areas side by side, each with its own heights.
package com.oazy.astra.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.drag
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.dp
import com.oazy.astra.AstraModel
import com.oazy.astra.core.*
import kotlin.math.abs

private enum class Edge(val label: String) { LEFT("Left"), RIGHT("Right"), BOTTOM("Bottom"), TOP("Top") }
private fun OpenSky.set(i: Int, e: Edge, to: AltAz) = when (e) {
    Edge.LEFT -> turn(i, true, to.az); Edge.RIGHT -> turn(i, false, to.az); Edge.BOTTOM -> raise(i, true, to.alt); Edge.TOP -> raise(i, false, to.alt)
}
private fun Opening.middle() = wrap360(from + width / 2)
private fun Opening.at(e: Edge) = when (e) {
    Edge.LEFT -> AltAz((low + high) / 2, from); Edge.RIGHT -> AltAz((low + high) / 2, to); Edge.BOTTOM -> AltAz(low, middle()); Edge.TOP -> AltAz(high, middle())
}

/** The panel under the live sky. [aim] is where the ring in the middle of the sky points. */
@Composable
fun ViewEditor(m: AstraModel, aim: AltAz?, modifier: Modifier, onDone: () -> Unit) {
    var index by remember { mutableIntStateOf(0) }
    val o = m.open; val i = index.coerceIn(0, o.areas.lastIndex); val a = o.areas[i]
    fun look(to: AltAz) { if (!m.sky.follow) m.sky.aim(AltAz(clamp(to.alt, 5.0, 80.0), to.az)) }
    Column(modifier.fillMaxWidth().background(androidx.compose.ui.graphics.Color.Black).padding(horizontal = 16.dp).padding(top = 6.dp, bottom = 10.dp)) {
        Rule()
        Row(Modifier.fillMaxWidth().padding(top = 10.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                T("My view", Type.heading, lines = 1)
                T("Drag an edge, or aim the ring at it and tap its button.", Type.small, palette.ink3)
            }
            SolidButton("Done", onClick = onDone)
        }
        Panorama(m, i, aim, Modifier.padding(top = 10.dp), onSelect = { index = it }, onLook = ::look)
        // the four edges of the chosen area; a tap sets one to where the ring points
        Row(Modifier.fillMaxWidth().padding(top = 8.dp), Arrangement.spacedBy(6.dp)) {
            for (e in Edge.entries) {
                val v = a.at(e)
                val text = if (e == Edge.LEFT || e == Edge.RIGHT) "${fmt(v.az)}° ${azName(v.az)}" else "${fmt(v.alt)}°"
                Column(
                    Modifier.weight(1f).clip(RoundedCornerShape(14.dp)).background(palette.raised).clickable(aim != null, "Set to where the ring points", Role.Button) { aim?.let { m.shape(o.set(i, e, it)); m.keepView() } }.heightIn(min = 50.dp).padding(vertical = 6.dp),
                    Arrangement.Center, Alignment.CenterHorizontally,
                ) { T(e.label, Type.label, palette.ink3, lines = 1); T(text, Type.small, lines = 1) }
            }
        }
        Row(Modifier.fillMaxWidth().padding(top = 8.dp), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) {
            Row(Modifier.weight(1f).clip(Pill).background(palette.card).border(1.dp, palette.line, Pill).padding(3.dp)) {
                for (k in o.areas.indices) Box(
                    Modifier.weight(1f).heightIn(min = 44.dp).clip(Pill).background(if (k == i) palette.raised else palette.card).selectable(k == i, role = Role.RadioButton) { index = k; look(AltAz((o.areas[k].low + o.areas[k].high) / 2, o.areas[k].middle())) }.semantics { contentDescription = "Area ${k + 1}" },
                    contentAlignment = Alignment.Center,
                ) { T(if (o.areas.size == 1) "Area 1" else "${k + 1}", Type.small, if (k == i) palette.ink else palette.ink3, lines = 1) }
            }
            if (o.areas.size > 1) RoundButton(Icons.Remove, "Remove this area", glass = true) { m.shape(o.without(i)); m.keepView(); index = (i - 1).coerceAtLeast(0) }
            if (o.areas.size < OpenSky.MAX) {
                val add = { val n = o.extended(i); if (n.areas.size > o.areas.size) { m.shape(n); m.keepView(); index = n.areas.lastIndex; look(n.areas.last().let { AltAz((it.low + it.high) / 2, it.middle()) }) } }
                if (o.areas.size == 1) SolidButton("Add area", icon = Icons.Add, quiet = true, onClick = add) else RoundButton(Icons.Add, "Add an area next to this one", glass = true, onClick = add)
            }
        }
    }
}

/** The whole horizon unrolled, with the open sky lit */
@Composable
private fun Panorama(m: AstraModel, index: Int, aim: AltAz?, modifier: Modifier, onSelect: (Int) -> Unit, onLook: (AltAz) -> Unit) {
    val p = palette; val measure = rememberTextMeasurer(); val o = m.open
    // the side where the planets pass sits in the middle
    val start = if ((m.site?.lat ?: 0.0) < 0) 180.0 else 0.0
    val i by rememberUpdatedState(index); val select by rememberUpdatedState(onSelect); val look by rememberUpdatedState(onLook)
    Canvas(modifier.fillMaxWidth().height(118.dp).semantics { contentDescription = "Your view all around, ${o.areas.size} areas. Drag an edge to move it." }.pointerInput(start) {
        val h = size.height - 20.dp.toPx(); val w = size.width.toFloat()
        fun x(az: Double) = (wrap360(az - start) / 360 * w).toFloat()
        fun y(alt: Double) = (h * (1 - alt / 90)).toFloat()
        fun point(q: Offset) = AltAz(clamp((1 - q.y / h) * 90.0, 0.0, 90.0), wrap360(start + (q.x / w).coerceIn(0f, 0.9999f) * 360.0))
        awaitEachGesture {
            val down = awaitFirstDown(); down.consume()
            val at = down.position; val a = m.open.areas[i]; val here = point(at)
            // the nearest edge of the chosen area, if the finger is on one
            val r = 24.dp.toPx(); val inside = at.y > y(a.high) - r / 2 && at.y < y(a.low) + r / 2
            fun side(az: Double) = abs(x(az) - at.x).let { minOf(it, w - it) }
            val edge = listOf(
                Edge.LEFT to if (inside) side(a.from) else 1e9f, Edge.RIGHT to if (inside) side(a.to) else 1e9f,
                Edge.BOTTOM to if (a.covers(here.az)) abs(y(a.low) - at.y) else 1e9f, Edge.TOP to if (a.covers(here.az)) abs(y(a.high) - at.y) else 1e9f,
            ).minBy { it.second }.takeIf { it.second < r }?.first
            if (edge == null) {
                m.open.areas.indexOfFirst { it.covers(here.az) && here.alt in it.low..it.high }.takeIf { it >= 0 && !(a.covers(here.az) && here.alt in a.low..a.high) }?.let { select(it) }
                look(here); drag(down.id) { it.consume(); look(point(it.position)) }
            } else {
                // keeps the finger's distance from the edge, so it doesn't jump on touch
                val dAz = wrap180(a.at(edge).az - here.az); val dAlt = a.at(edge).alt - here.alt
                drag(down.id) {
                    it.consume(); val q = point(it.position)
                    val to = AltAz(clamp(Math.round(q.alt + dAlt).toDouble(), 0.0, 90.0), Math.round(wrap360(q.az + dAz)).toDouble())
                    m.shape(m.open.set(i, edge, to)); look(m.open.areas[i].at(edge).let { e -> if (edge == Edge.LEFT || edge == Edge.RIGHT) e else AltAz(e.alt, here.az) })
                }
                m.keepView()
            }
        }
    }) {
        val h = size.height - 20.dp.toPx(); val w = size.width; val one = w / 360
        fun x(az: Double) = (wrap360(az - start) / 360 * w).toFloat()
        fun y(alt: Double) = (h * (1 - alt / 90)).toFloat()
        val frame = Path().apply { addRoundRect(RoundRect(Rect(0f, 0f, w, h), CornerRadius(12.dp.toPx()))) }
        clipPath(frame) {
            drawRect(p.card, size = Size(w, h))
            for (alt in listOf(30.0, 60.0)) drawLine(p.line, Offset(0f, y(alt)), Offset(w, y(alt)), 1.dp.toPx())
            var d = 0
            while (d < 360) {
                fun at(k: Int) = (start.toInt() + k) % 360
                var e = d; while (e < 360 && o.lows[at(e)] == o.lows[at(d)] && o.highs[at(e)] == o.highs[at(d)]) e++
                val lo = o.lows[at(d)]; val hi = o.highs[at(d)]
                if (hi > lo) drawRect(p.twilight, Offset(d * one, y(hi.toDouble())), Size((e - d) * one, y(lo.toDouble()) - y(hi.toDouble())))
                d = e
            }
            val a = o.areas[index]; val l = x(a.from); val wide = (a.width * one).toFloat(); val s = 1.6.dp.toPx()
            // drawn twice when it runs over the ends of the strip
            for (left in listOf(l, l - w)) {
                val t = y(a.high) + s / 2; val b = y(a.low) - s / 2
                drawRoundRect(p.ink, Offset(left, t), Size(wide, b - t), CornerRadius(4.dp.toPx()), Stroke(s))
                val grip = 18.dp.toPx(); val g = 5.dp.toPx(); val c = CornerRadius(g)
                if (a.width < 360) for (gx in listOf(left, left + wide)) drawRoundRect(p.ink, Offset(gx - g / 2, (t + b) / 2 - grip / 2), Size(g, grip), c)
                for (gy in listOf(t, b)) drawRoundRect(p.ink, Offset(left + wide / 2 - grip / 2, gy - g / 2), Size(grip, g), c)
            }
            if (aim != null && aim.alt > -2) drawCircle(p.sun, 4.dp.toPx(), Offset(x(aim.az), y(clamp(aim.alt, 0.0, 90.0))), style = Stroke(1.6.dp.toPx()))
        }
        drawPath(frame, p.line, style = Stroke(1.dp.toPx()))
        for ((k, n) in listOf("N", "NE", "E", "SE", "S", "SW", "W", "NW").withIndex()) {
            val t = measure.measure(n, Type.label.copy(color = if (n.length == 1) p.ink2 else p.ink4))
            drawText(t, topLeft = Offset((x(k * 45.0) - t.size.width / 2f).coerceIn(0f, w - t.size.width), h + 4.dp.toPx()))
        }
    }
}

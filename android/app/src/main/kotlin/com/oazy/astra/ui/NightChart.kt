package com.oazy.astra.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.awaitHorizontalTouchSlopOrCancellation
import androidx.compose.foundation.gestures.horizontalDrag
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.oazy.astra.core.*
import com.oazy.astra.core.Target

/** The part of the night worth showing: a little before sunset to a little after sunrise */
fun Night.span(): LongRange {
    val a = sunset ?: start; val b = sunrise ?: end
    return if (b - a < 4 * HOUR) middle - 5 * HOUR..middle + 5 * HOUR else maxOf(start, a - 45 * 60000L)..minOf(end, b + 45 * 60000L)
}

/** Sky colour through the night, from daylight to full darkness */
fun nightBrush(n: Night, p: Palette, width: Float): Brush {
    val s = n.span(); val inside = n.samples.filter { it.t in s }
    return Brush.horizontalGradient(inside.map { x ->
        val k = clamp((x.sunAlt + 18) / 17, 0.0, 1.0).toFloat()
        ((x.t - s.first).toFloat() / (s.last - s.first)) to lerp(p.card, p.twilight, k)
    }.toTypedArray().let { if (it.size < 2) arrayOf(0f to p.card, 1f to p.card) else it }, startX = 0f, endX = width)
}
private fun Brush.Companion.horizontalGradient(stops: Array<Pair<Float, Color>>, startX: Float, endX: Float) = horizontalGradient(*stops, startX = startX, endX = endX)

/** Drag sideways anywhere on it to choose a time; vertical swipes still scroll the page */
fun Modifier.timeDrag(span: LongRange, onTime: (Long) -> Unit, onEnd: () -> Unit = {}): Modifier = pointerInput(span) {
    awaitEachGesture {
        fun at(x: Float) = span.first + ((span.last - span.first) * (x / size.width).coerceIn(0f, 1f)).toLong()
        val down = awaitFirstDown()
        var moved = false
        val slop = awaitHorizontalTouchSlopOrCancellation(down.id) { c, _ -> c.consume(); moved = true; onTime(at(c.position.x)) }
        if (slop != null) horizontalDrag(slop.id) { it.consume(); onTime(at(it.position.x)) }
        else if (!moved && currentEvent.changes.none { it.isConsumed } && currentEvent.changes.none { it.pressed }) onTime(at(down.position.x))
        onEnd()
    }
}

/** Clouds, the Moon and, on a target's page, its height through one night */
@Composable
fun NightChart(night: Night, weather: Weather?, now: Long, modifier: Modifier = Modifier, height: Dp = 150.dp, altitudes: DoubleArray? = null, /** whether each sample is in the open part of the sky */ visible: ((Int) -> Boolean)? = null, best: Long? = null, probe: Long? = null, label: String, onProbe: (Long?) -> Unit) {
    val p = palette; val clock = LocalClock.current; val measure = rememberTextMeasurer(); val haptic = LocalHapticFeedback.current
    val span = remember(night) { night.span() }
    val hours = remember(night, weather, clock) { generateSequence(clock.at(span.first).truncatedTo(java.time.temporal.ChronoUnit.HOURS).toInstant().toEpochMilli()) { it + HOUR }.takeWhile { it < span.last }.map { it to weather?.at(it + HOUR / 2)?.cloud }.toList() }
    var tick by remember { mutableLongStateOf(0L) }
    Canvas(modifier.fillMaxWidth().height(height).semantics { contentDescription = label }.timeDrag(span, { t -> if (t / HOUR != tick) { tick = t / HOUR; haptic.performHapticFeedback(HapticFeedbackType.SegmentTick) }; onProbe(t) })) {
        val foot = 20.dp.toPx(); val h = size.height - foot; val w = size.width
        fun x(t: Long) = (t - span.first).toFloat() / (span.last - span.first) * w
        fun y(alt: Double) = (h - 6.dp.toPx()) * (1 - clamp(alt, 0.0, 90.0).toFloat() / 90) + 6.dp.toPx()
        drawRoundRect(nightBrush(night, p, w), size = Size(w, h), cornerRadius = CornerRadius(12.dp.toPx()))
        // cloud cover hangs from the top, hour by hour
        for ((t, c) in hours) {
            if (c == null) continue
            val x0 = x(t).coerceIn(0f, w) + 1.dp.toPx(); val x1 = x(t + HOUR).coerceIn(0f, w) - 1.dp.toPx()
            if (x1 > x0 && c >= 3) drawRoundRect(p.cloud.copy(alpha = if (altitudes == null) 0.5f else 0.28f), Offset(x0, 0f), Size(x1 - x0, (h * c / 100).toFloat()), CornerRadius(3.dp.toPx()))
        }
        clipRect(0f, 0f, w, h) {
            curve(night, span, ::x, ::y, p.moon.copy(alpha = if (altitudes == null) 0.95f else 0.45f), if (altitudes == null) 1.8.dp.toPx() else 1.2.dp.toPx(), altitudes != null) { night.samples[it].moonAlt }
            if (altitudes != null) {
                if (visible != null) curve(night, span, ::x, ::y, p.ink4, 1.6.dp.toPx(), false) { altitudes[it] }
                curve(night, span, ::x, ::y, p.ink, 2.4.dp.toPx(), false, visible) { altitudes[it] }
            }
        }
        if (best != null && altitudes != null && best in span) {
            val i = ((best - night.start) / 600000f); val a = altitudes[i.toInt().coerceIn(0, altitudes.lastIndex)]
            drawCircle(p.card, 7.dp.toPx(), Offset(x(best), y(a))); drawCircle(p.grade(5), 4.5.dp.toPx(), Offset(x(best), y(a)))
        }
        // hour labels, as many as fit
        val step = when { span.last - span.first > 13 * HOUR -> 3; else -> 2 }
        var last = -1e9f
        for ((t, _) in hours) {
            if (clock.at(t).hour % step != 0 || t < span.first) continue
            val l = measure.measure(clock.hour(t), Type.label.copy(color = p.ink3)); val lx = x(t) - l.size.width / 2
            if (lx < 0 || lx + l.size.width > w || lx < last + 8.dp.toPx()) continue
            drawText(l, topLeft = Offset(lx, h + 4.dp.toPx())); last = lx + l.size.width
        }
        if (now in span) { val nx = x(now); drawLine(p.sun, Offset(nx, 0f), Offset(nx, h), 1.5.dp.toPx()); drawCircle(p.sun, 3.dp.toPx(), Offset(nx, h)) }
        if (probe != null && probe in span) drawLine(p.ink, Offset(x(probe), 0f), Offset(x(probe), h), 1.dp.toPx())
    }
}
private fun DrawScope.curve(n: Night, span: LongRange, x: (Long) -> Float, y: (Double) -> Float, c: Color, width: Float, dashed: Boolean, shown: ((Int) -> Boolean)? = null, alt: (Int) -> Double) {
    val path = Path(); var pen = false
    n.samples.forEachIndexed { i, s ->
        if (s.t < span.first - 600000 || s.t > span.last + 600000 || alt(i) < -2 || shown?.invoke(i) == false) { pen = false; return@forEachIndexed }
        val yy = y(alt(i)) + if (alt(i) < 0) 6f else 0f
        if (pen) path.lineTo(x(s.t), yy) else path.moveTo(x(s.t), yy); pen = true
    }
    drawPath(path, c, style = Stroke(width, cap = StrokeCap.Round, pathEffect = if (dashed) PathEffect.dashPathEffect(floatArrayOf(6f, 9f)) else null))
}

/** The Moon as it looks: lit fraction and side, north up */
@Composable
fun MoonIcon(phase: Double, size: Dp, modifier: Modifier = Modifier, south: Boolean = false) {
    val p = palette
    Canvas(modifier.size(size)) {
        val r = this.size.minDimension / 2; val c = center
        drawCircle(p.raised, r, c)
        val lit = Path(); val k = kotlin.math.cos(phase * D2R) // 1 new, -1 full
        val right = (phase < 180) != south
        val s = if (right) 1f else -1f
        for (i in 0..40) { val a = Math.PI * (i / 40.0 - 0.5); val px = c.x + s * r * kotlin.math.cos(a).toFloat(); val py = c.y + r * kotlin.math.sin(a).toFloat(); if (i == 0) lit.moveTo(px, py) else lit.lineTo(px, py) }
        for (i in 40 downTo 0) { val a = Math.PI * (i / 40.0 - 0.5); lit.lineTo(c.x + s * r * (k * kotlin.math.cos(a)).toFloat(), c.y + r * kotlin.math.sin(a).toFloat()) }
        lit.close(); drawPath(lit, p.moon)
    }
}

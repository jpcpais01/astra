// Pictures of targets: survey photographs, planets lit as they are now, and a drawn star field when offline.
package com.oazy.astra.ui

import android.content.res.AssetManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.util.LruCache
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.*
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import com.oazy.astra.core.*
import com.oazy.astra.core.Target
import com.oazy.astra.data.Net
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withContext
import kotlin.math.asin
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt

/** Under red light every picture turns red too */
private val RED = ColorFilter.colorMatrix(ColorMatrix(floatArrayOf(0.3f, 0.45f, 0.15f, 0f, 0f, 0.03f, 0.05f, 0.02f, 0f, 0f, 0.02f, 0.03f, 0.01f, 0f, 0f, 0f, 0f, 0f, 1f, 0f)))
@Composable private fun tint() = if (palette.night) RED else null

private object Memory {
    val images = object : LruCache<String, ImageBitmap>(24 * 1024) { override fun sizeOf(k: String, v: ImageBitmap) = v.width * v.height * 4 / 1024 }
    /** how much to brighten each photograph */
    val gains = java.util.concurrent.ConcurrentHashMap<String, Float>()
    /** be gentle with the survey's server */
    val gate = Semaphore(3)
}

/** Stars around a point as the catalogue has them: north up, east left */
fun DrawScope.starField(cat: Catalog, target: Target, fovDeg: Double, tint: ColorFilter?) {
    val c = target.vec; val east = V3(-sin(target.ra * D2R), cos(target.ra * D2R), 0.0); val north = c cross east
    val px = size.width / 2 / kotlin.math.tan(fovDeg * D2R / 2)
    val near = cos(fovDeg * D2R)
    val s = cat.stars; val limit = clamp(6.5 + 2.4 * kotlin.math.log10(40 / fovDeg), 6.5, 12.0)
    val small = clamp(size.width / 200.dp.toPx().toDouble(), 0.45, 1.0) // finer stars in a list
    for (i in 0 until s.brighterThan(limit)) {
        val v = s.vec(i); val z = v dot c
        if (z < near) continue
        val x = size.width / 2 - (v dot east) / z * px; val y = size.height / 2 - (v dot north) / z * px
        if (x < 0 || y < 0 || x > size.width || y > size.height) continue
        val r = ((0.5 + (limit - s.mag[i]) * 0.36) * small).dp.toPx(); val b = bvToRgb(s.ci[i].toDouble())
        val col = if (tint != null) Color(0.8f, 0.12f, 0.08f) else Color(b[0], b[1], b[2])
        drawCircle(Brush.radialGradient(listOf(col.copy(alpha = 0.35f), Color.Transparent), Offset(x.toFloat(), y.toFloat()), r * 3), r * 3, Offset(x.toFloat(), y.toFloat()))
        drawCircle(col, r, Offset(x.toFloat(), y.toFloat()))
    }
    val a = target.a ?: return
    val ra = (a / 60 / 2 * D2R * px).toFloat(); val rb = ((target.b ?: a) / 60 / 2 * D2R * px).toFloat()
    val glow = if (tint != null) Color(0.5f, 0.08f, 0.05f) else Color(0xFF9FB0D0)
    rotate(-(target.pa ?: 0.0).toFloat()) {
        val o = Offset(center.x - rb, center.y - ra); val z = Size(rb * 2, ra * 2)
        if (target.type !in setOf("open", "asterism", "double", "star") && ra > 0) drawOval(Brush.radialGradient(listOf(glow.copy(alpha = 0.35f), glow.copy(alpha = 0.04f)), center, ra), o, z)
        drawOval(glow.copy(alpha = 0.35f), o, z, style = Stroke(1.dp.toPx(), pathEffect = PathEffect.dashPathEffect(floatArrayOf(8f, 8f))))
    }
}

/** Star fields come out of the survey nearly black: lifts the dim ones, and leaves bright nebulae alone */
private fun gain(b: Bitmap): Float {
    val n = 48; val px = IntArray(n * n); val small = Bitmap.createScaledBitmap(b, n, n, true); small.getPixels(px, 0, n, 0, 0, n, n)
    val mean = px.sumOf { (it shr 16 and 255) + (it shr 8 and 255) + (it and 255) } / 765.0 / px.size
    return clamp(0.11 / max(mean, 0.001), 1.0, 2.4).toFloat()
}

/** A square photograph of a patch of sky from the DSS2 colour survey, over a drawn star field while it loads */
@Composable
fun SkyPicture(net: Net, catalog: Catalog?, target: Target, fovDeg: Double, pixels: Int, modifier: Modifier = Modifier, drawStars: Boolean = true, onLoaded: (Boolean) -> Unit = {}) {
    val url = remember(target.key, fovDeg, pixels) { Net.surveyUrl(target.ra, target.dec, fovDeg, pixels, pixels) }
    val image by produceState(Memory.images[url], url) {
        if (value == null || Memory.images[url] == null) {
            value = null
            value = Memory.gate.withPermit { net.image(url) }?.let { b -> withContext(Dispatchers.Default) { BitmapFactory.decodeByteArray(b, 0, b.size)?.also { Memory.gains[url] = gain(it) }?.asImageBitmap() } }?.also { Memory.images.put(url, it) }
        }
        onLoaded(value != null)
    }
    val fade by animateFloatAsState(if (image != null) 1f else 0f, label = "photo"); val red = tint()
    Box(modifier.background(Color.Black)) {
        if (drawStars && catalog != null && fade < 1f) Canvas(Modifier.fillMaxSize()) { starField(catalog, target, fovDeg, red) }
        Canvas(Modifier.fillMaxSize()) { image?.let { drawImage(it, dstSize = IntSize(size.width.toInt(), size.height.toInt()), alpha = fade, colorFilter = red ?: Memory.gains[url]?.takeIf { g -> g > 1.05f }?.let { g -> ColorFilter.colorMatrix(ColorMatrix().apply { setToScale(g, g, g, 1f) }) }) } }
    }
}

/** A planet or the Moon as a globe with its real phase, rendered once from the surface map */
@Composable
fun GlobePicture(body: Body, phaseAngle: Double, waxing: Boolean, pixels: Int, modifier: Modifier = Modifier) {
    val assets = LocalContext.current.assets; val red = tint()
    val key = "$body-${phaseAngle.toInt()}-$waxing-$pixels"
    val image by produceState(Memory.images[key], key) { if (Memory.images[key] == null) value = withContext(Dispatchers.Default) { globe(assets, body, phaseAngle, waxing, pixels).asImageBitmap() }.also { Memory.images.put(key, it) } }
    Canvas(modifier) { image?.let { val s = size.minDimension.toInt(); drawImage(it, dstOffset = IntOffset(((size.width - s) / 2).toInt(), ((size.height - s) / 2).toInt()), dstSize = IntSize(s, s), colorFilter = red) } }
}
private fun globe(assets: AssetManager, body: Body, phaseAngle: Double, waxing: Boolean, n: Int): Bitmap {
    val o = BitmapFactory.Options().apply { inScaled = false; inSampleSize = if (body == Body.Moon) (if (n > 300) 2 else 4) else 1 }
    val map = assets.open("tex/${if (body == Body.Moon) "moon_4k" else body.name.lowercase() + "_lo"}.webp").use { BitmapFactory.decodeStream(it, null, o)!! }
    val w = map.width; val h = map.height; val src = IntArray(w * h); map.getPixels(src, 0, w, 0, 0, w, h); map.recycle()
    val ringed = body == Body.Saturn
    val ring = if (ringed) assets.open("tex/saturn_ring.png").use { BitmapFactory.decodeStream(it)!! } else null
    val out = IntArray(n * n); val radius = if (ringed) n / 2.0 / 2.42 else n / 2.0 - 1
    val sx = sin(phaseAngle * D2R) * if (waxing) 1 else -1; val sz = cos(phaseAngle * D2R)
    val tilt = if (ringed) 0.32 else 0.0 // the rings' opening, for the picture
    for (y in 0 until n) for (x in 0 until n) {
        val px = (x + 0.5 - n / 2.0) / radius; val py = (n / 2.0 - y - 0.5) / radius
        val r = sqrt(px * px + py * py)
        var cr = 0.0; var cg = 0.0; var cb = 0.0; var ca = 0.0
        if (r < 1) {
            val pz = sqrt(1 - r * r); val lon = atan2(px, pz); val lat = asin(clamp(py, -1.0, 1.0))
            val c = src[((0.5 - lat / Math.PI) * h).toInt().coerceIn(0, h - 1) * w + ((0.5 + lon / (2 * Math.PI)) * w).toInt().coerceIn(0, w - 1)]
            val light = clamp(px * sx + pz * sz, 0.0, 1.0).pow(0.7) * (0.6 + 0.4 * pz) * 1.25 + 0.015
            ca = clamp((1 - r) * radius, 0.0, 1.0)
            cr = (c shr 16 and 255) * light; cg = (c shr 8 and 255) * light; cb = (c and 255) * light
        }
        if (ring != null) {
            val rr = sqrt(px * px + (py / tilt).pow(2)); val u = (rr - 74500 / 58232.0) / ((140220 - 74500) / 58232.0)
            if (u > 0 && u < 1 && (r >= 1 || py < 0)) {
                val c = ring.getPixel((u * (ring.width - 1)).toInt(), ring.height / 2); val a = (c ushr 24) / 255.0
                cr = cr * ca * (1 - a) + (c shr 16 and 255) * a * 0.9; cg = cg * ca * (1 - a) + (c shr 8 and 255) * a * 0.9; cb = cb * ca * (1 - a) + (c and 255) * a * 0.9
                ca = a + ca * (1 - a)
                if (ca > 0) { cr /= ca; cg /= ca; cb /= ca }
            }
        }
        out[y * n + x] = ((ca * 255).toInt() shl 24) or (cr.coerceIn(0.0, 255.0).toInt() shl 16) or (cg.coerceIn(0.0, 255.0).toInt() shl 8) or cb.coerceIn(0.0, 255.0).toInt()
    }
    ring?.recycle()
    return Bitmap.createBitmap(out, n, n, Bitmap.Config.ARGB_8888)
}

/** How a target sits in the gear's field, all of it in degrees of sky */
class Framing(/** longest side of the target */ val size: Double, /** sensor sides, or the eyepiece's circle twice; null for the naked eye */ val w: Double?, val h: Double?, val circle: Boolean, /** across the whole picture */ val fov: Double)

fun framing(t: Target, g: Gear): Framing {
    val size = if (t.body != null) (t.diam ?: 0.0) / 3600 * (if (t.body == Body.Saturn) 2.27 else 1.0) else if (t.kind == Kind.STAR) 0.0 else (t.a ?: 3.0) / 60
    val f = g.field
    if (g.isImaging && f != null) return Framing(size, f.w, f.h, false, max(max(f.w, f.h) * 1.1, size * 1.2))
    if (g.optic.kind == OpticKind.EYE) return Framing(size, null, null, true, if (t.kind == Kind.STAR || t.body != null) 20.0 else max(size * 2.2, 0.15))
    // the lowest power that holds the target, and the highest for a planet
    val v = (if (t.kind == Kind.PLANET) g.magnifications.last() else g.magnifications.lastOrNull { it.tfov > size * 1.2 } ?: g.magnifications.first()).tfov
    return Framing(size, v, v, true, max(v * 1.1, size * 1.2))
}

/** A target at its true size among the stars, with the gear's frame around it drawn to the same scale */
@Composable
fun FramedPicture(net: Net, catalog: Catalog?, target: Target, snapshot: Snapshot?, gear: Gear, pixels: Int, modifier: Modifier = Modifier, onLoaded: (Boolean) -> Unit = {}) {
    val f = remember(target.key, target.diam, gear) { framing(target, gear) }; val p = palette; val red = tint()
    Box(modifier.background(Color.Black).clipToBounds()) {
        if (target.body == null) SkyPicture(net, catalog, target, f.fov, pixels, Modifier.fillMaxSize(), onLoaded = onLoaded)
        else {
            // planets move, so the stars behind them are drawn, not photographed
            if (catalog != null) Canvas(Modifier.fillMaxSize()) { starField(catalog, target, f.fov, red) }
            val b = if (target.body == Body.Moon) snapshot?.moon else snapshot?.planets?.first { it.body == target.body }
            if (b != null) {
                val part = (f.size / f.fov).toFloat()
                // too small for its disc to show at this scale: a bright point, as the gear records it
                Canvas(Modifier.fillMaxSize()) { val r = max(size.minDimension * part / 2, 1.3.dp.toPx()); if (part < 0.03f) { drawCircle(Brush.radialGradient(listOf(p.sun.copy(alpha = 0.55f), Color.Transparent), center, r * 4), r * 4); drawCircle(if (red != null) p.ink else Color(0xFFFFF4E2), r) } }
                if (part >= 0.03f) GlobePicture(b.body, b.phaseAngle, isWaxing(b, snapshot!!), if (pixels > 300) 640 else 132, Modifier.align(Alignment.Center).fillMaxSize(part))
            }
        }
        if (f.w != null && f.h != null) Canvas(Modifier.fillMaxSize()) {
            val px = size.width / f.fov; val w = (f.w * px).toFloat(); val h = (f.h * px).toFloat(); val o = Offset(center.x - w / 2, center.y - h / 2)
            val line = Stroke(if (pixels > 300) 1.3.dp.toPx() else 1.dp.toPx()); val corner = CornerRadius(if (pixels > 300) 3.dp.toPx() else 1.5.dp.toPx())
            // what falls outside is dimmed
            val hole = Path().apply { if (f.circle) addOval(Rect(o, Size(w, h))) else addRoundRect(RoundRect(Rect(o, Size(w, h)), corner)) }
            clipPath(hole, ClipOp.Difference) { drawRect(Color.Black.copy(alpha = 0.5f)) }
            drawPath(hole, p.ink.copy(alpha = 0.85f), style = line)
        }
    }
}

/** A close look at something too small to make out at true scale */
@Composable
fun CloseUp(net: Net, catalog: Catalog?, target: Target, snapshot: Snapshot?, modifier: Modifier = Modifier) {
    val b = if (target.body == null) null else if (target.body == Body.Moon) snapshot?.moon else snapshot?.planets?.first { it.body == target.body }
    if (b != null) GlobePicture(b.body, b.phaseAngle, isWaxing(b, snapshot!!), 320, modifier.background(Color.Black).padding(10.dp))
    else SkyPicture(net, catalog, target, max((target.a ?: 3.0) / 60 * 1.7, 0.05), 320, modifier)
}

/** Whether the lit side is to the west of the disc, right in the northern hemisphere */
fun isWaxing(b: BodyState, s: Snapshot) = wrap360(b.ra - s.sun.ra) < 180

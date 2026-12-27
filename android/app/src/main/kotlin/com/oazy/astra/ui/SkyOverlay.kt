// Names, markers and the gear's frame, drawn over the GL sky, and the hit-testing that goes with them.
package com.oazy.astra.ui

import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.Shadow
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.TextMeasurer
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.unit.dp
import com.oazy.astra.core.*
import com.oazy.astra.core.Target
import com.oazy.astra.data.Layers
import com.oazy.astra.gl.DeepSkyGlow
import com.oazy.astra.gl.SkyScene
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.min

/** One thing on screen that can be named and tapped */
class Mark(val key: String, val x: Float, val y: Float, val radius: Float, val name: String, val kind: Kind, val weight: Double, val dso: Target? = null, val star: Boolean = false, val saved: Boolean = false)

object SkyOverlay {
    /** How notable a deep-sky object is, as a magnitude: the lower, the earlier it shows while zooming in */
    private fun prominence(t: Target) = (t.mag ?: 9.0) - when (t.tier) { 1 -> 3.0; 2 -> 1.5; else -> 0.0 } - (if (t.messier != null) 1.0 else 0.0) + (if (t.common) 0.0 else 1.2)

    fun marks(cat: Catalog, scene: SkyScene, cam: SkyCamera, layers: Layers, open: OpenSky, saved: Set<String>, dp: Float): List<Mark> {
        val out = ArrayList<Mark>()
        val floor = if (layers.ground) -0.002 else -1.0
        val back = scene.world.transposed(); val fwd = back * cam.fwd
        val edge = cos(kotlin.math.atan(hypot(cam.tanX, cam.tanY)) + 1.5 * D2R).coerceAtLeast(0.03)
        val pad = 30 * dp
        fun place(eq: V3, anywhere: Boolean = false): SkyCamera.Point? {
            if ((eq dot fwd) < edge) return null
            val w = refracted(scene.world * eq)
            if (w.y < floor || !anywhere && open.on && !worldToAltAz(w).let { open.sees(it.alt, it.az) }) return null
            return cam.project(w)?.takeIf { it.x > -pad && it.y > -pad && it.x < cam.width + pad && it.y < cam.height + pad }
        }
        val snap = scene.snap
        fun body(b: BodyState) = place(b.vec)?.let {
            val moon = b.body == Body.Moon
            out += Mark("planet:${b.body.name}", it.x.toFloat(), it.y.toFloat(), max(b.diam / 7200 * cam.pxPerDeg, 4.0 * dp).toFloat(), if (moon) "Moon" else b.body.name, if (moon) Kind.MOON else Kind.PLANET, if (moon) -10.0 else -6 + b.mag * 0.3)
        }
        body(snap.moon)
        if (layers.planets) for (p in snap.planets) if (p.mag < zoomLimit(snap.nelm, cam.fov) + 1.5 || cam.fov < 40) body(p)
        val day = snap.sun.alt > -4
        if (!day) {
            val starLimit = min(1.7 + 3.4 * log10(max(1.0, 90 / cam.fov)) , 9.0)
            for (n in cat.namedStars) { if (n.mag > starLimit) continue; place(cat.stars.vec(n.i))?.let { out += Mark("star:${n.i}", it.x.toFloat(), it.y.toFloat(), 3 * dp, n.name!!, Kind.STAR, n.mag, star = true) } }
            if (layers.deepSky && snap.sun.alt < -9) {
                // names fewer in a washed-out sky, unless zoomed in
                val limit = 3.2 + 6.0 * log10(max(1.0, 90 / cam.fov)) - max(0.0, 5.6 - snap.nelm) * 1.1 * clamp((cam.fov - 10) / 40, 0.0, 1.0)
                for (t in cat.dsos) {
                    val w = prominence(t)
                    if (w > limit) continue
                    place(t.vec)?.let { out += Mark(t.key, it.x.toFloat(), it.y.toFloat(), ((t.a ?: 2.0) / 120 * cam.pxPerDeg).toFloat().coerceIn(4 * dp, cam.width.toFloat() * 0.6f), if (cam.fov > 25 && t.common) t.name.substringBefore(" (") else t.name, Kind.DSO, w + 2, dso = t) }
                }
            }
        }
        // saved ones always show: at any zoom, by day, with their layer off or outside the open part of the sky
        for (k in saved) {
            val i = out.indexOfFirst { it.key == k }
            if (i >= 0) { out[i] = out[i].let { Mark(k, it.x, it.y, it.radius, it.name, it.kind, it.weight - 20, it.dso, it.star, true) }; continue }
            val b = if (k.startsWith("planet:")) (listOf(snap.moon) + snap.planets).firstOrNull { "planet:${it.body.name}" == k } else null
            val t = (if (b != null) bodyTarget(b) else cat.fixed(k)) ?: continue
            val size = if (b != null) b.diam / 7200 else (t.a ?: 0.0) / 120
            place(t.vec, true)?.let { out += Mark(k, it.x.toFloat(), it.y.toFloat(), (size * cam.pxPerDeg).toFloat().coerceIn(4 * dp, cam.width.toFloat() * 0.6f), if (b?.body == Body.Moon) "Moon" else t.name, t.kind, -20.0, t.takeIf { it.kind == Kind.DSO }, t.kind == Kind.STAR, true) }
        }
        return out.sortedBy { it.weight }
    }

    /** What a tap at a point means: the nearest marked thing, else the nearest star */
    fun pick(cat: Catalog, scene: SkyScene, cam: SkyCamera, layers: Layers, open: OpenSky, saved: Set<String>, x: Float, y: Float, dp: Float): String? {
        val reach = 30 * dp
        // a name on screen stands for what it names, with a finger's width around it unless something is marked right there
        fun away(r: Rect) = hypot(max(max(r.left - x, x - r.right), 0f), max(max(r.top - y, y - r.bottom), 0f))
        val near = marks(cat, scene, cam, layers, open, saved, dp)
        names.minByOrNull { away(it.first) }?.let { (r, key) -> val d = away(r); if (d == 0f || d < 12 * dp && near.none { hypot(it.x - x, it.y - y) < 14 * dp }) return key }
        // glowing objects can be tapped even while too faint for a label
        val best = near.minByOrNull { score(it, x, y, reach) }?.takeIf { score(it, x, y, reach) < 1.6 }
        if (best != null) return best.key
        val w = cam.unproject(x.toDouble(), y.toDouble())
        if (worldToAltAz(w).let { !open.sees(it.alt, it.az) }) return null
        val eq = scene.world.transposed() * w
        if (layers.deepSky) cat.dsos.filter { DeepSkyGlow.glows(it) && angSep(it.vec, eq) < max((it.a ?: 1.0) / 120, reach * 0.6 / cam.pxPerDeg) && prominence(it) < 6 + 6 * log10(max(1.0, 90 / cam.fov)) }.minByOrNull { prominence(it) }?.let { return it.key }
        return cat.stars.nearest(eq, reach / cam.pxPerDeg, zoomLimit(scene.snap.nelm, cam.fov))?.let { "star:$it" }
    }
    private fun score(m: Mark, x: Float, y: Float, reach: Float): Double {
        val d = hypot(m.x - x, m.y - y)
        if (d > reach + m.radius * 0.8f) return 9.0
        // inside a large object counts, but a small one under the finger wins
        return d.toDouble() / reach + m.weight * 0.04 + if (m.radius > reach) 0.35 else 0.0
    }

    /** where a saved name goes when the places next to it are taken, in dp */
    private val NEARBY = listOf(0 to 22, 0 to -22, 15 to 22, 15 to -22, 0 to 42, 0 to -42, 0 to 62, 0 to -62)
    /** the names now on screen and what they stand for; constellations as "con:" and their code */
    private val names = ArrayList<Pair<Rect, String>>()
    private val shadow = Shadow(Color.Black, blurRadius = 6f)

    fun DrawScope.draw(cat: Catalog, scene: SkyScene, cam: SkyCamera, layers: Layers, open: OpenSky, saved: Set<String>, p: Palette, measure: TextMeasurer, selected: Target?, gear: Gear, /** objects whose photograph is showing */ pictured: List<Target>, /** areas covered by controls */ taken: List<Rect>) {
        val dp = density; val used = ArrayList(taken); names.clear()
        fun label(text: String, x: Float, y: Float, style: TextStyle, center: Boolean = false, force: Boolean = false, key: String? = null): Boolean {
            val l = measure.measure(text, style, softWrap = false, maxLines = 1)
            val o = if (center) Offset(x - l.size.width / 2f, y - l.size.height / 2f) else Offset(if (x + l.size.width + 4 * dp > size.width) x - l.size.width - 22 * dp else x, y - l.size.height / 2f)
            val r = Rect(o, Size(l.size.width.toFloat(), l.size.height.toFloat())).inflate(3 * dp)
            if (!force && (r.left < 0 || r.right > size.width || r.top < 0 || r.bottom > size.height)) return false
            if (!force && used.any { it.overlaps(r) }) return false
            used += r; if (key != null) names += r to key; drawText(l, topLeft = o); return true
        }
        val star = Type.label.copy(color = p.ink2, shadow = shadow); val deep = Type.label.copy(color = p.grade(4), shadow = shadow); val planet = Type.strong.copy(color = p.sun, shadow = shadow)

        // compass points along the horizon
        for ((i, n) in listOf("N", "NE", "E", "SE", "S", "SW", "W", "NW").withIndex()) {
            val q = cam.project(altAzToWorld(-1.6 - cam.fov * 0.012, i * 45.0)) ?: continue
            if (n.length == 1 || cam.fov < 95) label(n, q.x.toFloat(), q.y.toFloat(), (if (n.length == 1) Type.name else Type.small).copy(color = if (n.length == 1) p.ink else p.ink3, shadow = shadow), center = true)
        }
        // every photograph sits in the gear's frame; the chosen object's is the bright one
        if (layers.frame) {
            // neighbours that share a frame, like the Orion and Running Man nebulae, get one between them
            val side = gear.field?.takeIf { gear.isImaging }?.let { min(it.w, it.h) } ?: gear.magnifications.first().tfov; val held = ArrayList<V3>(); selected?.let { held += it.vec }
            for (t in pictured.sortedByDescending { it.a ?: 0.0 }) if (held.none { angSep(it, t.vec) < side / 2 } && outline(scene, cam, t, gear, p.ink.copy(alpha = 0.4f), 1 * dp) != null) held += t.vec
        }
        selected?.let { frame(scene, cam, it, gear, p, layers, used) { t, x, y, s -> if (taken.none { it.inflate(8 * dp).contains(Offset(x, y)) }) label(t, x, y, s, center = true, force = true) } }

        val marks = marks(cat, scene, cam, layers, open, saved, dp)
        val kept = Type.label.copy(color = p.ink, shadow = shadow)
        for (m in marks) if (m.saved) {
            // clear of the ring when it is the chosen one
            val r = if (m.key == selected?.key) max(18 * dp, min(m.radius, 40 * dp)) else min(m.radius, 40 * dp)
            if (m.radius < 26 * dp && m.kind != Kind.MOON) { drawCircle(Color.Black.copy(alpha = 0.5f), 4.5f * dp, Offset(m.x, m.y)); drawCircle(p.grade(4), 3 * dp, Offset(m.x, m.y)) }
            val covered = taken.any { it.contains(Offset(m.x, m.y)) }
            // beside it, or wherever there is room around it, and on top of other names when there is none
            val x = m.x + r + 7 * dp
            val placed = label(m.name, x, m.y, kept, key = m.key) || label(m.name, m.x, m.y + r + 12 * dp, kept, center = true, key = m.key) || label(m.name, m.x, m.y - r - 12 * dp, kept, center = true, key = m.key) ||
                NEARBY.any { (dx, dy) -> label(m.name, x + dx * dp, m.y + dy * dp, kept, key = m.key) }
            if (!placed && !covered) label(m.name, x, m.y, kept, force = true, key = m.key)
        }
        for (m in marks) {
            if (m.saved) continue
            if (m.key == selected?.key || taken.any { it.contains(Offset(m.x, m.y)) }) continue
            val named = layers.labels && label(m.name, m.x + min(m.radius, 40 * dp) + 7 * dp, m.y, when { m.star -> star; m.dso != null -> deep; else -> planet }, key = m.key)
            // a small ring only where there is a name but nothing to see
            if ((named || !layers.labels) && m.dso != null && (m.radius < 26 * dp && !DeepSkyGlow.glows(m.dso) || m.radius <= 5 * dp)) drawCircle(p.grade(4).copy(alpha = 0.55f), 3.5f * dp, Offset(m.x, m.y), style = Stroke(1 * dp))
        }
        if (layers.labels) for (m in scene.moonlets) if (cam.fov < 3) cam.project(refracted(scene.world * m.vec))?.let { label(m.name, it.x.toFloat() + 7 * dp, it.y.toFloat(), star) }
        if (layers.constellations && cam.fov > 22 && scene.snap.sun.alt < -4) for ((code, c) in cat.constellations) {
            if (c.rank > (if (cam.fov > 60) 1 else 2)) continue
            val w = scene.world * c.vec
            if (w.y > 0.02 && worldToAltAz(w).let { open.sees(it.alt, it.az) }) cam.project(w)?.let { label(c.name.uppercase(), it.x.toFloat(), it.y.toFloat(), Type.label.copy(color = p.ink4, letterSpacing = androidx.compose.ui.unit.TextUnit(0.14f, androidx.compose.ui.unit.TextUnitType.Em)), center = true, key = "con:$code") }
        }
    }

    /** Ring around the selected object, and the camera frame or eyepiece circle at its true size */
    private fun DrawScope.frame(scene: SkyScene, cam: SkyCamera, t: Target, g: Gear, p: Palette, layers: Layers, used: ArrayList<Rect>, label: (String, Float, Float, TextStyle) -> Unit) {
        val dp = density; val c = refracted(scene.world * t.vec); val q = cam.project(c) ?: return
        val o = Offset(q.x.toFloat(), q.y.toFloat())
        val size = ((t.a ?: ((t.diam ?: 0.0) / 60)) / 120 * cam.pxPerDeg).toFloat()
        val r = max(15 * dp, size + 7 * dp)
        // four short arcs, until it is large enough to speak for itself
        if (size < 44 * dp) for (i in 0..3) drawArc(p.sun, 45f + i * 90 - 22, 44f, false, Offset(o.x - r, o.y - r), Size(r * 2, r * 2), style = Stroke(1.8f * dp))
        used += Rect(o, min(r, 24 * dp))
        if (layers.frame) outline(scene, cam, t, g, p.ink.copy(alpha = 0.85f), 1.3f * dp)?.let { (low, w) ->
            val f = g.field
            if (w > 100 * dp && low + 16 * dp < this.size.height)
                label(if (g.isImaging && f != null) "${fmt(f.w, 1)}° × ${fmt(f.h, 1)}°" else g.magnifications.first().let { "${it.label}, ${fmt(it.tfov, 1)}°" }, o.x, low + 13 * dp, Type.label.copy(color = p.ink2, shadow = shadow))
        }
    }

    /** The gear's field around a target at its true size. Returns its lowest point and width on screen, or null when it isn't worth drawing. */
    private fun DrawScope.outline(scene: SkyScene, cam: SkyCamera, t: Target, g: Gear, color: Color, line: Float): Pair<Float, Float>? {
        val dp = density; val c = refracted(scene.world * t.vec); val q = cam.project(c) ?: return null; val f = g.field
        if (g.isImaging && f != null) {
            // an equatorial mount keeps the frame level with the celestial equator, others with the horizon
            val pole = if (g.mount == Mount.EQ || g.mount == Mount.TRACKER) scene.world * V3(0.0, 0.0, 1.0) else V3(0.0, 1.0, 0.0)
            val up = (pole - c * (pole dot c)).let { if (it.length() < 1e-6) cam.up else it.normalized() }; val right = c cross up
            val hw = kotlin.math.tan(f.w * D2R / 2); val hh = kotlin.math.tan(f.h * D2R / 2); val w = (f.w * cam.pxPerDeg).toFloat()
            if (w < 26 * dp || w > size.width * 6) return null
            val path = Path(); var low = 0f
            for ((i, k) in listOf(-1 to -1, 1 to -1, 1 to 1, -1 to 1).withIndex()) {
                val v = cam.project(c + right * (hw * k.first) + up * (hh * k.second)) ?: return null
                if (i == 0) path.moveTo(v.x.toFloat(), v.y.toFloat()) else path.lineTo(v.x.toFloat(), v.y.toFloat())
                low = max(low, v.y.toFloat())
            }
            path.close(); drawPath(path, color, style = Stroke(line))
            return low to w
        }
        val m = g.magnifications.first(); val r = (m.tfov / 2 * cam.pxPerDeg).toFloat()
        if (m.mag <= 1 || r < 16 * dp || r > size.height * 2) return null
        drawCircle(color, r, Offset(q.x.toFloat(), q.y.toFloat()), style = Stroke(line))
        return (q.y.toFloat() + r) to r * 2
    }
}

// Survey photographs of the galaxies, nebulae and clusters in view, laid on the sky where they really are.
package com.oazy.astra.gl

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.os.SystemClock
import com.oazy.astra.core.*
import com.oazy.astra.core.Target
import com.oazy.astra.data.Net
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlin.math.max
import kotlin.math.min

/** One photograph: north up, [fov] degrees across */
class SkyPhoto(val target: Target, val fov: Double, val image: Bitmap, /** the photograph's own background, taken away when it is added to the sky */ val floor: V3, /** painted glows it replaces, by drawing order */ val covers: List<Int>) {
    private val arrived = SystemClock.uptimeMillis()
    val arriving get() = SystemClock.uptimeMillis() - arrived < 600

    /** How strongly it shows: in as the object grows on screen, and only in a dark sky */
    fun fade(cam: SkyCamera, sunAlt: Double): Double {
        val dp = SkyPhotos.across(target) * cam.pxPerDeg / density
        return clamp((dp - 26) / 44, 0.0, 1.0) * clamp((-8 - sunAlt) / 6, 0.0, 1.0) * clamp((SystemClock.uptimeMillis() - arrived) / 600.0, 0.0, 1.0)
    }
    companion object { var density = 1f }
}

/** Chooses, fetches and keeps the photographs. Used on the main thread. */
class SkyPhotos(private val net: Net, private val scope: CoroutineScope, catalog: Catalog, density: Float) {
    private val drawn = DeepSkyGlow.drawn(catalog.dsos)
    // open clusters have no glow of their own, but a photograph shows the faint stars that no catalogue here holds
    private val worth = (drawn + catalog.dsos.filter { it.type == "open" && (it.messier != null || it.tier <= 2) && it.a != null }).filter { across(it) < 5 }
    private val loaded = LinkedHashMap<String, SkyPhoto>(16, 0.75f, true)
    private val asked = HashSet<String>()
    private val failed = HashMap<String, Long>()
    init { SkyPhoto.density = density }

    /** Those to draw now, fetching any that are missing once the view [rests] */
    fun choose(scene: SkyScene, cam: SkyCamera, selected: String?, rests: Boolean): List<SkyPhoto> {
        if (scene.snap.sun.alt > -8) return emptyList()
        val fwd = scene.world.transposed() * cam.fwd; val reach = kotlin.math.atan(kotlin.math.hypot(cam.tanX, cam.tanY)) * R2D
        val d = SkyPhoto.density
        val near = worth.filter { across(it) * cam.pxPerDeg / d > (if (it.key == selected) 24 else 30) && angSep(it.vec, fwd) < reach + across(it) }
        val picked = ArrayList<Target>()
        // the largest first, except that a chosen object that fills the view comes before its surroundings
        for (t in near.sortedByDescending { across(it) + if (it.key == selected && across(it) * cam.pxPerDeg / d > 90) 100 else 0 }) {
            if (picked.size == 6) break
            if (picked.none { angSep(it.vec, t.vec) < max(field(it), field(t)) * 0.45 }) picked += t
        }
        if (rests) for (t in picked) if (t.key !in loaded && asked.size < 3 && t.key !in asked && SystemClock.uptimeMillis() - (failed[t.key] ?: -60000) > 30000) load(t)
        return picked.mapNotNull { loaded[it.key] }
    }

    private fun load(t: Target) {
        asked += t.key
        scope.launch {
            val fov = field(t)
            val photo = net.image(Net.surveyUrl(t.ra, t.dec, fov, 768, 768))?.let { b ->
                withContext(Dispatchers.Default) {
                    BitmapFactory.decodeByteArray(b, 0, b.size)?.let { SkyPhoto(t, fov, it, background(it), drawn.indices.filter { i -> angSep(drawn[i].vec, t.vec) < fov * 0.42 }) }
                }
            }
            asked -= t.key
            if (photo == null) { failed[t.key] = SystemClock.uptimeMillis(); return@launch }
            loaded[t.key] = photo
            while (loaded.size > 12) loaded.remove(loaded.keys.first())
        }
    }
    /** Median colour round the rim of the circle that is shown */
    private fun background(b: Bitmap): V3 {
        val r = min(b.width, b.height) * 0.46
        val rim = (0 until 360).map { a -> b.getPixel((b.width / 2 + r * kotlin.math.cos(a * D2R)).toInt(), (b.height / 2 + r * kotlin.math.sin(a * D2R)).toInt()) }
        fun median(f: (Int) -> Int) = min(0.6, rim.map(f).sorted()[180] / 255.0 + 0.015)
        return V3(median(Color::red), median(Color::green), median(Color::blue))
    }
    companion object {
        /** longest side, degrees */
        fun across(t: Target) = max(t.a ?: 0.0, t.b ?: 0.0) / 60
        private fun field(t: Target) = max(across(t) * 1.9, 0.12)
    }
}

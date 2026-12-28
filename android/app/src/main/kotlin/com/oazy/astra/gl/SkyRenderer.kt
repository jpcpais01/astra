// The real sky over the site, drawn in physical brightness. The shaders are the web app's, in assets/shaders.
package com.oazy.astra.gl

import android.content.res.AssetManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.opengl.GLES30.*
import android.opengl.GLSurfaceView
import android.opengl.GLUtils
import android.os.SystemClock
import com.oazy.astra.core.*
import com.oazy.astra.core.Target
import com.oazy.astra.data.Layers
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.FloatBuffer
import javax.microedition.khronos.egl.EGLConfig
import javax.microedition.khronos.opengles.GL10

import kotlin.math.log10
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.tan

/** Straight pieces of line, each as two triangles that the shader widens on screen */
private class Pieces {
    private var data = FloatArray(1 shl 16); private var n = 0
    /** the last two say how far each end is from a star, in degrees */
    fun add(a: V3, b: V3, gapA: Double = 90.0, gapB: Double = 90.0) {
        if (n + 48 > data.size) data = data.copyOf(data.size * 2)
        corner(a, b, 1f, gapA); corner(a, b, -1f, gapA); corner(b, a, -2f, gapB)
        corner(b, a, -2f, gapB); corner(a, b, -1f, gapA); corner(b, a, 2f, gapB)
    }
    private fun corner(p: V3, o: V3, side: Float, gap: Double) {
        put(p.x); put(p.y); put(p.z); put(o.x); put(o.y); put(o.z); data[n++] = side; put(gap)
    }
    private fun put(v: Double) { data[n++] = v.toFloat() }
    fun done() = data.copyOf(n)
}

/** The sky at one instant, prepared off the GL thread */
class SkyScene(val snap: Snapshot, townLight: LightPollution.Domes?, val light: SkyLight) {
    val domes = townLight.takeIf { light == SkyLight.REAL }
    val world = HOR2WORLD * snap.frame.toHor
    private val sunVec = snap.sun.vec * snap.sun.distAU

    class Disc(val body: BodyState, val dir: V3, val sunDir: V3, val north: V3)
    /** where each body appears, with its own light and tilt, in world directions */
    val discs = (listOf(snap.moon) + snap.planets).map { b -> Disc(b, refracted(world * b.vec), (world * (sunVec - b.vec * b.distAU)).normalized(), world * b.north) }

    class Moonlet(val name: String, val vec: V3, val mag: Double)
    /** Io, Europa, Ganymede and Callisto, when not behind Jupiter */
    val moonlets: List<Moonlet> = snap.planets.first { it.body == Body.Jupiter }.let { j ->
        Ephemeris.jupiterMoons(snap.t).mapIndexedNotNull { i, m ->
            val along = m dot j.vec
            if (along > 0 && (m - j.vec * along).length() < 69911 / Ephemeris.KM_PER_AU) null
            else Moonlet(NAMES[i], (j.vec * j.distAU + m).normalized(), MAGS[i] + 5 * log10(j.distAU / 4.2))
        }
    }
    companion object {
        private val NAMES = listOf("Io", "Europa", "Ganymede", "Callisto")
        private val MAGS = doubleArrayOf(5.0, 5.3, 4.6, 5.7)
    }
}

/** What to draw this frame */
class SkyFrame(val scene: SkyScene, val camera: SkyCamera, val layers: Layers, val red: Boolean, val photos: List<SkyPhoto>, val open: OpenSky)

class SkyRenderer(private val assets: AssetManager, private val catalog: Catalog, /** device pixels per dp */ private val density: Float) : GLSurfaceView.Renderer {
    @Volatile var frame: SkyFrame? = null

    private lateinit var atmos: Program
    private lateinit var star: Program
    private lateinit var line: Program
    private lateinit var disc: Program
    private lateinit var dso: Program
    private lateinit var photo: Program
    private lateinit var mask: Program
    private lateinit var starMesh: Mesh
    private lateinit var lineMesh: Mesh
    private lateinit var gridMesh: Mesh
    private lateinit var dsoMesh: Mesh
    private lateinit var planetMesh: Mesh
    private val textures = HashMap<String, Int>()
    private val photoTextures = HashMap<SkyPhoto, Int>()
    private var view = 0
    private var viewOf: OpenSky? = null
    private var empty = 0
    private var dome = 0
    private var domeOf: LightPollution.Domes? = null
    /** how far the clouds have moved */
    private var drift = 0.0
    private var last = 0.0
    private var width = 1
    private var height = 1

    /** Interleaved floats with named attributes */
    private class Mesh(p: Program, data: FloatArray, layout: List<Pair<String, Int>>, dynamic: Boolean = false) {
        val stride = layout.sumOf { it.second }
        val count = data.size / stride
        private val vao = IntArray(1).also { glGenVertexArrays(1, it, 0) }[0]
        private val vbo = IntArray(1).also { glGenBuffers(1, it, 0) }[0]
        init {
            glBindVertexArray(vao); glBindBuffer(GL_ARRAY_BUFFER, vbo)
            glBufferData(GL_ARRAY_BUFFER, data.size * 4, buffer(data), if (dynamic) GL_DYNAMIC_DRAW else GL_STATIC_DRAW)
            var o = 0
            for ((name, n) in layout) {
                val a = p.attribute(name)
                if (a >= 0) { glEnableVertexAttribArray(a); glVertexAttribPointer(a, n, GL_FLOAT, false, stride * 4, o * 4) }
                o += n
            }
            glBindVertexArray(0)
        }
        fun update(data: FloatArray) { glBindBuffer(GL_ARRAY_BUFFER, vbo); glBufferSubData(GL_ARRAY_BUFFER, 0, data.size * 4, buffer(data)) }
        fun draw(mode: Int, n: Int = count, first: Int = 0) { if (n > 0) { glBindVertexArray(vao); glDrawArrays(mode, first, n); glBindVertexArray(0) } }
        private fun buffer(d: FloatArray): FloatBuffer = ByteBuffer.allocateDirect(d.size * 4).order(ByteOrder.nativeOrder()).asFloatBuffer().put(d).also { it.position(0) }
    }

    override fun onSurfaceCreated(gl: GL10?, config: EGLConfig?) {
        textures.clear(); photoTextures.clear(); domeOf = null; viewOf = null; view = 0
        atmos = Program(assets, "atmos", "atmos"); star = Program(assets, "star", "star"); line = Program(assets, "line", "line")
        disc = Program(assets, "disc", "disc"); dso = Program(assets, "dso", "dso"); photo = Program(assets, "photo", "photo"); mask = Program(assets, "mask", "mask")
        val starLayout = listOf("position" to 3, "aMag" to 1, "aColor" to 3)
        val s = catalog.stars
        val sd = FloatArray(s.count * 7)
        for (i in 0 until s.count) {
            val c = bvToRgb(s.ci[i].toDouble()); val o = i * 7
            sd[o] = s.dir[i * 3]; sd[o + 1] = s.dir[i * 3 + 1]; sd[o + 2] = s.dir[i * 3 + 2]; sd[o + 3] = s.mag[i]
            sd[o + 4] = c[0]; sd[o + 5] = c[1]; sd[o + 6] = c[2]
        }
        starMesh = Mesh(star, sd, starLayout)
        planetMesh = Mesh(star, FloatArray(11 * 7), starLayout, dynamic = true)
        val lineLayout = listOf("position" to 3, "aOther" to 3, "aSide" to 1, "aEnd" to 1)
        lineMesh = Mesh(line, constellationLines(), lineLayout)
        gridMesh = Mesh(line, grid(), lineLayout)
        dsoMesh = Mesh(dso, DeepSkyGlow.vertices(catalog.dsos), listOf("position" to 3, "aUV" to 2, "aInfo" to 3, "aAxes" to 2))
        empty = texture(1, 1, ByteBuffer.allocateDirect(4))
        dome = 0
        glDisable(GL_DEPTH_TEST); glDisable(GL_CULL_FACE)
    }
    override fun onSurfaceChanged(gl: GL10?, w: Int, h: Int) { width = w; height = h; glViewport(0, 0, w, h) }

    private fun constellationLines(): FloatArray {
        val out = Pieces()
        for (c in catalog.constellations.values) for (l in c.lines) for (i in 1 until l.size) {
            // short pieces, so long lines follow the sphere
            val long = angSep(l[i - 1], l[i]); val n = max(1, kotlin.math.ceil(long / 2).toInt())
            for (k in 0 until n) {
                val a = k / n.toDouble(); val b = (k + 1) / n.toDouble()
                out.add(l[i - 1] + (l[i] - l[i - 1]) * a, l[i - 1] + (l[i] - l[i - 1]) * b, min(a, 1 - a) * long, min(b, 1 - b) * long)
            }
        }
        return out.done()
    }
    private fun grid(): FloatArray {
        val out = Pieces()
        for (alt in 0..80 step 10) for (az in 0 until 360 step 2) out.add(altAzToWorld(alt.toDouble(), az.toDouble()), altAzToWorld(alt.toDouble(), az + 2.0))
        for (az in 0 until 360 step 15) for (alt in 0..86 step 2) out.add(altAzToWorld(alt.toDouble(), az.toDouble()), altAzToWorld(alt + 2.0, az.toDouble()))
        return out.done()
    }

    private fun texture(w: Int, h: Int, pixels: ByteBuffer): Int {
        val t = IntArray(1); glGenTextures(1, t, 0); glBindTexture(GL_TEXTURE_2D, t[0])
        glPixelStorei(GL_UNPACK_ALIGNMENT, 1)
        if (w == 1) glTexImage2D(GL_TEXTURE_2D, 0, GL_RGBA8, 1, 1, 0, GL_RGBA, GL_UNSIGNED_BYTE, pixels)
        else glTexImage2D(GL_TEXTURE_2D, 0, GL_R8, w, h, 0, GL_RED, GL_UNSIGNED_BYTE, pixels)
        wrap(GL_LINEAR)
        return t[0]
    }
    private fun wrap(min: Int) {
        glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, min); glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_LINEAR)
        glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_S, GL_REPEAT); glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE)
    }
    /** Loads on first use; planets only cost memory once you zoom in on them */
    private fun texture(name: String, half: Boolean = false, mips: Boolean = true): Int = textures.getOrPut(name) {
        val limit = IntArray(1); glGetIntegerv(GL_MAX_TEXTURE_SIZE, limit, 0)
        val o = BitmapFactory.Options().apply { inPreferredConfig = Bitmap.Config.ARGB_8888; inScaled = false; inSampleSize = if (half || limit[0] < 4096) 2 else 1 }
        val b = assets.open("tex/$name").use { BitmapFactory.decodeStream(it, null, o)!! }
        val t = IntArray(1); glGenTextures(1, t, 0); glBindTexture(GL_TEXTURE_2D, t[0])
        GLUtils.texImage2D(GL_TEXTURE_2D, 0, b, 0); b.recycle()
        if (mips) glGenerateMipmap(GL_TEXTURE_2D)
        wrap(if (mips) GL_LINEAR_MIPMAP_LINEAR else GL_LINEAR)
        t[0]
    }

    private fun photoTexture(p: SkyPhoto) = photoTextures.getOrPut(p) {
        val t = IntArray(1); glGenTextures(1, t, 0); glBindTexture(GL_TEXTURE_2D, t[0])
        GLUtils.texImage2D(GL_TEXTURE_2D, 0, p.image, 0); glGenerateMipmap(GL_TEXTURE_2D); wrap(GL_LINEAR_MIPMAP_LINEAR)
        t[0]
    }
    /** The skyline as a strip of texels, one per degree of azimuth: the lowest and highest visible altitude */
    private fun viewTexture(o: OpenSky): Int {
        if (viewOf === o) return view
        if (view == 0) { val t = IntArray(1); glGenTextures(1, t, 0); view = t[0] }
        val b = ByteBuffer.allocateDirect(720)
        for (i in 0 until 360) for (v in floatArrayOf(o.lows[i], o.highs[i])) b.put(Math.round(v.coerceIn(0f, 90f) / 90 * 255).toByte())
        b.position(0); glBindTexture(GL_TEXTURE_2D, view); glPixelStorei(GL_UNPACK_ALIGNMENT, 1)
        glTexImage2D(GL_TEXTURE_2D, 0, GL_RG8, 360, 1, 0, GL_RG, GL_UNSIGNED_BYTE, b)
        glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_NEAREST); glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_NEAREST)
        viewOf = o
        return view
    }

    override fun onDrawFrame(gl: GL10?) {
        val f = frame
        if (f == null) { glClearColor(0f, 0f, 0f, 1f); glClear(GL_COLOR_BUFFER_BIT); return }
        val s = f.scene; val snap = s.snap; val cam = f.camera; val on = f.layers
        // clouds drift and stars twinkle on a clock that stays small enough for float precision
        val time = SystemClock.uptimeMillis() % 3600000L / 1000.0
        if (domeOf !== s.domes && s.domes != null) {
            domeOf = s.domes
            if (dome != 0) glDeleteTextures(1, intArrayOf(dome), 0)
            dome = texture(s.domes.width, s.domes.height, ByteBuffer.allocateDirect(s.domes.pixels.size).put(s.domes.pixels).also { it.position(0) })
        }
        val vp = cam.viewProjection(); val perfect = s.light == SkyLight.PERFECT
        val px = height / cam.height * density // GL pixels per dp
        val pxPerDeg = cam.pxPerDeg * height / cam.height
        photoTextures.keys.filter { it !in f.photos }.forEach { glDeleteTextures(1, intArrayOf(photoTextures.remove(it)!!), 0) }
        val k = snap.ctx.k; // zooming in is looking through the gear, so passing cloud no longer hides the target
        val cloud = if (on.clouds) snap.ctx.cloud * clamp((cam.fov - 12) / 25, 0.0, 1.0) else 0.0
        // adds up as time passes, so moving to an hour with another wind doesn't make the clouds leap
        drift += max(2.0, snap.hour?.wind ?: 8.0) * 0.00035 * clamp(time - last, 0.0, 1.0); last = time

        fun air(p: Program) {
            p.set("uK", k); p.set("uCloud", cloud); p.set("uCloudTime", 1.0); p.set("uWind", drift * 0.8, drift * 0.35)
            p.set("uGround", on.ground); p.set("uClouds", on.clouds); p.set("uRed", f.red)
        }
        fun light(p: Program) {
            val nat = magToNL(NATURAL_SKY); val tw = twilightMag(snap.sun.alt)?.let(::magToNL) ?: 0.0
            p.set("uSunDir", s.world * snap.sun.vec); p.set("uMoonDir", s.world * snap.moon.vec)
            p.set("uMoonPhase", snap.moon.phaseAngle); p.set("uMoonThrough", if (perfect) 0.0 else moonThrough(snap.moon.alt, k)); p.set("uSunAlt", snap.sun.alt)
            p.set("uNatNL", nat); p.set("uArtNL", max(0.0, magToNL(snap.sqm) - nat)); p.set("uTwNL", tw)
            // partial dark adaptation at night; by day the eye adapts fully, so the blue never burns out
            p.set("uAdapt", max(12500 * (max(magToNL(snap.ctx.zenith), 40.0) / 60).pow(0.8), tw * 1.35))
            p.set("uDomeNL", if (dome != 0 && s.domes != null) s.domes.peakNL else 0.0)
            p.sampler("uDome", 1, if (dome != 0) dome else empty)
        }

        glDisable(GL_BLEND)
        atmos.use(); air(atmos); light(atmos)
        atmos.set("uRight", cam.right); atmos.set("uUp", cam.up); atmos.set("uFwd", cam.fwd); atmos.set("uTan", cam.tanX, cam.tanY)
        atmos.set("uWorldToGal", EQ2GAL * s.world.transposed()); atmos.set("uMWnl", if (perfect) 6500.0 else 4200.0); atmos.set("uMWon", on.milkyWay); atmos.set("uAtmos", true)
        atmos.sampler("uMW", 0, texture("milkyway_4k.webp", mips = false))
        glDrawArrays(GL_TRIANGLES, 0, 3)

        glEnable(GL_BLEND); glBlendFunc(GL_ONE, GL_ONE)
        if (on.deepSky) {
            dso.use(); air(dso); light(dso)
            dso.set("uWorld", s.world); dso.setMatrix4("uViewProj", vp); dso.set("uPxPerDeg", pxPerDeg)
            val gain = 1.6 * (1 + 0.5 * clamp(log10(60 / cam.fov), 0.0, 2.5))
            // where a photograph shows, the painted glow gives way to it
            val fades = HashMap<Int, Double>()
            for (p in f.photos) { val a = p.fade(cam, snap.sun.alt); if (a > 0) for (i in p.covers) fades[i] = max(a, fades[i] ?: 0.0) }
            dso.set("uGain", gain)
            var from = 0
            for (i in fades.keys.sorted()) { dsoMesh.draw(GL_TRIANGLES, (i - from) * 6, from * 6); from = i + 1 }
            dsoMesh.draw(GL_TRIANGLES, dsoMesh.count - from * 6, from * 6)
            for ((i, a) in fades) if (a < 1) { dso.set("uGain", gain * (1 - a)); dsoMesh.draw(GL_TRIANGLES, 6, i * 6) }

            photo.use(); air(photo); photo.set("uWorld", s.world); photo.setMatrix4("uViewProj", vp)
            for (p in f.photos) {
                val a = p.fade(cam, snap.sun.alt)
                if (a <= 0 || (refracted(s.world * p.target.vec) dot cam.fwd) < 0.1) continue
                val c = p.target
                photo.set("uCenter", c.vec); photo.set("uEast", V3(-kotlin.math.sin(c.ra * D2R), kotlin.math.cos(c.ra * D2R), 0.0)); photo.set("uSize", tan(p.fov * D2R / 2))
                photo.set("uFade", a); photo.set("uFloor", p.floor); photo.sampler("uTex", 0, photoTexture(p))
                glDrawArrays(GL_TRIANGLE_STRIP, 0, 4)
            }
        }
        line.use(); line.setMatrix4("uViewProj", vp); line.set("uGround", on.ground); line.set("uRed", f.red)
        line.set("uViewport", width.toDouble(), height.toDouble()); line.set("uPx", px); line.set("uPxPerDeg", pxPerDeg)
        if (on.grid) { line.set("uWorld", IDENTITY); line.set("uColor", V3(0.4, 0.42, 0.5)); line.set("uAlpha", 0.16); gridMesh.draw(GL_TRIANGLES) }
        if (on.constellations) {
            line.set("uWorld", s.world); line.set("uColor", V3(0.62, 0.68, 0.8)); line.set("uAlpha", 0.2 * (1 - clamp((snap.sun.alt + 8) / 10, 0.0, 1.0)))
            lineMesh.draw(GL_TRIANGLES)
        }

        val limit = zoomLimit(snap.nelm, cam.fov)
        star.use(); air(star)
        star.set("uWorld", s.world); star.setMatrix4("uViewProj", vp); star.set("uLimit", limit); star.set("uTime", time)
        star.set("uBase", 1.05 * px * clamp((60 / cam.fov).pow(0.12), 0.85, 1.6)); star.set("uMaxSize", 14.0 * px); star.set("uTwinkle", if (cam.fov > 20) 0.35 else 0.12); star.set("uBright", 1.0)
        starMesh.draw(GL_POINTS, catalog.stars.brighterThan(limit + 2.3))
        if (on.planets) { planetMesh.update(planets(s)); star.set("uBright", 1.15); planetMesh.draw(GL_POINTS) }

        glBlendFunc(GL_ONE, GL_ONE_MINUS_SRC_ALPHA)
        for (d in s.discs) disc(f, d, vp)

        if (f.open.on) {
            mask.use(); mask.set("uRight", cam.right); mask.set("uUp", cam.up); mask.set("uFwd", cam.fwd); mask.set("uTan", cam.tanX, cam.tanY)
            mask.set("uGround", on.ground); mask.set("uRed", f.red); mask.set("uPx", px); mask.sampler("uView", 0, viewTexture(f.open))
            glDrawArrays(GL_TRIANGLES, 0, 3)
        }
    }

    private fun planets(s: SkyScene): FloatArray {
        val out = FloatArray(11 * 7) { if (it % 7 == 3) 99f else 0f }
        fun put(i: Int, v: V3, mag: Double, c: FloatArray) { val o = i * 7; out[o] = v.x.toFloat(); out[o + 1] = v.y.toFloat(); out[o + 2] = v.z.toFloat(); out[o + 3] = mag.toFloat(); c.copyInto(out, o + 4) }
        s.snap.planets.forEachIndexed { i, p -> put(i, p.vec, p.mag, TINTS[i]) }
        s.moonlets.forEachIndexed { i, m -> put(7 + i, m.vec, m.mag, floatArrayOf(1f, 0.95f, 0.88f)) }
        return out
    }

    private fun disc(f: SkyFrame, d: SkyScene.Disc, vp: FloatArray) {
        val b = d.body; val cam = f.camera; val moon = b.body == Body.Moon; val snap = f.scene.snap
        if (!moon && !f.layers.planets) return
        val radius = b.diam / 7200 * D2R
        val px = radius * R2D * 2 * cam.pxPerDeg * height / cam.height
        val least = if (moon) 1.2 else 3.0
        if (px < least || d.dir.y < -0.02 || (d.dir dot cam.fwd) < 0) return
        val ring = b.body == Body.Saturn; val quad = if (ring) 2.45 else 1.0
        fun view(v: V3) = V3(v dot cam.right, v dot cam.up, -(v dot cam.fwd))
        disc.use(); disc.setMatrix4("uViewProj", vp); disc.set("uRed", f.red)
        disc.set("uCenter", d.dir); disc.set("uRight", cam.right); disc.set("uUp", cam.up); disc.set("uSize", tan(radius) * quad); disc.set("uQuad", quad)
        disc.set("uSunV", view(d.sunDir)); disc.set("uNorthV", view(d.north)); disc.set("uToCamV", view(-d.dir)); disc.set("uTint", V3(1.0, 1.0, 1.0))
        disc.set("uGain", if (moon) 3.2 else 2.6); disc.set("uEarthshine", if (moon) 0.012 * (1 - b.phase) else 0.0)
        disc.set("uOcc", clamp((-snap.sun.alt - 2) / 6, 0.0, 1.0)); disc.set("uHasRing", ring); disc.set("uRingR", 74500 / 58232.0, 140220 / 58232.0)
        disc.set("uAlpha", clamp((px - least) / 3, 0.0, 1.0) * clamp((d.dir.y + 0.02) / 0.03, 0.0, 1.0) * (1 - 0.85 * if (f.layers.clouds) max(0.0, snap.ctx.cloud - 0.5) * 2 * clamp((cam.fov - 12) / 25, 0.0, 1.0) else 0.0))
        disc.sampler("uTex", 0, if (moon) texture("moon_4k.webp", half = true) else texture("${b.body.name.lowercase()}_lo.webp"))
        disc.sampler("uRing", 1, if (ring) texture("saturn_ring.png", half = true) else empty)
        glDrawArrays(GL_TRIANGLE_STRIP, 0, 4)
    }

    private companion object {
        val IDENTITY = M3(doubleArrayOf(1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0))
        val TINTS = arrayOf(
            floatArrayOf(1f, 0.92f, 0.84f), floatArrayOf(1f, 0.97f, 0.88f), floatArrayOf(1f, 0.62f, 0.42f), floatArrayOf(1f, 0.93f, 0.82f),
            floatArrayOf(1f, 0.9f, 0.7f), floatArrayOf(0.78f, 0.95f, 1f), floatArrayOf(0.7f, 0.8f, 1f),
        )
    }
}

/** Deep-sky objects as patches of real surface brightness, built from catalogue magnitude, size and orientation */
object DeepSkyGlow {
    private val TYPES = mapOf("galaxy" to 0, "galaxy-group" to 0, "globular" to 1, "nebula" to 2, "cluster+neb" to 2, "reflection" to 3, "planetary" to 4, "remnant" to 5)
    // the profile's integral over the unit ellipse, so the patch carries the catalogue flux, and how far it is drawn
    private val NORM = doubleArrayOf(0.84, 0.12, 0.62, 0.62, 2.0, 0.3)
    private val EXTENT = doubleArrayOf(1.7, 1.25, 1.35, 1.35, 1.15, 1.25)
    private val DEFAULT_MAG = arrayOf(null, 7.5, 7.5, 9.0, 11.0, 8.0)
    private val NL_PER_FLUX = 34.08 * kotlin.math.exp(20.7233)

    private fun mag(t: Target, type: Int): Double? {
        // a cluster's magnitude is mostly its stars, which are already drawn
        val v = t.mag ?: DEFAULT_MAG[type] ?: return null
        return v + if (t.type == "cluster+neb" && !t.name.contains("nebula", true)) 3 else 0
    }
    /** whether it is drawn as light in the sky, and so can be tapped there */
    fun glows(t: Target): Boolean {
        val type = TYPES[t.type] ?: return false
        val v = mag(t, type) ?: return false
        return t.a != null && v <= 12.5 && !(type == 0 && v > 11.5 && t.messier == null)
    }
    /** the ones drawn, in the order they are drawn */
    fun drawn(list: List<Target>) = list.filter(::glows)
    fun vertices(list: List<Target>): FloatArray {
        val out = ArrayList<Float>(); var n = 0
        for (t in drawn(list)) {
            val type = TYPES[t.type]!!
            val a = max(t.a!!, 0.2) / 2; val b = max(t.b ?: t.a!!, 0.2) / 2 // semi-axes, arcmin
            val peak = NL_PER_FLUX * 10.0.pow(-0.4 * mag(t, type)!!) / (a * 60 * b * 60 * NORM[type])
            val c = t.vec; val east = V3(-kotlin.math.sin(t.ra * D2R), kotlin.math.cos(t.ra * D2R), 0.0); val north = c cross east
            val pa = (t.pa ?: 0.0) * D2R
            val u = north * kotlin.math.cos(pa) + east * kotlin.math.sin(pa); val w = east * kotlin.math.cos(pa) - north * kotlin.math.sin(pa)
            val e = EXTENT[type]; val ar = a / 60 * D2R * e; val br = b / 60 * D2R * e
            val seed = n++ * 0.6180339 % 1
            for ((x, y) in CORNERS) {
                val p = c + u * (x * ar) + w * (y * br)
                for (v in doubleArrayOf(p.x, p.y, p.z, x * e, y * e, peak, type.toDouble(), seed, a / 60, b / 60)) out += v.toFloat()
            }
        }
        return out.toFloatArray()
    }
    private val CORNERS = listOf(-1.0 to -1.0, 1.0 to -1.0, 1.0 to 1.0, -1.0 to -1.0, 1.0 to 1.0, -1.0 to 1.0)
}

package com.oazy.astra.ui

import android.opengl.GLSurfaceView
import android.provider.Settings
import android.view.MotionEvent
import android.view.VelocityTracker
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.pointerInteropFilter
import androidx.compose.ui.layout.boundsInRoot
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.oazy.astra.AstraModel
import com.oazy.astra.core.*
import com.oazy.astra.core.Target
import com.oazy.astra.gl.SkyFrame
import com.oazy.astra.gl.SkyPhoto
import com.oazy.astra.gl.SkyPhotos
import com.oazy.astra.gl.SkyRenderer
import com.oazy.astra.gl.SkyScene
import com.oazy.astra.ui.SkyOverlay.draw
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlin.math.abs
import kotlin.math.hypot

/** The live sky. Stays in the composition while other tabs cover it, so coming back is instant; [active] says it is in front. */
@Composable
fun SkyScreen(m: AstraModel, active: Boolean) {
    val catalog = m.catalog ?: return
    val s = m.session ?: return
    val context = LocalContext.current; val density = LocalDensity.current.density
    var scene by remember { mutableStateOf<SkyScene?>(null) }
    var size by remember { mutableStateOf(Size(1f, 1f)) }
    var camera by remember { mutableStateOf<SkyCamera?>(null) }
    var pictured by remember { mutableStateOf<List<Target>>(emptyList()) }
    var layers by remember { mutableStateOf(false) }
    var searching by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope(); val photos = remember { SkyPhotos(m.net, scope, catalog, density) }
    val renderer = remember { SkyRenderer(context.assets, catalog, density) }
    val view = remember {
        GLSurfaceView(context).apply {
            setEGLContextClientVersion(3); setEGLConfigChooser(8, 8, 8, 0, 0, 0); preserveEGLContextOnPause = true
            setRenderer(renderer); renderMode = GLSurfaceView.RENDERMODE_WHEN_DIRTY
        }
    }
    val owner = LocalLifecycleOwner.current
    DisposableEffect(owner) {
        val o = LifecycleEventObserver { _, e -> if (e == Lifecycle.Event.ON_RESUME) view.onResume() else if (e == Lifecycle.Event.ON_PAUSE) view.onPause() }
        owner.lifecycle.addObserver(o); onDispose { owner.lifecycle.removeObserver(o) }
    }

    // the sky follows the clock: every frame while scrubbing, and once a second when live. Each sky is finished before the
    // next is begun, always with the newest time, so a slow phone draws fewer steps rather than none
    LaunchedEffect(active, s, m.domes, m.layers.light) {
        if (active) snapshotFlow { m.time }.collect { t ->
            val n = withContext(Dispatchers.Default) { SkyScene(s.snapshot(t, m.layers.light), m.domes, m.layers.light) }
            scene = n
            m.selected?.let { k -> s.find(k, n.snap)?.let { m.sky.track(worldToAltAz(refracted(n.world * it.vec))) } }
        }
    }
    DisposableEffect(m.sky.follow, active, s.site) { val stop = if (m.sky.follow && active) m.sky.listen(context, s.site) else null; if (m.sky.follow && active && stop == null) m.sky.follow = false; onDispose { stop?.invoke() } }
    LaunchedEffect(active) {
        if (!active) return@LaunchedEffect
        // with animations turned off in the phone's settings the sky holds still
        val still = Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f
        var last = 0L; var n = 0; var drawn: Any? = null; var moved = 0L; var seen = emptyList<SkyPhoto>()
        while (true) withFrameNanos { t ->
            val dt = if (last == 0L) 0.016 else ((t - last) / 1e9).coerceAtMost(0.1); last = t
            val moving = m.sky.moving; m.sky.step(dt)
            val sc = scene ?: return@withFrameNanos
            n++; if (moving) moved = t
            val c = m.sky.camera(size.width.toDouble(), size.height.toDouble())
            if (!m.layers.deepSky) seen = emptyList() else if (moving || n % 10 == 0) seen = photos.choose(sc, c, m.selected, t - moved > 250000000L)
            val state = listOf(sc, m.layers, m.red, size, m.open, seen)
            // at rest only the twinkling and drifting clouds change, and 20 frames a second is plenty for those
            if (moving || state != drawn || seen.any { it.arriving } || !still && n % 3 == 0) {
                if (moving || state != drawn || camera == null) camera = c
                pictured = seen.filter { it.fade(c, sc.snap.sun.alt) > 0.2 }.map { it.target }
                renderer.frame = SkyFrame(sc, c, m.layers, m.red, seen, m.open); view.requestRender(); drawn = state
            }
        }
    }

    val shaping = m.shapingView
    fun shaped() { m.keepView(); m.shapingView = false; m.sky.follow = false; m.sky.reset() }
    BackHandler(active && m.opened == null && (searching || m.selected != null || shaping)) { if (shaping) shaped() else if (searching) searching = false else m.selected = null }
    LaunchedEffect(shaping) { if (shaping) { val a = m.open.areas[0]; m.sky.follow = false; m.sky.aim(AltAz(35.0, wrap360(a.from + a.width / 2)), 85.0) } }
    var panel by remember { mutableIntStateOf(0) }
    var top by remember { mutableStateOf(Rect.Zero) }; var tags by remember { mutableStateOf(Rect.Zero) }; var bottom by remember { mutableStateOf(Rect.Zero) }
    Box(Modifier.fillMaxSize()) {
        // while the view is being shaped the sky takes the room above the panel, so its middle is where the phone points
        val room = Modifier.fillMaxSize().padding(bottom = if (shaping) with(LocalDensity.current) { panel.toDp() } else 0.dp)
        AndroidView({ view }, room, update = { v ->
            // beyond about 1080 pixels across the extra detail costs battery and shows nothing
            val w = size.width.toInt(); if (w > 1080) v.holder.setFixedSize(1080, (size.height * 1080 / size.width).toInt())
        })
        val measure = rememberTextMeasurer(256); val p = palette
        val chosen = m.selected?.let { k -> scene?.snap?.let { at -> remember(k, s, at) { s.find(k, at) } } }
        Canvas(room.onGloballyPositioned { size = Size(it.size.width.toFloat(), it.size.height.toFloat()) }.skyTouch(m.sky, { size.height },
            onTap = { x, y -> val sc = scene; val c = camera; if (sc != null && c != null && !m.shapingView) {
                val key = SkyOverlay.pick(catalog, sc, c, m.layers, m.open, m.saved, x, y, density)
                val figure = key?.takeIf { it.startsWith("con:") }?.let { catalog.constellations[it.drop(4)] }
                // a constellation's name brings it to the middle
                if (figure != null) m.sky.zoomTo(worldToAltAz(sc.world * figure.vec), kotlin.math.max(1.0, m.sky.fov / 50)) else m.selected = key
            } },
            onDouble = { x, y -> camera?.let { m.sky.zoomTo(worldToAltAz(it.unproject(x.toDouble(), y.toDouble())), 2.5) } },
        ).semantics { contentDescription = "Live sky. Drag to look around, pinch to zoom, tap an object to select it." }) {
            val sc = scene; val c = camera
            if (sc != null && c != null) draw(catalog, sc, c, m.layers, m.open, m.saved, p, measure, chosen, m.gear, pictured, if (shaping) listOf(top, Rect(center, 16.dp.toPx())) else listOfNotNull(top, bottom, tags.takeIf { m.open.on || m.layers.light != SkyLight.REAL }))
            if (shaping) {
                val r = 13.dp.toPx()
                drawCircle(p.sun, r, style = androidx.compose.ui.graphics.drawscope.Stroke(1.8.dp.toPx())); drawCircle(p.sun, 1.8.dp.toPx())
            }
        }
        if (shaping) {
            val aim = camera?.let { worldToAltAz(it.fwd) }
            Row(Modifier.align(Alignment.TopCenter).fillMaxWidth().statusBarsPadding().padding(horizontal = 12.dp, vertical = 8.dp).onGloballyPositioned { top = it.boundsInRoot() }, Arrangement.SpaceBetween, Alignment.CenterVertically) {
                Box(Modifier.clip(Pill).background(p.glass).border(1.dp, p.line, Pill).padding(horizontal = 16.dp, vertical = 12.dp)) { T(aim?.let { "${fmt(it.az)}° ${azName(it.az)}, ${fmt(it.alt)}° up" } ?: " ", Type.strong, lines = 1) }
                RoundButton(Icons.Phone, "Point the phone at the sky", on = m.sky.follow, glass = true) { m.sky.follow = !m.sky.follow }
            }
            ViewEditor(m, aim, Modifier.align(Alignment.BottomCenter).onGloballyPositioned { panel = it.size.height }, ::shaped)
            return@Box
        }

        // top: search, where you're looking, layers and pointing
        Column(Modifier.align(Alignment.TopCenter).fillMaxWidth().statusBarsPadding().padding(horizontal = 12.dp, vertical = 8.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Row(Modifier.fillMaxWidth().onGloballyPositioned { top = it.boundsInRoot() }, Arrangement.SpaceBetween, Alignment.CenterVertically) {
            RoundButton(Icons.Search, "Search", glass = true) { searching = true }
            Spacer(Modifier.width(8.dp))
            RoundButton(Icons.Layers, "What to show", glass = true) { layers = true }
            Column(Modifier.weight(1f).padding(horizontal = 6.dp).clip(Pill).clickable(onClickLabel = "Zoom out", role = Role.Button) { m.sky.reset() }.heightIn(min = 48.dp), Arrangement.Center, Alignment.CenterHorizontally) {
                val c = camera
                if (c != null) { val a = worldToAltAz(c.fwd); T("${azName(a.az)}, ${fmt(a.alt)}°" + if (size.width / density < 350) "" else " up", Type.strong, lines = 1); T("${fmt(c.fov, if (c.fov < 10) 1 else 0)}° view", Type.label, palette.ink2, lines = 1) }
            }
            RoundButton(Icons.Night, "Night vision", on = m.red, glass = true) { m.nightVision(!m.red) }
            Spacer(Modifier.width(8.dp))
            RoundButton(Icons.Phone, "Point the phone at the sky", on = m.sky.follow, glass = true) { m.sky.follow = !m.sky.follow }
        }
        // what makes this sky differ from the real one, each a tap away from changing back
        if (m.open.on || m.layers.light != SkyLight.REAL) Row(Modifier.padding(top = 2.dp).onGloballyPositioned { tags = it.boundsInRoot() }, Arrangement.spacedBy(8.dp)) {
            if (m.layers.light != SkyLight.REAL) Tag(LIGHT_NAMES[m.layers.light]!!, Icons.Close, "Back to the real sky") { m.choose(m.layers.copy(light = SkyLight.REAL)) }
            if (m.open.on) Tag("My view", Icons.Skyline, "Change my view") { m.editView() }
        }
        }
        // bottom: the selected object above the night's timeline, never over each other
        Column(Modifier.align(Alignment.BottomCenter).fillMaxWidth().padding(horizontal = 12.dp).padding(bottom = 10.dp).onGloballyPositioned { bottom = it.boundsInRoot() }, Arrangement.spacedBy(8.dp)) {
            var shown by remember { mutableStateOf<String?>(null) }; if (m.selected != null) shown = m.selected
            AnimatedVisibility(m.selected != null, enter = fadeIn(tween(160)) + slideInVertically(tween(220)) { it / 3 }, exit = fadeOut(tween(120)) + slideOutVertically(tween(160)) { it / 3 }) { shown?.let { SelectedCard(m, s, it) } }
            TimeBar(m, s)
        }
        if (layers) LayerSheet(m) { layers = false }
        if (searching) SkySearch(m, s) { searching = false }
    }
}

private val LIGHT_NAMES = mapOf(SkyLight.REAL to "Real sky", SkyLight.NO_CITY to "No city light", SkyLight.PERFECT to "Perfect sky")
@Composable
private fun Tag(text: String, icon: androidx.compose.ui.graphics.vector.ImageVector, action: String, onClick: () -> Unit) = Box(Modifier.clip(Pill).clickable(onClickLabel = action, role = Role.Button, onClick = onClick).padding(vertical = 6.dp)) {
    Row(Modifier.clip(Pill).background(palette.glass).border(1.dp, palette.line, Pill).padding(horizontal = 12.dp, vertical = 7.dp), Arrangement.spacedBy(7.dp), Alignment.CenterVertically) { T(text, Type.label, lines = 1); Glyph(icon, null, size = 14.dp, tint = palette.ink2) }
}

/** One finger pans, two pinch, a tap selects and a double tap zooms in */
@OptIn(ExperimentalComposeUiApi::class)
@Composable
private fun Modifier.skyTouch(sky: SkyControl, height: () -> Float, onTap: (Float, Float) -> Unit, onDouble: (Float, Float) -> Unit): Modifier {
    val d = LocalDensity.current.density
    val tap by rememberUpdatedState(onTap); val double by rememberUpdatedState(onDouble)
    val h = remember {
        object {
            var x = 0f; var y = 0f; var span = 0f; var fingers = 0; var travelled = 0f; var pinched = false; var lastTap = 0L; var tx = 0f; var ty = 0f; var speed: VelocityTracker? = null
            private fun centre(e: MotionEvent, skip: Int = -1): FloatArray {
                var sx = 0f; var sy = 0f; var n = 0
                for (i in 0 until e.pointerCount) if (i != skip) { sx += e.getX(i); sy += e.getY(i); n++ }
                sx /= n; sy /= n; var r = 0f
                for (i in 0 until e.pointerCount) if (i != skip) r += hypot(e.getX(i) - sx, e.getY(i) - sy)
                return floatArrayOf(sx, sy, r / n, n.toFloat())
            }
            fun on(e: MotionEvent): Boolean {
                when (e.actionMasked) {
                    MotionEvent.ACTION_DOWN -> { sky.touch(true); travelled = 0f; pinched = false; speed?.recycle(); speed = VelocityTracker.obtain() }
                    MotionEvent.ACTION_POINTER_DOWN -> { pinched = true; speed?.clear() }
                    MotionEvent.ACTION_POINTER_UP -> { val c = centre(e, e.actionIndex); x = c[0]; y = c[1]; span = c[2]; fingers = c[3].toInt(); speed?.clear(); return true }
                    MotionEvent.ACTION_CANCEL -> { sky.touch(false); return true }
                    MotionEvent.ACTION_UP -> {
                        sky.touch(false)
                        if (!pinched && travelled < 9 * d) {
                            val again = e.eventTime - lastTap < 300 && hypot(e.x - tx, e.y - ty) < 40 * d
                            lastTap = if (again) 0 else e.eventTime; tx = e.x; ty = e.y
                            if (again) double(e.x, e.y) else tap(e.x, e.y)
                        } else speed?.let { it.addMovement(e); it.computeCurrentVelocity(1000); sky.fling(it.xVelocity, it.yVelocity, height()) }
                        return true
                    }
                }
                val c = centre(e)
                if (e.actionMasked == MotionEvent.ACTION_MOVE && c[3].toInt() == fingers) {
                    val dx = c[0] - x; val dy = c[1] - y; travelled += hypot(dx, dy); speed?.addMovement(e)
                    if (travelled >= 9 * d || pinched) { sky.drag(dx, dy, height()); if (fingers > 1 && span > 0 && c[2] > 0) sky.zoom(c[2] / span) }
                }
                x = c[0]; y = c[1]; span = c[2]; fingers = c[3].toInt()
                return true
            }
        }
    }
    return pointerInteropFilter { h.on(it) }
}

/** The night from sunset to sunrise. Drag anywhere on it to move through the night, or tap a spot to glide there. */
@Composable
private fun TimeBar(m: AstraModel, s: Session) {
    val clock = LocalClock.current; val n = s.night; val span = remember(n) { n.span() }; val p = palette
    val away = !m.live && m.date == m.today
    // its parts never change size: the slider must not move under the finger
    Row(Modifier.fillMaxWidth().clip(Pill).background(p.glass).border(1.dp, p.line, Pill).padding(4.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.width(94.dp).heightIn(min = 44.dp).clip(Pill).then(if (away) Modifier.background(p.raised).clickable(role = Role.Button) { m.goLive() } else Modifier), Arrangement.Center, Alignment.CenterHorizontally) {
            T(clock.time(m.time), Type.strong, lines = 1)
            T(if (m.live) "Now" else if (away) "Back to now" else dayName(m.date), Type.label, if (away) p.sun else p.ink3, lines = 1)
        }
        Spacer(Modifier.width(10.dp))
        Canvas(Modifier.weight(1f).height(44.dp).timeDrag(span, { m.time }, { m.choose(it) }).semantics { contentDescription = "Time of night, ${clock.time(m.time)}" }) {
            val h = 8.dp.toPx(); val y = size.height / 2; val r = 9.dp.toPx()
            drawRoundRect(nightBrush(n, p, size.width), Offset(0f, y - h / 2), Size(size.width, h), CornerRadius(h)); drawRoundRect(p.line, Offset(0f, y - h / 2), Size(size.width, h), CornerRadius(h))
            fun x(t: Long) = ((t - span.first).toFloat() / (span.last - span.first)).coerceIn(0f, 1f) * size.width
            drawRoundRect(p.ink.copy(alpha = 0.16f), Offset(x(n.window.first), y - h / 2), Size(x(n.window.last) - x(n.window.first), h), CornerRadius(h))
            drawCircle(p.ink, r, Offset(x(m.time).coerceIn(r, size.width - r), y))
        }
        Spacer(Modifier.width(14.dp))
    }
}

/** Moves the time by how far the finger goes, not to where it lands, and glides there frame by frame (see [Glide]) */
@Composable
private fun Modifier.timeDrag(span: LongRange, time: () -> Long, onTime: (Long) -> Unit): Modifier {
    val scope = rememberCoroutineScope(); val set by rememberUpdatedState(onTime); val get by rememberUpdatedState(time)
    return pointerInput(span) {
        var goal = 0.0; var glide: Job? = null
        fun head(to: Double) {
            goal = to.coerceIn(span.first.toDouble(), span.last.toDouble())
            if (glide?.isActive == true) return
            glide = scope.launch {
                var at = get().toDouble(); var shown = get(); var last = withFrameNanos { it }
                while (true) {
                    val now = withFrameNanos { it }
                    // the clock went back to now, or another night was chosen: let go
                    if (abs(get() - shown) > 2000) break
                    at = Glide.step(at, goal, ((now - last) / 1e9).coerceAtMost(0.05)); last = now
                    val there = abs(goal - at) < 1000; shown = (if (there) goal else at).toLong(); set(shown)
                    if (there) break
                }
            }
        }
        awaitEachGesture {
            val down = awaitFirstDown(); down.consume(); glide?.cancel()
            val from = get().coerceIn(span).toDouble(); val perPx = (span.last - span.first).toDouble() / size.width
            var reach = 0f
            while (true) {
                val c = awaitPointerEvent().changes.firstOrNull { it.id == down.id } ?: break
                val d = c.position.x - down.position.x; reach = maxOf(reach, abs(d)); c.consume()
                if (!c.pressed) {
                    if (reach < 4.dp.toPx() && c.uptimeMillis - down.uptimeMillis < 300) head(span.first + perPx * down.position.x)
                    break
                }
                if (reach >= 1.dp.toPx()) head(from + Glide.weighted((d / density).toDouble()) * density * perPx)
            }
        }
    }
}

@Composable
private fun SelectedCard(m: AstraModel, s: Session, key: String) {
    val now by produceState<Ranked?>(null, key, s) { snapshotFlow { m.time / 60000 }.collect { value = withContext(Dispatchers.Default) { val n = s.snapshot(m.time); s.find(key, n)?.let { t -> s.rank(t, n) } } } }
    val r = now?.takeIf { it.key == key }; val p = palette; val clock = LocalClock.current
    Column(Modifier.fillMaxWidth().clip(CardShape).background(p.glass).border(1.dp, p.line, CardShape).clickable(role = Role.Button, onClickLabel = "Open details") { m.opened = key }.padding(start = 16.dp, end = 6.dp, top = 8.dp, bottom = 14.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            T(r?.target?.name ?: " ", Type.heading, modifier = Modifier.weight(1f), lines = 1)
            RoundButton(Icons.Aim, "Centre it") { scope(m, s, key) }
            RoundButton(Icons.Close, "Close") { m.selected = null }
        }
        if (r != null) {
            T(listOfNotNull(typeName(r.target).takeIf { r.target.kind != Kind.MOON }, magnitude(r.target.mag)?.let { "mag $it" }, r.target.a?.let { fmtSize(it) }).joinToString(" · "), Type.small, p.ink3, lines = 1)
            Row(Modifier.fillMaxWidth().padding(top = 8.dp, end = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    T(place(r.now.alt, r.now.az).replaceFirstChar { it.uppercase() } + (if (r.now.alt > 0 && !m.open.sees(r.now.alt, r.now.az)) ", outside your view" else r.now.cloud?.takeIf { it > 0.4 && r.now.alt > 0 }?.let { ", ${fmt(it * 100)}% cloud" } ?: ""), Type.small, p.ink2, lines = 1)
                    r.best?.let { T("Best at ${clock.time(it.t)}, ${fmt(it.alt)}° up", Type.small, p.ink2, lines = 1) }
                }
                r.best?.let { EffortMark(it.verdict) }; Spacer(Modifier.width(10.dp)); Glyph(Icons.Next, null, size = 18.dp, tint = p.ink3)
            }
        }
    }
}
/** Centres the object with the gear's frame filling most of the view; a second tap goes in close on the object itself */
private fun scope(m: AstraModel, s: Session, key: String) {
    val n = s.snapshot(m.time); val t = s.find(key, n) ?: return; val g = m.gear
    val field = if (g.isImaging) g.field!!.h * 3.2 else if (g.optic.kind == OpticKind.EYE) 40.0 else g.magnifications.first().tfov * 2.4
    val wide = clamp(kotlin.math.max(field, (t.a ?: 0.0) / 60 * 2.5), 0.5, 60.0)
    val size = t.a?.div(60) ?: if (t.kind == Kind.PLANET || t.kind == Kind.MOON) (t.diam ?: 0.0) / 3600 else 0.0
    val close = clamp(size * 3.2, 0.4, wide)
    m.sky.follow = false
    m.sky.aim(worldToAltAz(refracted(HOR2WORLD * (n.frame.toHor * t.vec))), if (size > 0 && m.sky.locked && kotlin.math.abs(m.sky.fov / wide - 1) < 0.05) close else wide)
}

@Composable
private fun LayerSheet(m: AstraModel, onClose: () -> Unit) = Sheet("What to show", onClose) {
    val l = m.layers
    Column(Modifier.heightIn(max = 560.dp).verticalScroll(rememberScrollState()).padding(horizontal = 20.dp)) {
        Segments(listOf(SkyLight.REAL to "Real sky", SkyLight.NO_CITY to "No city light", SkyLight.PERFECT to "Perfect"), l.light) { m.choose(l.copy(light = it)) }
        T(when (l.light) {
            SkyLight.REAL -> "As it looks from your place."
            SkyLight.NO_CITY -> "As if every town light were off."
            SkyLight.PERFECT -> "No town light, moonlight, haze or cloud."
        }, Type.small, palette.ink3, Modifier.padding(start = 4.dp, top = 8.dp, bottom = 8.dp))
        Switch("My view", m.open.on, "Grays out what you can't see") { on -> if (on && m.myView == null) { onClose(); m.editView() } else m.useView(on) }
        if (m.open.on) SolidButton("Edit my view", Modifier.fillMaxWidth().padding(vertical = 6.dp), Icons.Skyline, quiet = true) { onClose(); m.editView() }
        Rule(Modifier.padding(vertical = 6.dp))
        Switch("Constellations", l.constellations) { m.choose(l.copy(constellations = it)) }
        Switch("Names", l.labels) { m.choose(l.copy(labels = it)) }
        Switch("Clouds", l.clouds) { m.choose(l.copy(clouds = it)) }
        Switch("My gear's frame", l.frame, "What fits in one picture") { m.choose(l.copy(frame = it)) }
        Switch("Grid", l.grid) { m.choose(l.copy(grid = it)) }
    }
}

@Composable
private fun SkySearch(m: AstraModel, s: Session, onClose: () -> Unit) {
    var query by remember { mutableStateOf("") }
    val found by produceState<List<Pair<Target, AltAz>>>(emptyList(), query, s) {
        delay(80); val f = fold(query)
        value = withContext(Dispatchers.Default) {
            val n = s.snapshot(m.time); val solar = n.solarTargets()
            (if (f.isEmpty()) solar.filter { (it.mag ?: 9.0) < 2.5 } + m.highlights.map { it.target }.filter { it.body == null } else solar.filter { it.fold.contains(f) } + (m.catalog?.search(query, 30) ?: emptyList())).map { it to n.frame.altAz(it.vec) }
        }
    }
    Column(Modifier.fillMaxSize().background(androidx.compose.ui.graphics.Color.Black).clickable(remember { androidx.compose.foundation.interaction.MutableInteractionSource() }, null) {}.statusBarsPadding().padding(top = 8.dp)) {
        Row(Modifier.padding(start = 4.dp, end = 16.dp), verticalAlignment = Alignment.CenterVertically) {
            RoundButton(Icons.Back, "Back", onClick = onClose); Field(query, "Find in the sky", icon = Icons.Search) { query = it }
        }
        androidx.compose.foundation.lazy.LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(vertical = 8.dp)) {
            items(found.size) { i -> val (t, h) = found[i]; Choice(t.name, "${typeName(t)} · " + if (h.alt > 0) "${fmt(h.alt)}° up" + (if (m.open.sees(h.alt, h.az)) "" else ", outside your view") else "below the horizon", false) { onClose(); m.showInSky(t.key) } }
        }
    }
}

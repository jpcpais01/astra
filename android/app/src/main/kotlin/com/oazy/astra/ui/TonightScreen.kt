package com.oazy.astra.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.oazy.astra.AstraModel
import com.oazy.astra.Tab
import com.oazy.astra.WeatherState
import com.oazy.astra.core.*
import com.oazy.astra.core.Target
import kotlin.math.max
import kotlin.math.roundToInt

@Composable
fun TonightScreen(m: AstraModel, onAbout: () -> Unit) = Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).statusBarsPadding().padding(horizontal = 16.dp).padding(bottom = 24.dp)) {
    Row(Modifier.fillMaxWidth().padding(top = 6.dp), verticalAlignment = Alignment.CenterVertically) {
        Row(Modifier.weight(1f)) {
            Row(Modifier.clip(Pill).clickable(role = Role.Button, onClickLabel = "Change place") { m.picking = true }.heightIn(min = 48.dp).padding(end = 12.dp), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) {
                Glyph(Icons.Pin, null, size = 20.dp, tint = palette.ink3)
                T(m.site?.name ?: "", Type.strong, lines = 1, modifier = Modifier.weight(1f, false))
                Glyph(Icons.Down, null, size = 16.dp, tint = palette.ink3)
            }
        }
        RoundButton(Icons.Night, "Night vision", on = m.red) { m.nightVision(!m.red) }
        RoundButton(Icons.Info, "About Astra", onClick = onAbout)
    }
    val s = m.session
    Row(Modifier.fillMaxWidth().padding(top = 10.dp), Arrangement.SpaceBetween, Alignment.CenterVertically) {
        RoundButton(Icons.Back, "Previous night", Modifier.offset(x = (-12).dp).alpha(if (m.date > m.today) 1f else 0.25f)) { if (m.date > m.today) m.plan(m.date.minusDays(1)) }
        T(if (m.date == m.today) "Tonight, ${dayName(m.date)}" else dayName(m.date), Type.strong, palette.ink2, lines = 1)
        RoundButton(Icons.Next, "Next night", Modifier.offset(x = 12.dp).alpha(if (m.date < m.today.plusDays(180)) 1f else 0.25f)) { if (m.date < m.today.plusDays(180)) m.plan(m.date.plusDays(1)) }
    }
    if (s == null || s.night.date != m.date) { Loading("Reading the sky"); return@Column }
    Hero(m, s)
    // only worth saying when the phone's own clock disagrees
    if (LocalClock.current.away(m.time)) T("Times are local to ${s.site.name}.", Type.small, palette.ink3, Modifier.align(Alignment.CenterHorizontally).padding(bottom = 16.dp))
    NightCard(m, s)
    Tiles(m, s)
    Highlights(m, s)
    if (m.outlooks.size > 1) Week(m)
}

@Composable
fun Loading(text: String) = Box(Modifier.fillMaxWidth().height(260.dp), contentAlignment = Alignment.Center) { T(text, Type.small, palette.ink3) }

@Composable
private fun Hero(m: AstraModel, s: Session) {
    val o = m.outlook ?: return; val n = s.night; val clear = o.clear; val cloud = o.cloud; val clock = LocalClock.current
    val moonUp = n.darkHours > 0 && n.moonFreeHours < n.darkHours * 0.5 && n.moonLit > 0.35
    val word = when { o.cloud != null -> o.word; !n.hasDarkness -> "No full darkness"; moonUp -> "Moonlit"; else -> "Dark sky" }
    val sky = when {
        cloud == null && m.weatherState == WeatherState.LOADING -> "Fetching the forecast."
        cloud == null && m.weather == null -> "No forecast right now, so clouds aren't counted."
        cloud == null -> "Too far ahead for a cloud forecast."
        clear != null && clear.last - clear.first > (n.window.last - n.window.first) * 0.9 -> "Clear all night."
        clear != null -> "Clear from ${clock.range(clear)}."
        cloud > 0.6 -> "Cloudy most of the night."
        else -> "Clouds come and go."
    }
    val dark = if (n.hasDarkness) "Fully dark from ${clock.range(n.window)}." else "The Sun never drops far enough for full darkness. Darkest around ${clock.time(n.middle)}."
    Column(Modifier.fillMaxWidth().padding(top = 6.dp, bottom = 20.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        T(word, Type.hero.copy(textAlign = androidx.compose.ui.text.style.TextAlign.Center), if (o.cloud != null) palette.grade(o.grade) else palette.ink)
        Spacer(Modifier.height(8.dp))
        T("$sky $dark", Type.body.copy(textAlign = androidx.compose.ui.text.style.TextAlign.Center), palette.ink2, Modifier.widthIn(max = 330.dp))
        if (m.weatherState == WeatherState.OFFLINE || m.weatherState == WeatherState.STALE) SolidButton(if (m.weather == null) "Try the forecast again" else "Update the forecast", Modifier.padding(top = 14.dp), Icons.Refresh, quiet = true) { m.refreshWeather() }
    }
}

@Composable
private fun NightCard(m: AstraModel, s: Session) {
    var probe by remember(s.night) { mutableStateOf<Long?>(null) }
    val clock = LocalClock.current; val n = s.night
    val t = probe ?: if (m.time in n.span()) m.time else o(m, n)
    val h = m.weather?.at(t); val dew = h != null && h.temp - h.dew < 2.5
    Panel(Modifier.fillMaxWidth(), padding = 14.dp) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 4.dp), Arrangement.SpaceBetween, Alignment.CenterVertically) {
            T(clock.time(t) + if (probe == null && m.live && t == m.time) " now" else "", Type.strong)
            T(if (h != null) "${fmt(h.cloud)}% cloud · ${fmt(h.temp)}° · ${fmt(h.wind)} km/h" else moonLine(n, t), Type.small, palette.ink2, lines = 1)
        }
        if (dew) T("Dew likely, so warm your optics.", Type.small, palette.sun, Modifier.padding(horizontal = 4.dp, vertical = 2.dp))
        Spacer(Modifier.height(10.dp))
        NightChart(n, m.weather, m.time, probe = probe, label = "Clouds and Moon through the night. Drag to see each hour.") { probe = it }
        Row(Modifier.padding(start = 4.dp, top = 8.dp), Arrangement.spacedBy(16.dp)) {
            if (m.weather != null) Key(palette.cloud, "Cloud cover")
            Key(palette.moon, "Moon height")
            if (m.live && m.time in n.span()) Key(palette.sun, "Now")
        }
    }
}
private fun o(m: AstraModel, n: Night) = m.outlook?.clear?.first ?: n.window.first
private fun moonLine(n: Night, t: Long): String { val a = n.samples.minBy { kotlin.math.abs(it.t - t) }.moonAlt; return if (a > 0) "Moon ${fmt(a)}° up" else "Moon is down" }
@Composable
private fun Key(c: androidx.compose.ui.graphics.Color, text: String) = Row(verticalAlignment = Alignment.CenterVertically) {
    Box(Modifier.size(8.dp).clip(Pill).background(c)); Spacer(Modifier.width(6.dp)); T(text, Type.label, palette.ink3)
}

@Composable
private fun Tiles(m: AstraModel, s: Session) {
    val n = s.night; val clock = LocalClock.current
    val mid = remember(s) { s.snapshot((n.window.first + n.window.last) / 2) }
    val dark = remember(s) { (0..8).mapNotNull { s.weather?.at(n.window.first + (n.window.last - n.window.first) * it / 8) } }
    val rise = n.moonrise; val set = n.moonset
    val moon = when {
        rise != null && set != null -> if (rise < set) "Rises ${clock.time(rise)}" else "Sets ${clock.time(set)}"
        set != null -> "Sets ${clock.time(set)}"; rise != null -> "Rises ${clock.time(rise)}"; else -> "${(n.moonLit * 100).roundToInt()}% lit"
    }
    val b = bortle(s.sqm)
    Column(Modifier.padding(top = 10.dp), Arrangement.spacedBy(10.dp)) {
        Row(Modifier.height(IntrinsicSize.Min), Arrangement.spacedBy(10.dp)) {
            val c = m.outlook?.cloud
            Tile("Clouds", if (c != null) "${(c * 100).roundToInt()}%" else "–", if (c == null) "No forecast" else when { c < 0.15 -> "Clear"; c < 0.4 -> "Mostly clear"; c < 0.7 -> "Partly cloudy"; else -> "Cloudy" }, Modifier.weight(1f)) { Glyph(Icons.Cloud, null, tint = palette.ink3) }
            val see = dark.map { it.seeing }.average()
            Tile("Seeing", if (dark.isEmpty()) "–" else "${fmt(see, 1)}″", if (dark.isEmpty()) "No forecast" else "${seeingWord(see)} steadiness", Modifier.weight(1f)) { Glyph(Icons.Wind, null, tint = palette.ink3) }
        }
        Row(Modifier.height(IntrinsicSize.Min), Arrangement.spacedBy(10.dp)) {
            Tile("Moon", "${(n.moonLit * 100).roundToInt()}%", "${moonPhaseName(n.moonPhase)}. $moon", Modifier.weight(1f)) { MoonIcon(n.moonPhase, 22.dp, south = s.site.lat < 0) }
            Tile("Dark sky", "Bortle $b", "${BORTLE_NAMES[b]}. Stars to mag ${fmt(max(0.0, mid.nelm), 1)}", Modifier.weight(1f)) { Glyph(Icons.Stars, null, tint = palette.ink3) }
        }
    }
}
@Composable
private fun Tile(title: String, value: String, note: String, modifier: Modifier, icon: @Composable () -> Unit) = Panel(modifier.fillMaxHeight(), padding = 16.dp) {
    Row(verticalAlignment = Alignment.CenterVertically) { T(title, Type.small, palette.ink3, Modifier.weight(1f)); icon() }
    Spacer(Modifier.height(8.dp)); T(value, Type.figure, lines = 1); Spacer(Modifier.height(4.dp)); T(note, Type.small, palette.ink2)
}

@Composable
private fun Highlights(m: AstraModel, s: Session) {
    Heading(if (m.date == m.today) "Best tonight" else "Best that night", Modifier.padding(top = 22.dp), "See all") { m.tab = Tab.TARGETS }
    Row(Modifier.clip(Pill).clickable(role = Role.Button) { m.tab = Tab.GEAR }.heightIn(min = 36.dp).padding(end = 10.dp), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) {
        Glyph(Icons.Scope, null, size = 18.dp, tint = palette.ink3); T("With ${s.gear.name}", Type.small, palette.ink2, lines = 1); T("Change", Type.small, palette.ink3)
    }
    if (s.open.on) T("Timed for when each one crosses your view", Type.small, palette.ink3)
    Spacer(Modifier.height(8.dp))
    if (m.highlights.isEmpty()) { Panel(Modifier.fillMaxWidth()) { T(if (m.ranked.isEmpty()) "Judging ${m.catalog?.planned?.size ?: ""} targets for this night." else if (s.open.on) "Nothing stands out in your view with this gear. Try another night, or widen My view in Sky." else "Nothing stands out with this gear. Try another night, or see all targets.", Type.body, palette.ink2) }; return }
    val snap = remember(s, m.time / 600000) { s.snapshot(m.time) }
    Panel(Modifier.fillMaxWidth(), padding = 0.dp) { m.highlights.take(6).forEachIndexed { i, r -> if (i > 0) Rule(Modifier.padding(start = 94.dp)); TargetRow(m, r, snap, false) { m.opened = r.key } } }
}

@Composable
private fun Week(m: AstraModel) {
    Heading("Next nights", Modifier.padding(top = 22.dp))
    Panel(Modifier.fillMaxWidth(), padding = 8.dp) {
        Row(Modifier.fillMaxWidth()) {
            for (o in m.outlooks) {
                val on = o.date == m.date; val p = palette
                Column(
                    Modifier.weight(1f).clip(TileShape).background(if (on) p.raised else p.card).clickable(role = Role.Button) { m.plan(o.date) }.padding(vertical = 12.dp).semantics { contentDescription = "${dayName(o.date)}, ${if (o.cloud == null) "no forecast" else o.word}" },
                    Arrangement.spacedBy(8.dp), Alignment.CenterHorizontally,
                ) {
                    T(dayName(o.date).take(3), Type.label, if (on) p.ink else p.ink3, lines = 1)
                    Canvas(Modifier.size(10.dp, 52.dp)) {
                        val r = CornerRadius(size.width / 2)
                        drawRoundRect(p.line, cornerRadius = r)
                        if (o.cloud != null) { val h = max(size.width, size.height * o.score / 100); drawRoundRect(p.grade(o.grade), Offset(0f, size.height - h), Size(size.width, h), r) }
                    }
                    MoonIcon(o.moonPhase, 14.dp, south = (m.site?.lat ?: 0.0) < 0)
                }
            }
        }
        T("Taller bars are better nights: clear, steady and moonless.", Type.label, palette.ink3, Modifier.padding(horizontal = 10.dp, vertical = 8.dp))
    }
}

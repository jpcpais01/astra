package com.oazy.astra.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.selection.selectable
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
import androidx.compose.ui.platform.LocalDensity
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
    if (m.outlooks.size > 1) Week(m)
    if (s == null || s.night.date != m.date) { Loading("Reading the sky"); return@Column }
    Hero(m, s)
    // only worth saying when the phone's own clock disagrees
    if (LocalClock.current.away(m.now)) T("Times are local to ${s.site.name}.", Type.small, palette.ink3, Modifier.align(Alignment.CenterHorizontally).padding(bottom = 16.dp))
    NightCard(m, s)
    Highlights(m, s)
    Tiles(s)
}

@Composable
fun Loading(text: String) = Box(Modifier.fillMaxWidth().height(260.dp), contentAlignment = Alignment.Center) { T(text, Type.small, palette.ink3) }

@Composable
private fun Hero(m: AstraModel, s: Session) {
    val o = m.outlook ?: return; val n = s.night; val clear = o.clear; val cloud = o.cloud; val clock = LocalClock.current
    val word = when { cloud == null -> if (m.date == m.today) "Tonight" else dayName(m.date); cloud < 0.15 -> "Clear"; cloud < 0.4 -> "Mostly clear"; cloud < 0.7 -> "Partly cloudy"; else -> "Cloudy" }
    val sky = when {
        cloud == null && m.weatherState == WeatherState.LOADING -> "Fetching the forecast."
        cloud == null && m.weather == null -> "No forecast right now, so clouds aren't counted."
        cloud == null -> "Too far ahead for a cloud forecast."
        clear != null && clear.last - clear.first > (n.window.last - n.window.first) * 0.9 -> "Clear all night."
        clear != null -> "Clear from ${clock.range(clear)}."
        cloud > 0.6 -> "Cloudy most of the night."
        else -> "Clouds come and go."
    }
    val dark = if (n.hasDarkness) "Dark from ${clock.range(n.window)}." else "It never gets fully dark. Darkest around ${clock.time(n.middle)}."
    Column(Modifier.fillMaxWidth().padding(top = 6.dp, bottom = 20.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        T(word, Type.hero.copy(textAlign = androidx.compose.ui.text.style.TextAlign.Center), palette.ink)
        Spacer(Modifier.height(8.dp))
        T("$sky\n$dark", Type.body.copy(textAlign = androidx.compose.ui.text.style.TextAlign.Center), palette.ink2, Modifier.widthIn(max = 330.dp))
        if (m.weatherState == WeatherState.OFFLINE || m.weatherState == WeatherState.STALE) SolidButton(if (m.weather == null) "Try the forecast again" else "Update the forecast", Modifier.padding(top = 14.dp), Icons.Refresh, quiet = true) { m.refreshWeather() }
    }
}

@Composable
private fun NightCard(m: AstraModel, s: Session) {
    val n = s.night; val now = m.now.takeIf { m.date == m.today && it in n.span() }
    val h = m.weather?.at(now ?: n.middle); val dew = h != null && h.temp - h.dew < 2.5
    Panel(Modifier.fillMaxWidth(), padding = 14.dp) {
        NightChart(n, m.weather, now, label = "Clouds and the Moon's height through the night")
        Row(Modifier.padding(start = 4.dp, top = 8.dp), Arrangement.spacedBy(16.dp)) {
            if (m.weather != null) Key(palette.cloud, "Clouds")
            Key(palette.moon, "Moon")
            if (now != null) Key(palette.sun, "Now")
        }
        if (h != null) T("${fmt(h.temp)}°, wind ${fmt(h.wind)} km/h." + if (dew) " Dew is likely, so warm your optics." else "", Type.small, palette.ink2, Modifier.padding(start = 4.dp, top = 8.dp))
    }
}
@Composable
fun Key(c: androidx.compose.ui.graphics.Color, text: String) = Row(verticalAlignment = Alignment.CenterVertically) {
    Box(Modifier.size(8.dp).clip(Pill).background(c)); Spacer(Modifier.width(6.dp)); T(text, Type.label, palette.ink3)
}

@Composable
private fun Tiles(s: Session) {
    val n = s.night; val clock = LocalClock.current; val rise = n.moonrise; val set = n.moonset
    val moon = when {
        rise != null && set != null -> if (rise < set) "Rises at ${clock.time(rise)}" else "Sets at ${clock.time(set)}"
        set != null -> "Sets at ${clock.time(set)}"; rise != null -> "Rises at ${clock.time(rise)}"; else -> moonPhaseName(n.moonPhase)
    }
    val b = bortle(s.sqm)
    Row(Modifier.padding(top = 14.dp).height(IntrinsicSize.Min), Arrangement.spacedBy(10.dp)) {
        Tile("Moon", "${(n.moonLit * 100).roundToInt()}% lit", moon, Modifier.weight(1f)) { MoonIcon(n.moonPhase, 22.dp, south = s.site.lat < 0) }
        Tile("Light pollution", when { b <= 3 -> "Very low"; b == 4 -> "Low"; b <= 6 -> "Medium"; b <= 7 -> "High"; else -> "Very high" }, "Bortle $b of 9", Modifier.weight(1f)) { Glyph(Icons.Stars, null, tint = palette.ink3) }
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
        Glyph(Icons.Scope, null, size = 18.dp, tint = palette.ink3); T(if (s.gear.isImaging) "How long to shoot with ${s.gear.name}" else "With ${s.gear.name}", Type.small, palette.ink2, lines = 1); T("Change", Type.small, palette.ink3)
    }
    Spacer(Modifier.height(8.dp))
    if (m.highlights.isEmpty()) { Panel(Modifier.fillMaxWidth()) { T(if (m.ranked.isEmpty()) "Working out what's up." else if (s.open.on) "Nothing stands out in your view with this gear. Try another night, or widen My view in Sky." else "Nothing stands out with this gear. Try another night, or see all targets.", Type.body, palette.ink2) }; return }
    val snap = remember(s, m.moment / 600000) { s.snapshot(m.moment) }
    Panel(Modifier.fillMaxWidth(), padding = 0.dp) { m.highlights.take(6).forEachIndexed { i, r -> if (i > 0) Rule(Modifier.padding(start = 94.dp)); TargetRow(m, r, snap) { m.opened = r.key } } }
}

/** Seven nights to choose from, each with how clear it will be */
@Composable
private fun Week(m: AstraModel) = BoxWithConstraints(Modifier.fillMaxWidth().padding(top = 10.dp)) {
    val p = palette
    // the date goes beside the day where there's room, else under it
    val beside = maxWidth / LocalDensity.current.fontScale >= 335.dp
    Row(Modifier.fillMaxWidth(), Arrangement.SpaceBetween) {
    for (o in m.outlooks) {
        val on = o.date == m.date; val clear = o.cloud?.let { 1 - it }
        Column(
            (if (beside) Modifier else Modifier.weight(1f)).clip(TileShape).background(if (on) p.raised else androidx.compose.ui.graphics.Color.Transparent).selectable(on, role = Role.RadioButton) { m.plan(o.date) }.padding(horizontal = if (beside) 6.dp else 0.dp, vertical = 10.dp).semantics { contentDescription = "${dayName(o.date)} ${o.date.dayOfMonth}" + (clear?.let { ", ${(it * 100).roundToInt()}% clear" } ?: "") },
            Arrangement.spacedBy(8.dp), Alignment.CenterHorizontally,
        ) {
            val day = @Composable { T(if (o.date == m.today) "Today" else dayName(o.date).take(3), Type.label, if (on) p.ink else p.ink2, lines = 1) }
            val number = @Composable { T("${o.date.dayOfMonth}", Type.label.copy(fontSize = Type.label.fontSize * 0.88f), if (on) p.ink2 else p.ink3, lines = 1) }
            if (beside) Row(horizontalArrangement = Arrangement.spacedBy(3.dp)) { Box(Modifier.alignByBaseline()) { day() }; Box(Modifier.alignByBaseline()) { number() } }
            else Column(horizontalAlignment = Alignment.CenterHorizontally) { day(); number() }
            Canvas(Modifier.size(24.dp, 4.dp)) {
                val r = CornerRadius(size.height / 2); drawRoundRect(p.line, cornerRadius = r)
                if (clear != null && clear > 0.05) drawRoundRect(if (on) p.ink else p.ink2, size = Size(max(size.height, size.width * clear.toFloat()), size.height), cornerRadius = r)
            }
        }
    }
    }
}

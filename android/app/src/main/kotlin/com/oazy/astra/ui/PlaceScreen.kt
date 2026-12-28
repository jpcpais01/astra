package com.oazy.astra.ui

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import com.oazy.astra.AstraModel
import com.oazy.astra.core.*
import com.oazy.astra.core.Target
import com.oazy.astra.data.Locator
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** Where you observe from. Also the very first screen. */
@Composable
fun PlaceScreen(m: AstraModel) {
    val first = m.site == null
    var query by remember { mutableStateOf("") }; var message by remember { mutableStateOf<String?>(null) }
    fun locate() = m.locate { ok -> if (!ok) message = "No position yet. Check that location is on, or search for your town." }
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { r -> if (r.values.any { it }) locate() else message = "Without location, search for your town below." }
    val found by produceState<List<City>>(emptyList(), query, m.cities) {
        val q = fold(query); val c = m.cities
        // the list runs from the largest city down, so prefix matches come out in the expected order
        value = if (q.length < 2) emptyList() else withContext(Dispatchers.Default) { (c.asSequence().filter { it.fold.startsWith(q) } + c.asSequence().filter { !it.fold.startsWith(q) && it.fold.contains(q) }).take(30).toList() }
    }
    val dark by produceState<List<Pair<LightPollution.DarkSite, String>>>(emptyList(), m.site, m.lightPollution, m.cities) {
        val s = m.site; val l = m.lightPollution
        value = if (s == null || l == null || m.cities.isEmpty()) emptyList() else withContext(Dispatchers.Default) { l.darkSites(s.lat, s.lon).map { d -> d to (m.nearest(d.lat, d.lon)?.first?.name?.let { "Near $it" } ?: "${fmt(d.lat, 2)}°, ${fmt(d.lon, 2)}°") } }
    }
    val cat = m.catalog
    if (first && cat != null) Canvas(Modifier.fillMaxSize().background(Color.Black)) { cat.fixed("dso:NGC1976")?.let { starField(cat, it.copy(a = null), 34.0, null) }; drawRect(Color.Black.copy(alpha = 0.35f)) }
    Column(Modifier.fillMaxSize().then(if (first) Modifier else Modifier.background(Color.Black)).statusBarsPadding().imePadding().padding(horizontal = 16.dp)) {
        if (first) {
            Spacer(Modifier.height(44.dp))
            T("Astra", Type.hero.copy(fontSize = Type.hero.fontSize * 1.25f, lineHeight = Type.hero.lineHeight * 1.25f), modifier = Modifier.padding(horizontal = 4.dp))
            T("Know what's worth observing tonight. Start with where you are.", Type.body, palette.ink2, Modifier.padding(horizontal = 4.dp).padding(top = 8.dp, bottom = 24.dp))
        } else Row(Modifier.fillMaxWidth().padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
            RoundButton(Icons.Back, "Back", Modifier.offset(x = (-10).dp)) { m.picking = false }
            T("Observing place", Type.heading)
        }
        SolidButton(if (m.locating) "Finding you" else "Use my location", Modifier.fillMaxWidth(), Icons.Locate, enabled = !m.locating) { message = null; if (m.canLocate) locate() else ask.launch(Locator.PERMISSIONS) }
        Spacer(Modifier.height(10.dp))
        Field(query, "Search for a town", icon = Icons.Search) { query = it }
        message?.let { T(it, Type.small, palette.ink2, Modifier.padding(horizontal = 6.dp, vertical = 12.dp)) }
        LazyColumn(Modifier.weight(1f).padding(top = 8.dp), contentPadding = PaddingValues(bottom = 40.dp)) {
            if (query.trim().length >= 2) {
                items(found) { c -> Choice(c.name, country(c) + if (found.count { it.name == c.name && it.country == c.country } > 1) " · ${coordinates(c)}" else "", false) { m.moveTo(c) } }
                if (found.isEmpty() && m.cities.isNotEmpty()) item { T("No town by that name. Try the nearest larger one.", Type.small, palette.ink3, Modifier.padding(16.dp)) }
            } else if (dark.isNotEmpty()) {
                item { Heading("Darker skies nearby", Modifier.padding(start = 4.dp, top = 12.dp)); T("Estimated from satellite night-light data.", Type.small, palette.ink3, Modifier.padding(start = 4.dp, bottom = 6.dp)) }
                items(dark) { (d, name) -> Choice(name, "${fmt(d.km)} km away · Bortle ${bortle(d.sqm)}", false) { m.moveTo(d.lat, d.lon) } }
            }
        }
    }
}
private fun country(c: City): String = java.util.Locale.Builder().setRegion(c.country).build().getDisplayCountry(java.util.Locale.ENGLISH).ifEmpty { c.country }
private fun coordinates(c: City) = "${fmt(kotlin.math.abs(c.lat), 1)}°${if (c.lat < 0) "S" else "N"} ${fmt(kotlin.math.abs(c.lon), 1)}°${if (c.lon < 0) "W" else "E"}"

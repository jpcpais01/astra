package com.oazy.astra.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import com.oazy.astra.AstraModel
import com.oazy.astra.core.*
import com.oazy.astra.core.Target
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext

private enum class Sort(val label: String) { TONIGHT("Tonight"), SAVED("Saved") }
private enum class Family(val label: String, val types: Set<String>) {
    ALL("All", emptySet()), SOLAR("Planets", setOf("moon", "planet")), GALAXIES("Galaxies", setOf("galaxy", "galaxy-group")),
    NEBULAE("Nebulae", setOf("nebula", "reflection", "planetary", "remnant", "dark", "cluster+neb")), CLUSTERS("Clusters", setOf("open", "globular", "cluster+neb")),
}

@Composable
fun TargetsScreen(m: AstraModel) {
    var query by rememberSaveable { mutableStateOf("") }
    var sort by rememberSaveable { mutableStateOf(Sort.TONIGHT) }
    var family by rememberSaveable { mutableStateOf(Family.ALL) }
    val s = m.session; val list = rememberLazyListState()
    val snap = remember(s, m.moment / 600000) { s?.snapshot(m.moment) }
    val found by produceState<List<Ranked>>(emptyList(), query, s) {
        if (query.isBlank() || s == null) { value = emptyList(); return@produceState }
        delay(120)
        value = withContext(Dispatchers.Default) {
            val now = s.snapshot(m.moment); val f = fold(query)
            (now.solarTargets().filter { it.fold.contains(f) } + (m.catalog?.search(query) ?: emptyList())).map { s.rank(it, now) }
        }
    }
    val rows = remember(m.ranked, sort, family, m.saved, s) {
        val base = when (sort) {
            Sort.TONIGHT -> m.ranked.filter { it.best?.verdict?.possible == true && it.target.kind != Kind.STAR }
            Sort.SAVED -> m.saved.mapNotNull { k -> m.ranked(k) }.sortedByDescending { it.pick }
        }
        base.filter { family == Family.ALL || it.target.type in family.types }.take(200)
    }
    LaunchedEffect(sort, family, query) { list.scrollToItem(0) }
    val shown = if (query.isBlank()) rows else found
    Column(Modifier.fillMaxSize().statusBarsPadding()) {
        Column(Modifier.padding(horizontal = 16.dp).padding(top = 8.dp), Arrangement.spacedBy(10.dp)) {
            Field(query, "Search objects, like M42 or Jupiter", icon = Icons.Search) { query = it }
            if (query.isBlank()) {
                Segments(Sort.entries.map { it to if (it == Sort.TONIGHT && m.date != m.today) dayName(m.date) else it.label }, sort) { sort = it }
                Row(Modifier.fillMaxWidth()) {
                    for (f in Family.entries) {
                        val on = f == family
                        Column(Modifier.weight(1f).clip(RoundedCornerShape(10.dp)).selectable(on, role = Role.RadioButton) { family = f }.heightIn(min = 44.dp), Arrangement.Center, Alignment.CenterHorizontally) {
                            T(f.label, Type.label, if (on) palette.ink else palette.ink3, lines = 1)
                            Box(Modifier.padding(top = 5.dp).size(16.dp, 2.dp).clip(Pill).background(if (on) palette.ink else palette.line.copy(alpha = 0f)))
                        }
                    }
                }
            }
        }
        if (shown.isEmpty()) {
            val text = when {
                query.isNotBlank() -> "Nothing called “$query” in the catalogue."
                s == null || m.ranked.isEmpty() -> "Working out what's up tonight."
                sort == Sort.SAVED -> "Save targets with the ribbon on their page, and they'll be listed here."
                else -> if (m.open.on) "Nothing here crosses your view within reach of this gear tonight." else "Nothing here is within reach of this gear tonight."
            }
            Box(Modifier.fillMaxWidth().padding(horizontal = 40.dp, vertical = 70.dp), contentAlignment = Alignment.Center) { T(text, Type.body.copy(textAlign = androidx.compose.ui.text.style.TextAlign.Center), palette.ink3) }
        } else LazyColumn(Modifier.fillMaxSize(), list, contentPadding = PaddingValues(top = 6.dp, bottom = 24.dp)) {
            if (s != null && m.gear.isImaging && shown.any { it.best?.verdict?.minutes != null }) item { T("Best picks first, with how long to shoot under Bortle ${bortle(s.sqm)}.", Type.label, palette.ink3, Modifier.padding(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 4.dp)) }
            itemsIndexed(shown, key = { _, r -> r.key }) { i, r -> Column { if (i > 0) Rule(Modifier.padding(start = 94.dp)); TargetRow(m, r, snap) { m.opened = r.key } } }
        }
    }
}

@Composable
fun TargetRow(m: AstraModel, r: Ranked, snap: Snapshot?, onClick: () -> Unit) {
    val t = r.target; val clock = LocalClock.current; val best = r.best
    val up = m.date == m.today && r.now.alt > 10 && m.open.sees(r.now.alt, r.now.az) && (snap?.sun?.alt ?: 0.0) < -6
    Row(Modifier.fillMaxWidth().clickable(role = Role.Button, onClick = onClick).padding(horizontal = 16.dp, vertical = 11.dp), Arrangement.spacedBy(14.dp), Alignment.CenterVertically) {
        FramedPicture(m.net, m.catalog, t, snap, m.gear, 200, Modifier.size(64.dp).clip(RoundedCornerShape(10.dp)))
        Column(Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically) { T(t.name, Type.name, lines = 1, modifier = Modifier.weight(1f).padding(end = 8.dp)); if (best != null) EffortMark(best.verdict) }
            T(listOfNotNull(typeName(t).takeIf { it != t.name && t.kind != Kind.MOON }, if (t.kind == Kind.DSO) t.alias.substringBefore(" · ").ifEmpty { null } else t.alias.ifEmpty { null }).joinToString(" · "), Type.small, palette.ink3, lines = 1)
            T(if (best == null) if (m.open.on) "Not in your view" else "Not up tonight" else if (up && best.t < m.now) if (r.now.az > 180) "Up now, getting lower" else "Up now" else "${if (up) "Up now, best" else "Best"} at ${clock.time(best.t)}", Type.small, palette.ink2, lines = 1)
        }
    }
}
/** How long to shoot it, or how easy it is to see; the easier, the greener */
@Composable
fun EffortMark(v: Verdict) = T(v.label, Type.strong, effortColor(v.effort), lines = 1)
@Composable
fun effortColor(e: Effort) = when (e) { Effort.EASY -> palette.good; Effort.MEDIUM -> palette.ink; else -> palette.ink3 }

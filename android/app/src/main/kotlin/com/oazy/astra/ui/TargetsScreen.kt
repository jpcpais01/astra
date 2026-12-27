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

private enum class Sort(val label: String) { TONIGHT("Tonight"), NOW("Up now"), SAVED("Saved") }
private enum class Family(val label: String, val types: Set<String>) {
    ALL("All", emptySet()), SOLAR("Planets", setOf("moon", "planet")), GALAXIES("Galaxies", setOf("galaxy", "galaxy-group")),
    NEBULAE("Nebulae", setOf("nebula", "reflection", "planetary", "remnant", "dark", "cluster+neb")), CLUSTERS("Clusters", setOf("open", "globular", "cluster+neb")), STARS("Stars", setOf("star", "double", "asterism")),
}

@Composable
fun TargetsScreen(m: AstraModel) {
    var query by rememberSaveable { mutableStateOf("") }
    var sort by rememberSaveable { mutableStateOf(Sort.TONIGHT) }
    var family by rememberSaveable { mutableStateOf(Family.ALL) }
    val s = m.session; val list = rememberLazyListState()
    val snap = remember(s, m.time / 60000) { s?.snapshot(m.time) }
    val found by produceState<List<Ranked>>(emptyList(), query, s) {
        if (query.isBlank() || s == null) { value = emptyList(); return@produceState }
        delay(120)
        value = withContext(Dispatchers.Default) {
            val now = s.snapshot(m.time); val f = fold(query)
            (now.solarTargets().filter { it.fold.contains(f) } + (m.catalog?.search(query) ?: emptyList())).map { s.rank(it, now) }
        }
    }
    val rows = remember(m.ranked, sort, family, m.saved, s) {
        val base = when (sort) {
            Sort.TONIGHT -> m.ranked.filter { (it.best?.verdict?.grade ?: 0) > 0 }
            Sort.NOW -> m.ranked.filter { it.now.alt > 10 && s?.open?.sees(it.now.alt, it.now.az) != false && it.now.verdict.grade > 0 }.sortedByDescending { it.pick - (it.best?.verdict?.score ?: 0) + it.now.verdict.score }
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
                Segments(Sort.entries.map { it to it.label }, sort) { sort = it }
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
                s == null || m.ranked.isEmpty() -> "Judging every target for this night."
                sort == Sort.SAVED -> "Save targets with the ribbon on their page, and they'll be listed here."
                sort == Sort.NOW -> if (m.open.on) "Nothing here is in your view right now." else "Nothing here is well placed right now."
                else -> if (m.open.on) "Nothing here crosses your view within reach of this gear tonight." else "Nothing here is within reach of this gear tonight."
            }
            Box(Modifier.fillMaxWidth().padding(horizontal = 40.dp, vertical = 70.dp), contentAlignment = Alignment.Center) { T(text, Type.body.copy(textAlign = androidx.compose.ui.text.style.TextAlign.Center), palette.ink3) }
        } else LazyColumn(Modifier.fillMaxSize(), list, contentPadding = PaddingValues(top = 6.dp, bottom = 24.dp)) {
            itemsIndexed(shown, key = { _, r -> r.key }) { i, r -> Column { if (i > 0) Rule(Modifier.padding(start = 88.dp)); TargetRow(m, r, snap, sort == Sort.NOW && query.isBlank()) { m.opened = r.key } } }
        }
    }
}

@Composable
fun TargetRow(m: AstraModel, r: Ranked, snap: Snapshot?, now: Boolean, onClick: () -> Unit) {
    val t = r.target; val clock = LocalClock.current; val at = if (now) r.now else r.best
    Row(Modifier.fillMaxWidth().clickable(role = Role.Button, onClick = onClick).padding(horizontal = 16.dp, vertical = 11.dp), Arrangement.spacedBy(14.dp), Alignment.CenterVertically) {
        Thumb(m.net, m.catalog, t, snap, Modifier.size(58.dp).clip(if (t.kind == Kind.DSO) RoundedCornerShape(12.dp) else androidx.compose.ui.graphics.RectangleShape))
        Column(Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically) { T(t.name, Type.name, lines = 1, modifier = Modifier.weight(1f).padding(end = 8.dp)); if (at != null) GradeMark(at.verdict) }
            T(listOfNotNull(typeName(t).takeIf { it != t.name && t.kind != Kind.MOON }, if (t.kind == Kind.DSO) t.alias.substringBefore(" · ").ifEmpty { null } else t.alias.ifEmpty { null }).joinToString(" · "), Type.small, palette.ink3, lines = 1)
            T(if (at == null) if (m.open.on) "Not in your view this night" else "Stays below the horizon" else if (now) "${fmt(at.alt)}° up in the ${compass(at.az)}" else "Best at ${clock.time(at.t)}, ${fmt(at.alt)}° up", Type.small, palette.ink2, lines = 1)
        }
    }
}
@Composable
fun GradeMark(v: Verdict) = Column(horizontalAlignment = Alignment.End) {
    T(v.label, Type.small, palette.grade(v.grade), lines = 1)
    Row(Modifier.padding(top = 5.dp), Arrangement.spacedBy(3.dp)) { for (i in 1..5) Box(Modifier.size(7.dp, 3.dp).clip(Pill).background(if (i <= v.grade) palette.grade(v.grade) else palette.line)) }
}

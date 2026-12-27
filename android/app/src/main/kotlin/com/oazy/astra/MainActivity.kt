package com.oazy.astra

import android.os.Bundle
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.selectable
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import com.oazy.astra.core.zone
import com.oazy.astra.ui.*
import kotlinx.coroutines.delay

class MainActivity : ComponentActivity() {
    private val model by viewModels<AstraModel>()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val dark = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT)
        enableEdgeToEdge(dark, dark)
        setContent {
            val d = LocalDensity.current
            // very large system text is honoured up to the point where the layouts still fit a phone's width
            val most = (LocalConfiguration.current.screenWidthDp / 310f).coerceIn(1f, 1.25f)
            CompositionLocalProvider(LocalDensity provides Density(d.density, d.fontScale.coerceAtMost(most))) { AstraTheme(model.red) { App(model) } }
        }
    }
    override fun onResume() { super.onResume(); model.resume() }
}

@Composable
private fun App(m: AstraModel) {
    val site = m.site; val context = LocalContext.current
    LaunchedEffect(Unit) { while (true) { delay(1000); m.tick() } }
    CompositionLocalProvider(LocalClock provides remember(site?.zone) { Clock(context, site?.zone ?: java.time.ZoneId.systemDefault()) }) {
        Box(Modifier.fillMaxSize().background(Color.Black)) {
            if (site == null) { PlaceScreen(m); return@Box }
            var skyUsed by remember { mutableStateOf(false) }; if (m.tab == Tab.SKY) skyUsed = true
            var about by remember { mutableStateOf(false) }
            // the phone stays awake while you look at the sky or point it
            val window = (context as? android.app.Activity)?.window; val awake = m.tab == Tab.SKY
            DisposableEffect(awake) { if (awake) window?.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); onDispose { window?.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) } }

            LaunchedEffect(m.tab) { if (m.tab != Tab.SKY) m.leaveSky() }
            BackHandler(m.tab != Tab.TONIGHT) { m.tab = Tab.TONIGHT }
            Column(Modifier.fillMaxSize()) {
                Box(Modifier.weight(1f).fillMaxWidth()) {
                    if (skyUsed) SkyScreen(m, m.tab == Tab.SKY && m.opened == null && !m.picking)
                    if (m.tab != Tab.SKY) AnimatedContent(m.tab, Modifier.fillMaxSize().background(Color.Black), { fadeIn(tween(160)) togetherWith fadeOut(tween(90)) }, label = "tab") { t ->
                        when (t) { Tab.TONIGHT -> TonightScreen(m) { about = true }; Tab.TARGETS -> TargetsScreen(m); Tab.GEAR -> GearScreen(m); Tab.SKY -> Box(Modifier.fillMaxSize()) }
                    }
                }
                NavBar(m)
            }
            AnimatedContent(m.opened, Modifier.fillMaxSize(), { (fadeIn(tween(180)) + slideInVertically(tween(240)) { it / 14 }) togetherWith fadeOut(tween(120)) }, label = "page") { k ->
                if (k != null) { BackHandler { m.opened = null }; TargetScreen(m, k) }
            }
            if (m.picking) { BackHandler { m.picking = false }; PlaceScreen(m) }
            if (about) AboutSheet(m) { about = false }
        }
    }
}

@Composable
private fun NavBar(m: AstraModel) = Column(Modifier.background(Color.Black)) {
    Rule()
    Row(Modifier.fillMaxWidth().navigationBarsPadding().height(62.dp)) {
        for ((t, icon, label) in listOf(Triple(Tab.TONIGHT, Icons.Tonight, "Tonight"), Triple(Tab.SKY, Icons.Compass, "Sky"), Triple(Tab.TARGETS, Icons.List, "Targets"), Triple(Tab.GEAR, Icons.Scope, "Gear"))) {
            val on = t == m.tab; val c = if (on) palette.ink else palette.ink3
            Column(Modifier.weight(1f).fillMaxHeight().selectable(on, role = Role.Tab) { m.tab = t }, Arrangement.Center, Alignment.CenterHorizontally) {
                Glyph(icon, null, size = 23.dp, tint = c); Spacer(Modifier.height(4.dp)); T(label, Type.label, c, lines = 1)
            }
        }
    }
}

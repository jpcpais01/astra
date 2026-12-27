package com.oazy.astra

import android.app.Application
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.oazy.astra.core.*
import com.oazy.astra.core.Target
import com.oazy.astra.data.Layers
import com.oazy.astra.data.Locator
import com.oazy.astra.data.Net
import com.oazy.astra.data.Store
import com.oazy.astra.ui.SkyControl
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.time.LocalDate
import java.time.ZoneId

enum class Tab { TONIGHT, SKY, TARGETS, GEAR }
enum class WeatherState { LOADING, OK, STALE, OFFLINE }

class AstraModel(app: Application) : AndroidViewModel(app) {
    private val store = Store(app)
    val net = Net(File(app.cacheDir, "net").apply { mkdirs() })
    private val locator = Locator(app)

    // ---- what the person chose
    var site by mutableStateOf(store.site); private set
    var gear by mutableStateOf(store.gear); private set
    var layers by mutableStateOf(store.layers); private set
    var saved by mutableStateOf(store.saved); private set
    var red by mutableStateOf(store.red); private set
    /** the part of the sky that can be seen from this place; null until it has been set up here */
    var myView by mutableStateOf(store.site?.let(store::openSky)); private set
    val open get() = myView ?: OpenSky()
    /** the sky view is showing the editor for it */
    var shapingView by mutableStateOf(false)

    // ---- where they are in the app
    var tab by mutableStateOf(Tab.TONIGHT)
    /** target page on top of the current tab */
    var opened by mutableStateOf<String?>(null)
    var picking by mutableStateOf(false)
    /** selected object in the sky view */
    var selected by mutableStateOf<String?>(null)
    val sky = SkyControl()

    // ---- time. [now] is the real time, and what every screen shows. Only the slider under the live sky moves [time] away
    // from it, and only for that sky: leaving it lets the time go back.
    var now by mutableLongStateOf(System.currentTimeMillis()); private set
    /** the moment to judge "at the moment" by: now, or the middle of another night when one is being planned */
    val moment get() = if (date == today) now else session?.night?.takeIf { it.date == date }?.middle ?: now
    var live by mutableStateOf(true); private set
    var time by mutableLongStateOf(System.currentTimeMillis()); private set
    /** the evening being planned */
    var date by mutableStateOf(LocalDate.now()); private set
    var today by mutableStateOf(LocalDate.now()); private set

    // ---- what follows from it
    var catalog by mutableStateOf<Catalog?>(null); private set
    var cities by mutableStateOf<List<City>>(emptyList()); private set
    var lightPollution by mutableStateOf<LightPollution?>(null); private set
    var weather by mutableStateOf<Weather?>(null); private set
    var weatherState by mutableStateOf(WeatherState.LOADING); private set
    var session by mutableStateOf<Session?>(null); private set
    var ranked by mutableStateOf<List<Ranked>>(emptyList()); private set
    var highlights by mutableStateOf<List<Ranked>>(emptyList()); private set
    var outlooks by mutableStateOf<List<Outlook>>(emptyList()); private set
    var outlook by mutableStateOf<Outlook?>(null); private set
    var domes by mutableStateOf<LightPollution.Domes?>(null); private set
    var locating by mutableStateOf(false); private set

    init {
        site?.let { today = planningDate(it); date = today }
        viewModelScope.launch(Dispatchers.Default) {
            val a = app.assets
            fun bytes(n: String) = a.open("data/$n").use { it.readBytes() }
            launch { LightPollution.parse(bytes("lp.bin")).let { withContext(Dispatchers.Main) { lightPollution = it } } }
            val stars = async { Catalog.parseStars(bytes("stars.bin")) }
            val names = async { Catalog.parseStarNames(String(bytes("stars.json"))) }
            val con = async { Catalog.parseConstellations(String(bytes("const.json"))) }
            val dso = async { Catalog.parseDsos(String(bytes("dso.json"))) }
            Catalog(stars.await(), names.await(), con.await(), dso.await()).let { withContext(Dispatchers.Main) { catalog = it } }
            Catalog.parseCities(String(bytes("cities.json"))).let { withContext(Dispatchers.Main) { cities = it } }
        }
        viewModelScope.launch { snapshotFlow { site?.let { it.lat to it.lon } }.collectLatest { if (it != null) loadWeather() } }
        viewModelScope.launch { snapshotFlow { site?.let { s -> lightPollution?.let { s to it } } }.collectLatest { p -> if (p != null) domes = withContext(Dispatchers.Default) { p.second.domes(p.first) } } }
        viewModelScope.launch { snapshotFlow { inputs() }.collectLatest { if (it != null) compute(it) } }
        viewModelScope.launch { snapshotFlow { Triple(site, weather, today) }.collectLatest { (s, w, d) -> if (s != null) computeWeek(s, w, d) } }
        // re-judge "now" when the clock moves on
        viewModelScope.launch {
            snapshotFlow { moment / 60000 to session }.collectLatest { (_, s) ->
                delay(200)
                if (s != null && ranked.isNotEmpty()) { val t = moment; val r = ranked; val n = withContext(Dispatchers.Default) { s.refresh(r, s.snapshot(t)) }; if (session === s) ranked = n }
            }
        }
    }

    private data class Inputs(val site: Site, val gear: Gear, val weather: Weather?, val date: LocalDate, val catalog: Catalog, val lp: LightPollution, val open: OpenSky)
    private fun inputs(): Inputs? { val s = site; val c = catalog; val l = lightPollution; return if (s != null && c != null && l != null) Inputs(s, gear, weather, date, c, l, /* judged again once the edges are set */ (if (shapingView) session?.open else open.takeIf { it.on }) ?: OpenSky()) else null }

    private var night: Night? = null
    private suspend fun compute(i: Inputs) {
        val n = night?.takeIf { it.date == i.date && it.site == i.site } ?: withContext(Dispatchers.Default) { Night(i.site, i.date) }.also { night = it }
        val s = Session(i.site, i.gear, i.weather, i.lp.sqm(i.site.lat, i.site.lon, i.site.elev), n, i.catalog, i.open)
        // the curves and times can show straight away; the ranking follows
        if (session?.night !== n || session?.site != i.site) { ranked = emptyList(); highlights = emptyList() }
        session = s; outlook = Session.outlook(n, i.weather)
        val t = moment
        val (r, h) = withContext(Dispatchers.Default) {
            // spread over the cores, in pieces small enough to drop at once when the choices change
            val now = s.snapshot(t)
            val all = (now.solarTargets() + i.catalog.planned).chunked(100).map { part -> async { part.map { s.rank(it, now) } } }.awaitAll().flatten().sortedByDescending { it.pick }
            all to s.highlights(all, 8)
        }
        ranked = r; highlights = h
    }
    private suspend fun computeWeek(s: Site, w: Weather?, from: LocalDate) {
        outlooks = withContext(Dispatchers.Default) { (0L..6L).map { Session.outlook(Night(s, from.plusDays(it)), w) } }
    }

    private suspend fun loadWeather() {
        val s = site ?: return
        weather = null; weatherState = WeatherState.LOADING
        net.cachedWeather(s)?.let { adopt(it); if (System.currentTimeMillis() - it.fetched < 45 * 60000L) { weatherState = WeatherState.OK; return } }
        fetchWeather()
    }
    private suspend fun fetchWeather() {
        val s = site ?: return
        weatherState = WeatherState.LOADING
        runCatching { net.fetchWeather(s) }.onSuccess { adopt(it); weatherState = WeatherState.OK }
            .onFailure { if (it is kotlinx.coroutines.CancellationException) throw it; weatherState = if (weather != null) WeatherState.STALE else WeatherState.OFFLINE }
    }
    /** a forecast also tells us the place's time zone and height */
    private fun adopt(w: Weather) {
        val s = site ?: return
        val t = s.copy(tz = w.tz.ifEmpty { s.tz }, elev = if (s.elev == 0.0) w.elevation else s.elev)
        if (t != s) { site = t; store.site = t; retime() }
        weather = w
    }
    fun refreshWeather() { viewModelScope.launch { fetchWeather() } }

    /** Called when the app comes to the front */
    fun resume() {
        val away = System.currentTimeMillis() - now; now += away
        // after a while in a pocket, the app opens on the present
        if (live || away > 30 * 60000L) goLive()
        val w = weather
        if (site != null && (w == null && weatherState != WeatherState.LOADING || w != null && System.currentTimeMillis() - w.fetched > 90 * 60000L)) refreshWeather()
    }

    // ---- time
    /** Tonight: the night under way, or after sunrise the one to come */
    private fun planningDate(s: Site): LocalDate {
        val now = System.currentTimeMillis(); val d = s.nightDate(now)
        val sunUp = Ephemeris.Frame(now, s).altitude(Body.Sun) > -0.8
        val past = java.time.Instant.ofEpochMilli(now).atZone(s.zone).toLocalDate() != d
        return if (past && sunUp) d.plusDays(1) else d
    }
    private fun retime() { val s = site ?: return; val was = date == today; today = planningDate(s); if (was || live) date = today }
    fun tick() { now = System.currentTimeMillis(); if (live) { time = now; if (now / 60000 % 5 == 0L) retime() } }
    fun choose(t: Long) { live = false; time = t }
    fun goLive() { live = true; now = System.currentTimeMillis(); time = now; site?.let { today = planningDate(it) }; date = today }
    /** the sky is no longer in front: its slider goes back to where it started */
    fun leaveSky() { if (date == today) goLive() else choose(evening(date)) }
    private fun evening(d: LocalDate) = d.atTime(22, 0).atZone(site!!.zone).toInstant().toEpochMilli()
    fun plan(d: LocalDate) {
        if (d == date) return
        if (site == null) return
        if (d == today) goLive() else { choose(evening(d)); date = d }
    }

    // ---- choices
    fun choose(g: Gear) { gear = g; store.gear = g }
    fun choose(l: Layers) { layers = l; store.layers = l }
    /** While its edges are being dragged; [keepView] saves it */
    fun shape(o: OpenSky) { myView = o }
    fun keepView() { val s = site; val o = myView; if (s != null && o != null) store.keep(s, o) }
    fun useView(on: Boolean) { shape(open.copy(on = on)); keepView() }
    fun editView() { useView(true); selected = null; shapingView = true }
    fun nightVision(on: Boolean) { red = on; store.red = on }
    fun toggleSaved(key: String) { saved = if (key in saved) saved - key else saved + key; store.saved = saved }

    fun moveTo(s: Site) { site = s; store.site = s; myView = store.openSky(s); shapingView = false; selected = null; live = true; time = System.currentTimeMillis(); today = planningDate(s); date = today; picking = false }
    fun moveTo(c: City) = moveTo(Site(c.lat, c.lon, 0.0, c.name, c.country, null))
    fun moveTo(lat: Double, lon: Double, elev: Double = 0.0, gps: Boolean = false) {
        val near = nearest(lat, lon)
        val name = near?.let { (c, km) -> if (km < 8) c.name else "${km.toInt()} km from ${c.name}" } ?: "${fmt(lat, 2)}°, ${fmt(lon, 2)}°"
        moveTo(Site(lat, lon, elev, name, near?.first?.country, if (gps) ZoneId.systemDefault().id else null, gps))
    }
    fun nearest(lat: Double, lon: Double): Pair<City, Double>? =
        cities.filter { kotlin.math.abs(it.lat - lat) < 3 }.map { it to distanceKm(lat, lon, it.lat, it.lon) }.minByOrNull { it.second }

    val canLocate get() = locator.allowed
    fun locate(onResult: (Boolean) -> Unit) {
        if (locating) return
        locating = true
        viewModelScope.launch {
            val l = locator.locate()
            locating = false
            if (l != null) moveTo(l.latitude, l.longitude, if (l.hasAltitude()) l.altitude.coerceAtLeast(0.0) else 0.0, gps = true)
            onResult(l != null)
        }
    }

    // ---- looking things up
    fun ranked(key: String): Ranked? {
        ranked.firstOrNull { it.key == key }?.let { return it }
        val s = session ?: return null
        val now = s.snapshot(moment)
        return s.find(key, now)?.let { s.rank(it, now) }
    }
    fun showInSky(key: String) {
        val s = session ?: return
        val t = s.find(key, s.snapshot(time)) ?: return
        // the sky opens on the time it already shows; when the target can't be seen then, on when it's best
        val at = s.snapshot(time); val h = at.frame.altAz(t.vec)
        if (at.sun.alt > -8 || h.alt < 5 || !s.open.sees(h.alt, h.az)) ranked(key)?.best?.let { choose(it.t) }
        selected = key; opened = null; shapingView = false; tab = Tab.SKY
        val v = s.find(key, s.snapshot(time))?.vec ?: t.vec
        sky.follow = false
        sky.aim(worldToAltAz(refracted(HOR2WORLD * (Ephemeris.Frame(time, s.site).toHor * v))), aimFov(t))
    }
    private fun aimFov(t: Target) = when (t.kind) {
        Kind.PLANET, Kind.STAR -> 40.0
        Kind.MOON -> 12.0
        Kind.DSO -> clamp((t.a ?: 5.0) / 60 * 6, 8.0, 40.0)
    }
}

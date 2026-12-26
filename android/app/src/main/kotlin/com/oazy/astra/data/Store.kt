package com.oazy.astra.data

import android.content.Context
import androidx.core.content.edit
import com.oazy.astra.core.CAMERAS
import com.oazy.astra.core.GEAR_PRESETS
import com.oazy.astra.core.Gear
import com.oazy.astra.core.Mount
import com.oazy.astra.core.OPTICS
import com.oazy.astra.core.Optic
import com.oazy.astra.core.OpticKind
import com.oazy.astra.core.OpenSky
import com.oazy.astra.core.Opening
import com.oazy.astra.core.Site
import com.oazy.astra.core.SkyLight
import com.oazy.astra.core.distanceKm
import org.json.JSONArray
import org.json.JSONObject

data class Layers(
    val constellations: Boolean = true, val labels: Boolean = true, val deepSky: Boolean = true, val planets: Boolean = true,
    val milkyWay: Boolean = true, val clouds: Boolean = true, val ground: Boolean = true, val grid: Boolean = false, val frame: Boolean = true,
    val light: SkyLight = SkyLight.REAL,
)

/** Everything the app remembers between runs */
class Store(context: Context) {
    private val p = context.getSharedPreferences("astra", Context.MODE_PRIVATE)
    private fun json(k: String) = p.getString(k, null)?.let { runCatching { JSONObject(it) }.getOrNull() }
    private fun put(k: String, vararg v: Pair<String, Any?>) = p.edit { putString(k, JSONObject(v.toMap()).toString()) }

    var site: Site?
        get() = json("site")?.let {
            Site(it.getDouble("lat"), it.getDouble("lon"), it.getDouble("elev"), it.getString("name"), it.optString("country").ifEmpty { null }, it.optString("tz").ifEmpty { null }, it.optBoolean("gps"))
        }
        set(s) { if (s != null) put("site", "lat" to s.lat, "lon" to s.lon, "elev" to s.elev, "name" to s.name, "country" to s.country, "tz" to s.tz, "gps" to s.gps) }

    var gear: Gear
        get() = runCatching { json("gear")?.let(::readGear) }.getOrNull() ?: GEAR_PRESETS[0].gear
        set(g) = put(
            "gear", "preset" to g.presetId, "optic" to g.optic.id, "aperture" to g.optic.aperture, "focal" to g.optic.focal, "camera" to g.camera?.id,
            "mount" to g.mount.name, "barlow" to g.barlow, "minutes" to g.minutes, "imaging" to g.imaging,
        )
    private fun readGear(j: JSONObject): Gear {
        val preset = GEAR_PRESETS.find { it.id == j.optString("preset") }
        val optic = if (j.getString("optic") == CUSTOM) customOptic(j.getDouble("aperture"), j.getDouble("focal")) else OPTICS.first { it.id == j.getString("optic") }
        return (preset?.gear ?: Gear(optic)).copy(
            optic = optic, camera = CAMERAS.find { it.id == j.optString("camera") }, mount = Mount.valueOf(j.getString("mount")),
            barlow = j.getDouble("barlow"), minutes = j.getInt("minutes"), imaging = j.getBoolean("imaging"), presetId = preset?.id,
        )
    }

    var layers: Layers
        get() = json("layers")?.let { j ->
            val d = Layers()
            Layers(
                j.optBoolean("constellations", d.constellations), j.optBoolean("labels", d.labels), j.optBoolean("deepSky", d.deepSky), j.optBoolean("planets", d.planets),
                j.optBoolean("milkyWay", d.milkyWay), j.optBoolean("clouds", d.clouds), j.optBoolean("ground", d.ground), j.optBoolean("grid", d.grid), j.optBoolean("frame", d.frame),
                SkyLight.entries.find { it.name == j.optString("light") } ?: d.light,
            )
        } ?: Layers()
        set(l) = put(
            "layers", "constellations" to l.constellations, "labels" to l.labels, "deepSky" to l.deepSky, "planets" to l.planets,
            "milkyWay" to l.milkyWay, "clouds" to l.clouds, "ground" to l.ground, "grid" to l.grid, "frame" to l.frame, "light" to l.light.name,
        )

    /** What can be seen from each place, newest first */
    private fun views() = runCatching { JSONArray(p.getString("views", "[]")).let { a -> (0 until a.length()).map(a::getJSONObject) } }.getOrDefault(emptyList())
    // a new fix of the same garden lands a few metres off
    private fun JSONObject.near(s: Site) = distanceKm(getDouble("lat"), getDouble("lon"), s.lat, s.lon) < 0.3
    fun openSky(s: Site): OpenSky? = runCatching {
        views().firstOrNull { it.near(s) }?.let { j ->
            val a = j.getJSONArray("areas")
            OpenSky(j.getBoolean("on"), (0 until a.length()).map { i -> a.getJSONArray(i).let { Opening(it.getDouble(0), it.getDouble(1), it.getDouble(2), it.getDouble(3)) } })
        }
    }.getOrNull()?.takeIf { it.areas.isNotEmpty() }
    fun keep(s: Site, o: OpenSky) {
        val v = JSONObject().put("lat", s.lat).put("lon", s.lon).put("on", o.on).put("areas", JSONArray(o.areas.map { JSONArray(listOf(it.from, it.to, it.low, it.high)) }))
        p.edit { putString("views", JSONArray(listOf(v) + views().filterNot { it.near(s) }.take(29)).toString()) }
    }

    var saved: Set<String>
        get() = p.getStringSet("saved", null)?.toSet() ?: emptySet()
        set(v) = p.edit { putStringSet("saved", v) }
    var red: Boolean
        get() = p.getBoolean("red", false)
        set(v) = p.edit { putBoolean("red", v) }

    companion object {
        const val CUSTOM = "custom"
        fun customOptic(aperture: Double, focal: Double) =
            Optic(CUSTOM, "${aperture.toInt()} mm f/${"%.1f".format(java.util.Locale.US, focal / aperture)} telescope", OpticKind.TELESCOPE, aperture, focal, transmission = 0.85, design = "Custom")
    }
}

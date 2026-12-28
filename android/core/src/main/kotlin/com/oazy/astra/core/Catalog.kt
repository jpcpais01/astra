// The runtime catalogues built by scripts/build_data.py (shared with the web app).
package com.oazy.astra.core

import org.json.JSONArray
import org.json.JSONObject
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.text.Normalizer
import kotlin.math.asin
import kotlin.math.atan2

class Stars(val count: Int, /** x, y, z per star, J2000 */ val dir: FloatArray, val mag: FloatArray, val ci: FloatArray) {
    fun vec(i: Int) = V3(dir[i * 3].toDouble(), dir[i * 3 + 1].toDouble(), dir[i * 3 + 2].toDouble())

    /** Number of stars brighter than a magnitude (the list is sorted, brightest first) */
    fun brighterThan(m: Double): Int {
        var lo = 0; var hi = count
        while (lo < hi) { val mid = (lo + hi) ushr 1; if (mag[mid] < m) lo = mid + 1 else hi = mid }
        return lo
    }
    /** The best match for a tap: near the direction, favouring brighter stars */
    fun nearest(eq: V3, radiusDeg: Double, limit: Double): Int? {
        var best = -1; var score = Double.MAX_VALUE
        val cosR = kotlin.math.cos(radiusDeg * D2R)
        for (i in 0 until brighterThan(limit)) {
            val c = dir[i * 3] * eq.x + dir[i * 3 + 1] * eq.y + dir[i * 3 + 2] * eq.z
            if (c < cosR) continue
            val s = angSep(vec(i), eq) / radiusDeg * 2.5 + mag[i]
            if (s < score) { score = s; best = i }
        }
        return best.takeIf { it >= 0 }
    }
}
data class StarName(val i: Int, val name: String?, val bayer: String?, val spectral: String?, /** parsecs */ val dist: Double?, val mag: Double, val con: String?)
class Constellation(val name: String, val vec: V3, val rank: Int, val lines: List<List<V3>>)
class City(val name: String, val country: String, val lat: Double, val lon: Double, val fold: String)

val TYPE_NAMES = mapOf(
    "galaxy" to "Galaxy", "galaxy-group" to "Galaxy group", "globular" to "Globular cluster", "open" to "Star cluster",
    "cluster+neb" to "Nebula", "planetary" to "Planetary nebula", "nebula" to "Nebula",
    "reflection" to "Nebula", "remnant" to "Supernova remnant", "dark" to "Dark nebula", "asterism" to "Asterism",
    "double" to "Double star", "star" to "Star", "planet" to "Planet", "moon" to "Moon",
)
fun typeName(t: Target) = TYPE_NAMES[t.type] ?: "Object"

private val MARKS = Regex("\\p{Mn}+")
private val ZEROS = Regex("^(C|B|M|H|Mel)0+")
private val SPACES = Regex("\\s+")
/** Folds accents, case and spacing for search */
fun fold(s: String) = Normalizer.normalize(s, Normalizer.Form.NFD).replace(MARKS, "").lowercase().replace(SPACES, " ").trim()

class Catalog(val stars: Stars, val starNames: List<StarName>, val constellations: Map<String, Constellation>, val dsos: List<Target>) {
    val namedStars = starNames.filter { it.name != null }
    private val nameByIndex = starNames.associateBy { it.i }
    /** Fixed objects worth planning for: every deep-sky object and the bright named stars */
    val planned: List<Target> = dsos + namedStars.filter { it.mag < 3.2 }.map { star(it.i) }
    private val byKey = (dsos + namedStars.map { star(it.i) }).associateBy { it.key }

    fun star(i: Int): Target {
        val v = stars.vec(i); val n = nameByIndex[i]
        val ra = wrap360(atan2(v.y, v.x) * R2D); val dec = asin(clamp(v.z, -1.0, 1.0)) * R2D
        val name = n?.name ?: n?.bayer ?: "Star, ${fmt(stars.mag[i].toDouble(), 1)} mag"
        return Target("star:$i", Kind.STAR, name, if (n?.name != null) n.bayer ?: "" else "", "star", ra, dec, v, stars.mag[i].toDouble(), con = n?.con, common = n?.name != null, star = n, fold = fold("$name ${n?.bayer ?: ""}"))
    }
    fun fixed(key: String): Target? = byKey[key] ?: key.removePrefix("star:").takeIf { it != key }?.toIntOrNull()?.takeIf { it in 0 until stars.count }?.let(::star)

    fun search(query: String, limit: Int = 60): List<Target> {
        val q = fold(query); if (q.isEmpty()) return emptyList()
        val tight = q.replace(" ", "")
        return byKey.values.asSequence().mapNotNull { t ->
            val f = t.fold
            val s = when {
                f.split("|").any { it.trim() == q || it.replace(" ", "") == tight } -> 0
                f.startsWith(q) -> 1
                f.contains(" $q") || f.contains("| $q") -> 2
                q.length > 2 && f.contains(q) -> 3
                q.length > 3 && f.replace(" ", "").contains(tight) -> 4
                else -> return@mapNotNull null
            }
            t to s * 100 + (t.mag ?: 15.0) - (if (t.messier != null) 5 else 0)
        }.sortedBy { it.second }.take(limit).map { it.first }.toList()
    }

    companion object {
        fun parseStars(bytes: ByteArray): Stars {
            val b = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN)
            val n = b.getInt(8)
            val dir = FloatArray(n * 3); val mag = FloatArray(n); val ci = FloatArray(n)
            for (i in 0 until n) {
                val o = 12 + i * 20
                for (k in 0..2) dir[i * 3 + k] = b.getFloat(o + 4 * k)
                mag[i] = b.getShort(o + 16) / 1000f; ci[i] = b.getShort(o + 18) / 1000f
            }
            return Stars(n, dir, mag, ci)
        }
        fun parseStarNames(json: String) = JSONArray(json).objects().map { o ->
            StarName(o.getInt("i"), o.str("n"), o.str("b"), o.str("sp"), o.num("d"), o.getDouble("m"), o.str("c"))
        }
        fun parseConstellations(json: String): Map<String, Constellation> {
            val j = JSONObject(json); val out = LinkedHashMap<String, Constellation>()
            for (k in j.keys()) {
                val o = j.getJSONObject(k); val l = o.getJSONArray("l")
                out[k] = Constellation(o.getString("n"), radecToVec(o.getDouble("ra"), o.getDouble("de")), o.optString("r", "3").toIntOrNull() ?: 3, List(l.length()) { a ->
                    val line = l.getJSONArray(a); List(line.length()) { p -> line.getJSONArray(p).let { radecToVec(it.getDouble(0), it.getDouble(1)) } }
                })
            }
            return out
        }
        fun parseDsos(json: String): List<Target> {
            val main = JSONArray(json).objects().filter { it.getString("id") !in Showpieces.hidden }.map { o ->
                val id = o.getString("id"); val m = o.num("m")?.toInt(); val e = Showpieces.entries[id]
                val common = e?.name ?: o.str("n")
                val title = common ?: if (m != null) "M$m" else id
                val alias = listOfNotNull(m?.let { "M$it" }, id.takeIf { m == null || !it.startsWith("Mel") }?.replace(ZEROS, "$1")).filter { it != title }.joinToString(" · ")
                val ra = o.getDouble("ra"); val dec = o.getDouble("de"); val a = e?.a ?: o.num("a")
                Target(
                    "dso:$id", Kind.DSO, title, alias, e?.type ?: o.getString("t"), ra, dec, radecToVec(ra, dec), e?.mag ?: o.num("v"),
                    a, e?.b ?: o.num("b")?.takeIf { a == null || it <= a }, if (id == "C014") 90.0 else o.num("pa"), o.num("sb"), messier = m, con = o.str("c"), common = common != null, tier = e?.tier ?: 0,
                    fold = fold(listOfNotNull(common, o.str("n"), m?.let { "M$it | Messier $it" }, id).joinToString(" | ")),
                )
            }
            val have = main.mapTo(HashSet()) { it.key }
            return main + Showpieces.extra.filter { it.key !in have }
        }

        fun parseCities(json: String): List<City> {
            val j = JSONArray(json)
            return List(j.length()) { i -> j.getJSONArray(i).let { City(it.getString(0), it.getString(1), it.getDouble(2), it.getDouble(3), fold(it.getString(0))) } }
        }
    }
}
internal fun JSONArray.objects() = List(length()) { getJSONObject(it) }
internal fun JSONObject.str(k: String): String? = if (isNull(k)) null else getString(k).ifEmpty { null }
internal fun JSONObject.num(k: String): Double? = if (isNull(k)) null else getDouble(k)

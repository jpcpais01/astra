package com.oazy.astra.data

import com.oazy.astra.core.Site
import com.oazy.astra.core.Weather
import com.oazy.astra.core.fmt
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/** Small HTTP client with a disk cache. The forecast and the survey images are all Astra ever fetches. */
class Net(private val dir: File) {
    private fun get(url: String): ByteArray {
        val c = URL(url).openConnection() as HttpURLConnection
        c.connectTimeout = 10000; c.readTimeout = 25000
        try {
            if (c.responseCode != 200) throw IOException("HTTP ${c.responseCode}")
            return c.inputStream.use { it.readBytes() }
        } finally { c.disconnect() }
    }
    private fun file(kind: String, key: String): File {
        val h = MessageDigest.getInstance("SHA-1").digest(key.toByteArray()).joinToString("") { "%02x".format(it) }
        return File(dir, "$kind-$h")
    }
    private fun File.replaceWith(b: ByteArray) { val tmp = File("$path.tmp"); tmp.writeBytes(b); tmp.renameTo(this) }

    /** The last forecast saved for a place, if it is recent enough to mean anything */
    suspend fun cachedWeather(s: Site): Weather? = withContext(Dispatchers.IO) {
        val f = file("wx", place(s))
        if (!f.exists() || System.currentTimeMillis() - f.lastModified() > 3 * 86400000L) null
        else runCatching { JSONObject(f.readText()).let { Weather.parse(it.getString("fc"), it.optString("aq").ifEmpty { null }, f.lastModified()) } }.getOrNull()
    }
    suspend fun fetchWeather(s: Site): Weather = withContext(Dispatchers.IO) {
        coroutineScope {
            val aq = async { runCatching { String(get(Weather.aerosolUrl(s))) }.getOrNull() }
            val fc = String(get(Weather.forecastUrl(s)))
            val now = System.currentTimeMillis()
            Weather.parse(fc, aq.await(), now).also { file("wx", place(s)).replaceWith(JSONObject(mapOf("fc" to fc, "aq" to (aq.await() ?: ""))).toString().toByteArray()) }
        }
    }
    private fun place(s: Site) = "${fmt(s.lat, 2)},${fmt(s.lon, 2)}"

    suspend fun image(url: String): ByteArray? = withContext(Dispatchers.IO) {
        val f = file("img", url)
        if (f.exists()) return@withContext f.readBytes()
        val b = runCatching { get(url) }.getOrNull() ?: return@withContext null
        f.replaceWith(b)
        // keep the newest hundred or so
        dir.listFiles { x -> x.name.startsWith("img-") }?.takeIf { it.size > 120 }?.sortedBy { it.lastModified() }?.take(30)?.forEach { it.delete() }
        b
    }
    companion object {
        /** DSS2 colour survey imagery from CDS Strasbourg */
        fun surveyUrl(ra: Double, dec: Double, fovDeg: Double, w: Int, h: Int) =
            "https://alasky.cds.unistra.fr/hips-image-services/hips2fits?hips=CDS%2FP%2FDSS2%2Fcolor&width=$w&height=$h&fov=${fmt(fovDeg, 4)}&projection=TAN&coordsys=icrs&ra=${fmt(ra, 5)}&dec=${fmt(dec, 5)}&format=jpg"
    }
}

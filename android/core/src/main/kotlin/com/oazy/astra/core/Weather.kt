// Observing weather from Open-Meteo (free, no key). Seeing is estimated from the 250 hPa jet stream and surface gusts.
package com.oazy.astra.core

import org.json.JSONObject
import kotlin.math.max

class Hour(
    val t: Long, /** percent */ val cloud: Double, val low: Double, val mid: Double, val high: Double, /** °C */ val temp: Double, val humidity: Double, val dew: Double,
    /** km/h */ val wind: Double, val gust: Double, val jet: Double?, /** percent */ val rain: Double?, val aod: Double?,
) {
    /** Estimated seeing, FWHM arcsec */
    val seeing get() = clamp((0.75 + 0.0085 * (jet ?: 90.0) + 0.025 * max(0.0, gust - 15)) * (if (temp - dew < 2) 0.95 else 1.0), 0.6, 5.0)
}

class Weather(val hours: List<Hour>, val elevation: Double, val tz: String, val fetched: Long) {
    fun at(t: Long): Hour? {
        if (hours.size < 2 || t < hours.first().t || t > hours.last().t) return null
        // by time, not by position: an hour may be missing from the forecast
        val i = hours.binarySearchBy(t) { it.t }.let { if (it >= 0) it else -it - 2 }.coerceIn(0, hours.size - 2)
        val a = hours[i]; val b = hours[i + 1]; val f = clamp((t - a.t).toDouble() / (b.t - a.t), 0.0, 1.0)
        fun l(p: (Hour) -> Double) = lerp(p(a), p(b), f)
        fun n(p: (Hour) -> Double?): Double? { val x = p(a); val y = p(b); return if (x == null || y == null) x ?: y else lerp(x, y, f) }
        return Hour(t, l { it.cloud }, l { it.low }, l { it.mid }, l { it.high }, l { it.temp }, l { it.humidity }, l { it.dew }, l { it.wind }, l { it.gust }, n { it.jet }, n { it.rain }, n { it.aod })
    }

    companion object {
        private const val HOURLY = "temperature_2m,relative_humidity_2m,dew_point_2m,cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high,wind_speed_10m,wind_gusts_10m,precipitation_probability,wind_speed_250hPa"
        private fun place(s: Site) = "latitude=${fmt(s.lat, 3)}&longitude=${fmt(s.lon, 3)}&timezone=auto&timeformat=unixtime"
        fun forecastUrl(s: Site) = "https://api.open-meteo.com/v1/forecast?${place(s)}&hourly=$HOURLY&past_days=1&forecast_days=16"
        fun aerosolUrl(s: Site) = "https://air-quality-api.open-meteo.com/v1/air-quality?${place(s)}&hourly=aerosol_optical_depth&past_days=1&forecast_days=5"

        fun parse(forecast: String, aerosol: String?, fetched: Long): Weather {
            val j = JSONObject(forecast); val h = j.getJSONObject("hourly"); val time = h.getJSONArray("time")
            fun col(o: JSONObject, k: String, i: Int): Double? = o.optJSONArray(k)?.let { if (i >= it.length() || it.isNull(i)) null else it.getDouble(i) }
            val aod = HashMap<Long, Double>()
            aerosol?.let { runCatching { JSONObject(it).getJSONObject("hourly") }.getOrNull() }?.let { a ->
                val t = a.getJSONArray("time"); for (i in 0 until t.length()) col(a, "aerosol_optical_depth", i)?.let { aod[t.getLong(i)] = it }
            }
            val hours = (0 until time.length()).mapNotNull { i ->
                val t = time.getLong(i)
                Hour(
                    t * 1000, col(h, "cloud_cover", i) ?: return@mapNotNull null, col(h, "cloud_cover_low", i) ?: 0.0, col(h, "cloud_cover_mid", i) ?: 0.0, col(h, "cloud_cover_high", i) ?: 0.0,
                    col(h, "temperature_2m", i) ?: 10.0, col(h, "relative_humidity_2m", i) ?: 60.0, col(h, "dew_point_2m", i) ?: 0.0, col(h, "wind_speed_10m", i) ?: 0.0,
                    col(h, "wind_gusts_10m", i) ?: 0.0, col(h, "wind_speed_250hPa", i), col(h, "precipitation_probability", i), aod[t],
                )
            }
            return Weather(hours, j.optDouble("elevation", 0.0).let { if (it.isNaN()) 0.0 else it }, j.optString("timezone"), fetched)
        }
    }
}

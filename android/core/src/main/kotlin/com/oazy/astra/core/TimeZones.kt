// The time zone of any place on Earth, without a network. The table is tz-lookup's (CC0): a 48 by 24 grid of squares,
// each either one zone or split in four until it is, two characters per square.
package com.oazy.astra.core

import java.time.ZoneId
import java.time.ZoneOffset
import kotlin.math.roundToInt

object TimeZones {
    private val table: Pair<String, List<String>> by lazy {
        // the full path, because the release build renames this class out of its package
        TimeZones::class.java.getResourceAsStream("/com/oazy/astra/core/timezones.txt")!!.bufferedReader().use { it.readLine() to it.readLine().split(',') }
    }

    /** IANA name, such as Europe/Lisbon */
    fun name(lat: Double, lon: Double): String {
        if (lat >= 90) return "Etc/GMT"
        val (tree, names) = table
        fun at(i: Int) = 56 * tree[i].code + tree[i + 1].code - 1995
        var x = 48 * (180 + wrap180(lon)) / 360.00000000000006; var y = 24 * (90 - lat.coerceAtLeast(-90.0)) / 180.00000000000003
        var i = x.toInt(); var j = y.toInt(); var v = at(96 * j + 2 * i); var node = -1
        while (v + names.size < 3136) {
            node += v + 1
            x = 2 * (x - i) % 2; y = 2 * (y - j) % 2; i = x.toInt(); j = y.toInt()
            v = at(8 * node + 4 * j + 2 * i + 2304)
        }
        return names[v + names.size - 3136]
    }

    // names newer than the time zone data on some older phones, and one that keeps the same clock
    private val OLDER = mapOf(
        "Europe/Kyiv" to "Europe/Kiev", "America/Nuuk" to "America/Godthab", "Pacific/Kanton" to "Pacific/Enderbury",
        "America/Ciudad_Juarez" to "America/Denver", "Asia/Qostanay" to "Asia/Almaty",
    )
    fun zone(name: String): ZoneId? = listOfNotNull(name, OLDER[name]).firstNotNullOfOrNull { runCatching { ZoneId.of(it) }.getOrNull() }

    /** With summer and winter time where the place has them; solar time only if this phone knows no rules for it */
    fun at(lat: Double, lon: Double): ZoneId = zone(name(lat, lon)) ?: ZoneOffset.ofHours((lon / 15).roundToInt().coerceIn(-12, 14))
}

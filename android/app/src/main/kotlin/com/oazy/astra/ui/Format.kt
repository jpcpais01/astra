package com.oazy.astra.ui

import android.text.format.DateFormat
import androidx.compose.runtime.staticCompositionLocalOf
import com.oazy.astra.core.*
import com.oazy.astra.core.Target
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

/** Times in the site's own zone, in the phone's 12 or 24 hour style */
class Clock(context: android.content.Context, private val zone: ZoneId) {
    private val h24 = DateFormat.is24HourFormat(context)
    private val f = DateTimeFormatter.ofPattern(if (h24) "HH:mm" else "h:mm a", Locale.ENGLISH)
    private val h = DateTimeFormatter.ofPattern(if (h24) "HH" else "h a", Locale.ENGLISH)
    fun time(t: Long): String = f.format(Instant.ofEpochMilli(t).atZone(zone))
    fun hour(t: Long): String = h.format(Instant.ofEpochMilli(t).atZone(zone))
    fun at(t: Long) = Instant.ofEpochMilli(t).atZone(zone)
    /** whether the phone is on a different time from the place */
    fun away(t: Long) = Instant.ofEpochMilli(t).let { zone.rules.getOffset(it) != ZoneId.systemDefault().rules.getOffset(it) }
    fun range(r: LongRange) = "${time(r.first)} to ${time(r.last)}"
}
val LocalClock = staticCompositionLocalOf<Clock> { error("no clock") }

private val DAY = DateTimeFormatter.ofPattern("EEE d MMM", Locale.ENGLISH)
fun dayName(d: LocalDate): String = DAY.format(d)


/** A target's place in words: "71° up in the south" */
private val WINDS = mapOf("N" to "north", "NE" to "north-east", "E" to "east", "SE" to "south-east", "S" to "south", "SW" to "south-west", "W" to "west", "NW" to "north-west")
fun compass(az: Double) = WINDS.values.elementAt(Math.round(wrap360(az) / 45).toInt() % 8)
fun place(alt: Double, az: Double) = when { alt < 0 -> "below the horizon"; alt > 80 -> "almost overhead"; else -> "${fmt(alt)}° up in the ${compass(az)}" }

fun magnitude(m: Double?) = m?.let { fmt(it, 1).replace('-', '−') }

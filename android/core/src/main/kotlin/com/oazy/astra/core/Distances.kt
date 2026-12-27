// How far things are, and how to say it.
package com.oazy.astra.core

import java.util.Locale
import kotlin.math.floor
import kotlin.math.log10
import kotlin.math.pow
import kotlin.math.roundToLong

/** @property rough read off a galaxy's redshift or a faint parallax: good to a fifth or so */
class Distance(val lightYears: Double, val rough: Boolean)

/** Distances of deep-sky objects, built by scripts/build_distances.py */
object Distances {
    private val table: Map<String, Distance> by lazy {
        // an absolute path, since the release build moves classes to other packages
        Distances::class.java.getResourceAsStream("/com/oazy/astra/core/distances.txt")!!.bufferedReader().useLines { lines ->
            lines.filter { '|' in it }.associate { l -> val (id, d) = l.split('|'); id to Distance(d.removePrefix("~").toDouble(), d[0] == '~') }
        }
    }
    fun of(t: Target): Distance? = when (t.kind) {
        Kind.DSO -> table[t.key.removePrefix("dso:")]
        Kind.STAR -> t.star?.dist?.let { Distance(it * 3.26156, false) }
        else -> null
    }
}

private fun digits(x: Double, n: Int): Double { val p = 10.0.pow(floor(log10(x)) - n + 1); return (x / p).roundToLong() * p }

/** "8.6 light-years", "1,340 light-years", "About 62 million light-years" */
fun fmtDistance(d: Distance): String {
    val x = digits(d.lightYears, if (d.rough) 2 else 3)
    val s = when {
        x >= 1e9 -> "${short(x / 1e9)} billion"
        x >= 1e6 -> "${short(x / 1e6)} million"
        x < 100 -> short(x)
        else -> "%,d".format(Locale.US, x.roundToLong())
    }
    return (if (d.rough) "About " else "") + "$s light-years"
}
private fun short(x: Double) = "%.2f".format(Locale.US, x).trimEnd('0').trimEnd('.')

/** How long light takes to cross a distance in the solar system: "36 light-minutes" */
fun fmtLightTime(au: Double): String {
    val s = au * 499.004784
    return if (s < 90) "${fmt(s, 1)} light-seconds" else if (s < 5400) "${fmt(s / 60)} light-minutes" else "${fmt(s / 3600, 1)} light-hours"
}

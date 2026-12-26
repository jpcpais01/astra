// The part of the sky an observer can really see from their spot: a balcony, a garden between houses, one side of a hill.
package com.oazy.astra.core

import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min

/** One open area, clockwise from one compass direction to another and between two heights, in degrees */
data class Opening(val from: Double, val to: Double, val low: Double, val high: Double) {
    /** degrees of azimuth covered; the same start and end means all the way round */
    val width get() = wrap360(to - from).let { if (it < 0.5) 360.0 else it }
    fun covers(az: Double) = width >= 360 || wrap360(az - from) <= width
}

/** Several openings joined into one skyline. Where two meet or overlap there is no line between them. */
data class OpenSky(val on: Boolean = false, val areas: List<Opening> = listOf(Opening(90.0, 270.0, 15.0, 90.0))) {
    /** lowest and highest visible height for each whole degree of azimuth; low above high means nothing is visible that way */
    val lows = FloatArray(360) { 91f }
    val highs = FloatArray(360) { -1f }
    init {
        for (i in 0 until 360) for (a in areas) if (a.covers(i + 0.5)) { lows[i] = min(lows[i], a.low.toFloat()); highs[i] = max(highs[i], a.high.toFloat()) }
    }
    fun sees(alt: Double, az: Double): Boolean {
        if (!on) return true
        val i = floor(wrap360(az)).toInt().coerceIn(0, 359)
        return alt >= lows[i] && alt <= highs[i]
    }

    fun with(index: Int, a: Opening) = copy(areas = areas.mapIndexed { i, x -> if (i == index) a else x })
    /** Another area that carries on where one ends, with the same heights to start from */
    fun extended(index: Int): OpenSky {
        val a = areas[index]
        // as far as the next area, or a hand's width when there is room
        val room = areas.minOf { wrap360(it.from - a.to).let { d -> if (d < 5) 360.0 else d } }
        if (a.width >= 355 || areas.size >= MAX) return this
        return copy(areas = areas + Opening(a.to, wrap360(a.to + min(45.0, min(room, 360 - a.width))), a.low, a.high))
    }
    fun without(index: Int) = if (areas.size == 1) this else copy(areas = areas.filterIndexed { i, _ -> i != index })
    /** Moves one edge to a direction, clicking onto a neighbour's edge when close so the two areas join */
    fun turn(index: Int, start: Boolean, az: Double): OpenSky {
        val a = areas[index]; var z = wrap360(az)
        areas.forEachIndexed { i, b -> if (i != index) for (e in listOf(b.from, b.to)) if (kotlin.math.abs(wrap180(e - z)) < SNAP) z = e }
        val n = if (start) a.copy(from = z) else a.copy(to = z)
        return if (n.width < 5 || n.width >= 360) this else with(index, n)
    }
    fun raise(index: Int, bottom: Boolean, alt: Double): OpenSky {
        val a = areas[index]
        return with(index, if (bottom) a.copy(low = clamp(alt, 0.0, a.high - 5)) else a.copy(high = clamp(alt, a.low + 5, 90.0).let { if (it > 88) 90.0 else it }))
    }
    companion object { const val MAX = 6; private const val SNAP = 4.0 }
}

/** How the sky is lit: as it really is, without town light, or without Moon, haze and cloud too */
enum class SkyLight { REAL, NO_CITY, PERFECT }

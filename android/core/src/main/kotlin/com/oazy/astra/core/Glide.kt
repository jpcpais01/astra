package com.oazy.astra.core

import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.sign

/** How the time slider moves: heavy at first, then with the finger, and never in a jump */
object Glide {
    /** how far, in dp, the finger travels before the weight is mostly gone */
    private const val WEIGHT = 24.0
    /** seconds to close most of the gap to where the slider is heading */
    private const val EASE = 0.07

    /** How far the slider moves, in dp, when the finger has moved [d]: it starts from rest and eases up to the finger's own speed */
    fun weighted(d: Double) = sign(d) * (abs(d) - WEIGHT * (1 - exp(-abs(d) / WEIGHT)))
    /** One frame of [dt] seconds from [at] towards [goal] */
    fun step(at: Double, goal: Double, dt: Double) = goal + (at - goal) * exp(-dt / EASE)
}

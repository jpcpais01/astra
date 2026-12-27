package com.oazy.astra.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class DistancesTest {
    private fun dso(id: String) = Distances.of(Target("dso:$id", Kind.DSO, id, "", "galaxy", 0.0, 0.0, radecToVec(0.0, 0.0), null))?.let(::fmtDistance)

    @Test fun wording() {
        assertEquals("8.6 light-years", fmtDistance(Distance(8.601, false)))
        assertEquals("1,340 light-years", fmtDistance(Distance(1340.0, false)))
        assertEquals("About 62 million light-years", fmtDistance(Distance(61.7e6, true)))
        assertEquals("1.2 billion light-years", fmtDistance(Distance(1.2e9, false)))
        assertEquals("8 light-minutes", fmtLightTime(1.0))
        assertEquals("1.3 light-seconds", fmtLightTime(0.00257))
    }

    @Test fun catalogue() {
        assertEquals("1,340 light-years", dso("NGC 1976"))
        assertEquals("2.5 million light-years", dso("NGC 224"))
        assertEquals("9,200 light-years", dso("NGC 281"))
        assertNull(dso("NGC 999999"))
    }
}

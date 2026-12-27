package com.oazy.astra.ui

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.oazy.astra.AstraModel

private val CREDITS = listOf(
    "Weather" to "Open-Meteo, CC BY 4.0. Seeing is Astra's own estimate from the jet stream and wind gusts.",
    "Stars" to "HYG database by David Nash, CC BY-SA 4.0",
    "Deep sky" to "OpenNGC by Mattia Verga, CC BY-SA 4.0",
    "Distances" to "OpenNGC, and galpy by Jo Bovy, BSD 3-Clause. Those marked “about” come from redshifts or faint parallaxes.",
    "Constellations" to "d3-celestial by Olaf Frohn, BSD 3-Clause",
    "Photos" to "Digitized Sky Survey 2, colour by CDS Strasbourg. © AURA, AAO and Caltech.",
    "Light pollution" to "Built from NASA Black Marble 2016, calibrated to the World Atlas scale",
    "Moon map" to "NASA Scientific Visualization Studio, LRO",
    "Planets" to "Solar System Scope (solarsystemscope.com), CC BY 4.0",
    "Milky Way" to "NASA/Goddard Space Flight Center Scientific Visualization Studio. Gaia DR2: ESA/Gaia/DPAC.",
    "Towns" to "GeoNames, CC BY 4.0",
    "Time zones" to "tz-lookup, CC0, from Timezone Boundary Builder and OpenStreetMap, ODbL",
    "Positions" to "Astronomy Engine by Don Cross, MIT",
    "DWARF 3 figures" to "Published by DWARFLAB. Astra is not affiliated with DWARFLAB.",
    "Typefaces" to "Instrument Serif and Outfit, SIL Open Font License 1.1",
)

@Composable
fun AboutSheet(m: AstraModel, onClose: () -> Unit) = Sheet("Astra", onClose) {
    Column(Modifier.heightIn(max = 560.dp).verticalScroll(rememberScrollState()).padding(horizontal = 20.dp)) {
        Switch("Night vision", m.red, "Turns everything red so your eyes stay adapted to the dark") { m.nightVision(it) }
        T("Targets are judged for your place, your gear, the Moon and light pollution. Clouds are shown separately. Your place stays on this phone, apart from the coordinates sent to fetch the forecast.", Type.small, palette.ink2, Modifier.padding(vertical = 10.dp))
        CREDITS.forEachIndexed { i, (a, b) -> if (i > 0) Rule(); Fact(a, b) }
    }
}

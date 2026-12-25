package com.oazy.astra.ui

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.ExperimentalTextApi
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontVariation
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import com.oazy.astra.R

/** Black glass: true black, neutral inks, colour only where it means something */
@Immutable
class Palette(
    val ink: Color, val ink2: Color, val ink3: Color, val ink4: Color, val line: Color, val card: Color, val raised: Color, val glass: Color,
    /** solid button and its label */ val solid: Color, val onSolid: Color, val sun: Color, val moon: Color, val twilight: Color, val cloud: Color,
    /** by grade, 0 to 5 */ val grades: List<Color>, val night: Boolean,
) {
    fun grade(g: Int) = grades[g.coerceIn(0, 5)]
}
private val Dark = Palette(
    ink = Color(0xFFF5F5F7), ink2 = Color(0xFFB8B8BE), ink3 = Color(0xFF8E8E95), ink4 = Color(0xFF5C5C63), line = Color(0x1AFFFFFF), card = Color(0xFF0E0E10), raised = Color(0xFF1B1B1E),
    glass = Color(0xD90A0A0B), solid = Color(0xFFF5F5F7), onSolid = Color(0xFF0B0B0C), sun = Color(0xFFFFD79A), moon = Color(0xFFD6D6DE), twilight = Color(0xFF3B4A6B), cloud = Color(0xFF7C828E),
    grades = listOf(Color(0xFF77777E), Color(0xFFFF9F9F), Color(0xFFFFD79A), Color(0xFFA9C4FF), Color(0xFF8EE6F0), Color(0xFF9FF0C6)), night = false,
)
/** Night vision: red light only, so the eyes stay dark-adapted */
private val Red = Palette(
    ink = Color(0xFFE03A2E), ink2 = Color(0xFFB02A20), ink3 = Color(0xFF8C2018), ink4 = Color(0xFF5E150F), line = Color(0x33C0281C), card = Color(0xFF0C0201), raised = Color(0xFF210604),
    glass = Color(0xE6080100), solid = Color(0xFFB02A20), onSolid = Color(0xFF000000), sun = Color(0xFFC0301F), moon = Color(0xFF9C241A), twilight = Color(0xFF3A0C08), cloud = Color(0xFF5E150F),
    grades = listOf(Color(0xFF6A1811), Color(0xFF8C2018), Color(0xFFA0271C), Color(0xFFB82D21), Color(0xFFD03528), Color(0xFFE8402F)), night = true,
)
val LocalPalette = staticCompositionLocalOf { Dark }
val palette @Composable get() = LocalPalette.current

@OptIn(ExperimentalTextApi::class)
private fun outfit(w: Int) = Font(R.font.outfit, FontWeight(w), variationSettings = FontVariation.Settings(FontVariation.weight(w)))
val Sans = FontFamily(outfit(400), outfit(500), outfit(600))
val Serif = FontFamily(Font(R.font.instrument_serif), Font(R.font.instrument_serif_italic, style = FontStyle.Italic))

object Type {
    val hero = TextStyle(fontFamily = Serif, fontSize = 52.sp, lineHeight = 52.sp, letterSpacing = (-0.02).em)
    val title = TextStyle(fontFamily = Serif, fontSize = 34.sp, lineHeight = 38.sp, letterSpacing = (-0.01).em)
    val heading = TextStyle(fontFamily = Serif, fontSize = 24.sp, lineHeight = 28.sp)
    val name = TextStyle(fontFamily = Serif, fontSize = 20.sp, lineHeight = 24.sp)
    val body = TextStyle(fontFamily = Sans, fontSize = 15.sp, lineHeight = 21.sp)
    val strong = TextStyle(fontFamily = Sans, fontSize = 15.sp, lineHeight = 21.sp, fontWeight = FontWeight.Medium)
    val small = TextStyle(fontFamily = Sans, fontSize = 13.sp, lineHeight = 18.sp)
    val label = TextStyle(fontFamily = Sans, fontSize = 12.sp, lineHeight = 16.sp, fontWeight = FontWeight.Medium)
    val figure = TextStyle(fontFamily = Serif, fontSize = 28.sp, lineHeight = 30.sp)
}
val CardShape = RoundedCornerShape(22.dp)
val TileShape = RoundedCornerShape(16.dp)
val Pill = RoundedCornerShape(50)

@Composable
fun AstraTheme(red: Boolean, content: @Composable () -> Unit) {
    val p = if (red) Red else Dark
    MaterialTheme(colorScheme = darkColorScheme(primary = p.ink, onPrimary = p.onSolid, background = Color.Black, surface = p.card, onSurface = p.ink, surfaceContainerLow = p.card, onSurfaceVariant = p.ink3, scrim = Color.Black)) {
        CompositionLocalProvider(LocalPalette provides p, LocalContentColor provides p.ink, content = content)
    }
}

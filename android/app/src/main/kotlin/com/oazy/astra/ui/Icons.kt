package com.oazy.astra.ui

import androidx.compose.foundation.layout.size
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalContentColor
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.addPathNodes
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

/** Thin-line icons: 24 unit grid, round caps. The paths are shared with the web app. */
object Icons {
    private fun icon(vararg d: String, filled: Boolean = false) = lazy {
        ImageVector.Builder(defaultWidth = 24.dp, defaultHeight = 24.dp, viewportWidth = 24f, viewportHeight = 24f).apply {
            for (p in d) addPath(
                addPathNodes(p), fill = if (filled) SolidColor(Color.White) else null, stroke = SolidColor(Color.White),
                strokeLineWidth = 1.5f, strokeLineCap = StrokeCap.Round, strokeLineJoin = StrokeJoin.Round,
            )
        }.build()
    }
    val Pin by icon("M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z", "M12 12.2a2.6 2.6 0 1 0 0-5.2 2.6 2.6 0 0 0 0 5.2z")
    val Scope by icon("M3.5 14.5l12-6 2 4-12 6z", "M15.5 8.5l3-1.5 2 4-3 1.5", "M8 17l-2 4", "M10 16l2 5", "M5.5 16.5l-2 1")
    val Close by icon("M6 6l12 12", "M18 6L6 18")
    val Search by icon("M10.5 18a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15z", "M16 16l5 5")
    val Live by icon("M12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4z", "M7.8 7.8a6 6 0 0 0 0 8.4", "M16.2 16.2a6 6 0 0 0 0-8.4", "M5 5a10 10 0 0 0 0 14", "M19 19a10 10 0 0 0 0-14")
    val Back by icon("M15 6l-6 6 6 6")
    val Next by icon("M9 6l6 6-6 6")
    val Aim by icon("M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z", "M12 3v4", "M12 17v4", "M3 12h4", "M17 12h4")
    val Moon by icon("M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z")
    val Cloud by icon("M7 18h10a4 4 0 0 0 .5-8 6 6 0 0 0-11.3 1.6A3.3 3.3 0 0 0 7 18z")
    val Eye by icon("M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z", "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z")
    val Camera by icon("M4 8h3l2-3h6l2 3h3v11H4z", "M12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z")
    val Layers by icon("M12 3l9 5-9 5-9-5z", "M3 13l9 5 9-5")
    val Wind by icon("M3 9h11a3 3 0 1 0-3-3", "M3 15h15a3 3 0 1 1-3 3")
    val Drop by icon("M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z")
    val Locate by icon("M12 19a7 7 0 1 0 0-14 7 7 0 0 0 0 14z", "M12 2v3", "M12 19v3", "M2 12h3", "M19 12h3", "M12 13.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z")
    val Night by icon("M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z", "M12 3a9 9 0 0 0 0 18z")
    val Info by icon("M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z", "M12 11v6", "M12 7.5v.01")
    val Stars by icon("M8 3l1.2 3.3L12.5 7.5 9.2 8.7 8 12 6.8 8.7 3.5 7.5l3.3-1.2z", "M17 11l.9 2.6 2.6.9-2.6.9L17 18l-.9-2.6-2.6-.9 2.6-.9z", "M6 16.5l.6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4L4 18.5l1.4-.6z")
    val Globe by icon("M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z", "M3 12h18", "M12 3c2.5 2.5 3.8 5.5 3.8 9s-1.3 6.5-3.8 9c-2.5-2.5-3.8-5.5-3.8-9S9.5 5.5 12 3z")
    val Tonight by icon("M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z", "M17 3.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z")
    val List by icon("M9 6h11", "M9 12h11", "M9 18h11", "M4.5 6h.01", "M4.5 12h.01", "M4.5 18h.01")
    val Compass by icon("M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z", "M15.5 8.5l-2 5-5 2 2-5z")
    val Save by icon("M7 4h10v16l-5-4-5 4z")
    val Saved by icon("M7 4h10v16l-5-4-5 4z", filled = true)
    val Check by icon("M5 12.5l4.5 4.5L19 7.5")
    val Refresh by icon("M20 12a8 8 0 1 1-2.5-5.8", "M20 3.5v4h-4")
    val Down by icon("M6 9l6 6 6-6")
    val Add by icon("M12 5v14", "M5 12h14")
    val Remove by icon("M5 12h14")
    val Skyline by icon("M3 19v-6h5V7h6v8h7v4", "M17 5.5v.01", "M20 9v.01")
    val Phone by icon("M8 3h8a1.5 1.5 0 0 1 1.5 1.5v15A1.5 1.5 0 0 1 16 21H8a1.5 1.5 0 0 1-1.5-1.5v-15A1.5 1.5 0 0 1 8 3z", "M11 18h2")
}

@Composable
fun Glyph(icon: ImageVector, label: String?, modifier: Modifier = Modifier, size: Dp = 22.dp, tint: Color = LocalContentColor.current) =
    Icon(icon, label, modifier.size(size), tint)

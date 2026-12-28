package com.oazy.astra.ui

import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

@Composable
fun T(text: String, style: TextStyle = Type.body, color: Color = LocalContentColor.current, modifier: Modifier = Modifier, lines: Int = Int.MAX_VALUE) =
    Text(text, modifier, color, style = style, maxLines = lines, overflow = TextOverflow.Ellipsis)

@Composable
fun Panel(modifier: Modifier = Modifier, onClick: (() -> Unit)? = null, padding: Dp = 18.dp, content: @Composable ColumnScope.() -> Unit) = Column(
    modifier.clip(CardShape).background(palette.card).border(1.dp, palette.line, CardShape).then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier).padding(padding), content = content,
)

@Composable
fun Heading(text: String, modifier: Modifier = Modifier, action: String? = null, onAction: () -> Unit = {}) = Row(modifier.fillMaxWidth().heightIn(min = 44.dp), verticalAlignment = Alignment.CenterVertically) {
    T(text, Type.heading, modifier = Modifier.weight(1f))
    if (action != null) T(action, Type.small, palette.ink2, Modifier.clip(Pill).clickable(role = Role.Button, onClick = onAction).padding(horizontal = 10.dp, vertical = 13.dp))
}

/** Round 48 dp button */
@Composable
fun RoundButton(icon: ImageVector, label: String, modifier: Modifier = Modifier, on: Boolean = false, glass: Boolean = false, onClick: () -> Unit) {
    val bg by animateColorAsState(if (on) palette.solid else if (glass) palette.glass else Color.Transparent, label = "bg")
    Box(
        modifier.size(48.dp).clip(CircleShape).background(bg).then(if (glass && !on) Modifier.border(1.dp, palette.line, CircleShape) else Modifier).clickable(onClickLabel = label, role = Role.Button, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) { Glyph(icon, label, tint = if (on) palette.onSolid else palette.ink) }
}

@Composable
fun SolidButton(text: String, modifier: Modifier = Modifier, icon: ImageVector? = null, quiet: Boolean = false, enabled: Boolean = true, onClick: () -> Unit) {
    val ink = if (quiet) palette.ink else palette.onSolid
    Row(
        modifier.heightIn(min = 50.dp).clip(Pill).background(if (quiet) palette.raised else palette.solid).clickable(enabled, role = Role.Button, onClick = onClick).padding(horizontal = 20.dp, vertical = 12.dp),
        Arrangement.Center, Alignment.CenterVertically,
    ) {
        if (icon != null) { Glyph(icon, null, tint = ink, size = 20.dp); Spacer(Modifier.width(9.dp)) }
        T(text, Type.strong, ink, lines = 1)
    }
}

/** Equal-width choices that always fit the row */
@Composable
fun <V> Segments(options: List<Pair<V, String>>, value: V, modifier: Modifier = Modifier, onChange: (V) -> Unit) = Row(modifier.fillMaxWidth().clip(Pill).background(palette.card).border(1.dp, palette.line, Pill).padding(3.dp)) {
    for ((v, label) in options) {
        val on = v == value
        val bg by animateColorAsState(if (on) palette.raised else Color.Transparent, label = "seg")
        Box(Modifier.weight(1f).heightIn(min = 44.dp).clip(Pill).background(bg).selectable(on, role = Role.RadioButton) { onChange(v) }, contentAlignment = Alignment.Center) {
            T(label, Type.small, if (on) palette.ink else palette.ink3, lines = 1)
        }
    }
}

@Composable
fun Fact(label: String, value: String, modifier: Modifier = Modifier) = Row(modifier.fillMaxWidth().padding(vertical = 9.dp), Arrangement.spacedBy(16.dp)) {
    T(label, Type.small, palette.ink3, Modifier.weight(0.4f)); T(value, Type.small, palette.ink, Modifier.weight(0.6f))
}
@Composable
fun Rule(modifier: Modifier = Modifier) = Box(modifier.fillMaxWidth().height(1.dp).background(palette.line))

/** One row of a list of choices */
@Composable
fun Choice(title: String, note: String?, on: Boolean, modifier: Modifier = Modifier, onClick: () -> Unit) = Row(
    modifier.fillMaxWidth().selectable(on, role = Role.RadioButton, onClick = onClick).heightIn(min = 58.dp).padding(horizontal = 18.dp, vertical = 10.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically,
) {
    Column(Modifier.weight(1f)) { T(title, Type.strong); if (!note.isNullOrEmpty()) T(note, Type.small, palette.ink3) }
    if (on) Glyph(Icons.Check, "Selected", size = 20.dp) else Spacer(Modifier.size(20.dp))
}

@Composable
fun Switch(title: String, on: Boolean, note: String? = null, onChange: (Boolean) -> Unit) = Row(
    Modifier.fillMaxWidth().toggleable(on, role = Role.Switch, onValueChange = onChange).heightIn(min = 52.dp).padding(vertical = 6.dp), Arrangement.spacedBy(14.dp), Alignment.CenterVertically,
) {
    Column(Modifier.weight(1f)) { T(title); if (note != null) T(note, Type.small, palette.ink3) }
    val bg by animateColorAsState(if (on) palette.solid else palette.raised, label = "sw")
    Box(Modifier.size(46.dp, 28.dp).clip(Pill).background(bg).padding(3.dp), contentAlignment = if (on) Alignment.CenterEnd else Alignment.CenterStart) {
        Box(Modifier.size(22.dp).clip(CircleShape).background(if (on) palette.onSolid else palette.ink3))
    }
}

@Composable
fun Field(value: String, hint: String, modifier: Modifier = Modifier, icon: ImageVector? = null, keyboard: KeyboardType = KeyboardType.Text, clear: Boolean = true, onChange: (String) -> Unit) {
    val focus = LocalFocusManager.current
    Row(modifier.fillMaxWidth().height(50.dp).clip(Pill).background(palette.card).border(1.dp, palette.line, Pill).padding(start = 16.dp, end = 2.dp), verticalAlignment = Alignment.CenterVertically) {
        if (icon != null) { Glyph(icon, null, size = 19.dp, tint = palette.ink3); Spacer(Modifier.width(10.dp)) }
        BasicTextField(
            value, onChange, Modifier.weight(1f).semantics { contentDescription = hint }, singleLine = true, textStyle = Type.body.copy(color = palette.ink), cursorBrush = SolidColor(palette.ink),
            keyboardOptions = KeyboardOptions(keyboardType = keyboard, imeAction = ImeAction.Done), keyboardActions = KeyboardActions(onDone = { focus.clearFocus() }),
            decorationBox = { f -> Box(contentAlignment = Alignment.CenterStart) { if (value.isEmpty()) T(hint, Type.body, palette.ink3, lines = 1); f() } },
        )
        if (clear && value.isNotEmpty()) RoundButton(Icons.Close, "Clear") { onChange("") } else Spacer(Modifier.width(14.dp))
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun Sheet(title: String, onClose: () -> Unit, content: @Composable ColumnScope.() -> Unit) {
    val density = LocalDensity.current // the sheet is its own window, which would forget the app's text limit
    ModalBottomSheet(
        onClose, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = palette.card, contentColor = palette.ink,
        dragHandle = { Box(Modifier.padding(top = 10.dp, bottom = 6.dp).size(36.dp, 4.dp).clip(Pill).background(palette.ink4)) },
    ) {
        CompositionLocalProvider(LocalDensity provides density) {
            T(title, Type.heading, modifier = Modifier.padding(horizontal = 20.dp, vertical = 8.dp))
            content()
            Spacer(Modifier.height(12.dp))
        }
    }
}

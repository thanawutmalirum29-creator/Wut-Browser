package dev.wut.browser.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.wut.browser.BuildConfig

internal fun browserColors(dark: Boolean): ColorScheme = if (dark) darkColorScheme(
    primary = Color(0xFF52F2CA), onPrimary = Color(0xFF04231E),
    primaryContainer = Color(0xFF123832), onPrimaryContainer = Color(0xFFC6FFF2),
    secondary = Color(0xFF74DFFF), onSecondary = Color(0xFF062638),
    secondaryContainer = Color(0xFF173449), onSecondaryContainer = Color(0xFFCCEEFF),
    tertiary = Color(0xFFB89AFF), onTertiary = Color(0xFF231343),
    background = Color(0xFF080E18), onBackground = Color(0xFFF3F7FC),
    surface = Color(0xFF101A29), onSurface = Color(0xFFF3F7FC),
    surfaceVariant = Color(0xFF19273A), onSurfaceVariant = Color(0xFFA2B4C9),
    surfaceContainerLowest = Color(0xFF080E18), surfaceContainerLow = Color(0xFF0D1523),
    surfaceContainer = Color(0xFF101A29), surfaceContainerHigh = Color(0xFF162336),
    surfaceContainerHighest = Color(0xFF19273A), surfaceTint = Color(0xFF52F2CA),
    outline = Color(0xFF72869D), outlineVariant = Color(0xFF2A3B50), error = Color(0xFFFF8796)
) else lightColorScheme(
    primary = Color(0xFF006C58), onPrimary = Color.White,
    primaryContainer = Color(0xFFCDF7E9), onPrimaryContainer = Color(0xFF044234),
    secondary = Color(0xFF00648C), secondaryContainer = Color(0xFFDCEFFB),
    onSecondaryContainer = Color(0xFF102D43), tertiary = Color(0xFF7541C5),
    background = Color(0xFFEFF4F8), surface = Color.White, onSurface = Color(0xFF112237),
    surfaceContainerLowest = Color.White, surfaceContainerLow = Color(0xFFF3F7FB),
    surfaceContainer = Color(0xFFF1F6FB), surfaceContainerHigh = Color(0xFFF8FAFC),
    surfaceContainerHighest = Color(0xFFE7EEF6), surfaceVariant = Color(0xFFE7EEF6),
    onSurfaceVariant = Color(0xFF4B6077), outlineVariant = Color(0xFFCAD6E0)
)

@Composable
internal fun ScreenNumber(number: Int, selected: Boolean) {
    val colors = MaterialTheme.colorScheme
    Box(Modifier.size(26.dp).background(if (selected) colors.primary else colors.surfaceVariant,
        RoundedCornerShape(7.dp)), contentAlignment = Alignment.Center) {
        Text(number.toString().padStart(2, '0'), fontSize = 12.sp, fontWeight = FontWeight.Bold,
            color = if (selected) colors.onPrimary else colors.onSurfaceVariant, maxLines = 1)
    }
}

@Composable
internal fun HubAction(icon: ImageVector, label: String, modifier: Modifier, onClick: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    Surface(onClick = onClick, modifier = modifier, shape = RoundedCornerShape(13.dp),
        color = colors.surfaceVariant, border = BorderStroke(1.dp, colors.outlineVariant)) {
        Row(Modifier.heightIn(min = 60.dp).padding(horizontal = 10.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Icon(icon, null, Modifier.size(22.dp), tint = colors.secondary)
            Text(label, style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.SemiBold)
        }
    }
}

@Composable
internal fun GameHub(th: Boolean, play: () -> Unit, newTab: () -> Unit, games: () -> Unit,
                     apps: () -> Unit, cloud: () -> Unit, manage: () -> Unit, settings: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    val grid = colors.secondary.copy(alpha = .055f)
    Box(Modifier.fillMaxSize().background(colors.background).drawBehind {
        val step = 48.dp.toPx()
        var x = 0f
        while (x < size.width) { drawLine(grid, Offset(x, 0f), Offset(x, size.height)); x += step }
        var y = 0f
        while (y < size.height) { drawLine(grid, Offset(0f, y), Offset(size.width, y)); y += step }
    }.verticalScroll(rememberScrollState()).padding(18.dp), contentAlignment = Alignment.Center) {
        Column(Modifier.widthIn(max = 620.dp).fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("WUT BROWSER", Modifier.weight(1f), fontWeight = FontWeight.Black, letterSpacing = 2.sp,
                    color = colors.primary, fontSize = 15.sp)
                Text(BuildConfig.VERSION_NAME, color = colors.onSurfaceVariant, fontSize = 13.sp)
            }
            Text(if (th) "ศูนย์เกม" else "Game hub", fontWeight = FontWeight.Bold, fontSize = 28.sp)
            Surface(onClick = play, shape = RoundedCornerShape(18.dp), color = colors.primary) {
                Row(Modifier.fillMaxWidth().background(Brush.horizontalGradient(listOf(colors.primary, colors.secondary)))
                    .heightIn(min = 92.dp).padding(16.dp), verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                    Icon(Icons.Default.SportsEsports, null, Modifier.size(36.dp))
                    Text(if (th) "เล่น Wolvesville" else "Play Wolvesville", Modifier.weight(1f),
                        fontSize = 20.sp, fontWeight = FontWeight.ExtraBold)
                    Icon(Icons.Default.PlayArrow, null)
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                HubAction(Icons.Default.Add, if (th) "แท็บใหม่" else "New tab", Modifier.weight(1f), newTab)
                HubAction(Icons.Default.Star, if (th) "คลังเกม" else "Game library", Modifier.weight(1f), games)
            }
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                HubAction(Icons.Default.Cloud, if (th) "เล่นบนคลาวด์" else "Cloud Play", Modifier.weight(1f), cloud)
                HubAction(Icons.Default.Cast, if (th) "แอปบนโฮสต์" else "Host apps", Modifier.weight(1f), apps)
            }
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                HubAction(Icons.Default.SportsEsports, if (th) "จัดการเกม Android" else "Android Game Manager", Modifier.weight(1f), manage)
                HubAction(Icons.Default.Settings, if (th) "ตั้งค่าและอัปเดต" else "Settings & updates", Modifier.weight(1f), settings)
            }
        }
    }
}

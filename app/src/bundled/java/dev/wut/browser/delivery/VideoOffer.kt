package dev.wut.browser.delivery

import androidx.compose.runtime.Composable
import dev.wut.browser.MainActivity

// Full builds have no download client, lab trust, split installer or receiver.
@Composable
internal fun VideoOffer(activity: MainActivity, th: Boolean, onDismiss: () -> Unit, onSnapshots: () -> Unit) = Unit

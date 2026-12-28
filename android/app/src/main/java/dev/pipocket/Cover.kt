// The app's own screens over Pi's page. One stage's words leave upwards as the next one's rise; the mark stays and
// changes what it does, so the way from the splash to the page reads as one movement.

package dev.pipocket

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.SizeTransform
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.MutableTransitionState
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.StartOffset
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import com.google.zxing.BarcodeFormat
import com.journeyapps.barcodescanner.BarcodeView
import com.journeyapps.barcodescanner.DefaultDecoderFactory

/** What a person does on the cover. */
sealed interface Act {
	data object Scan : Act
	data object Back : Act
	data class Open(val address: Address) : Act
	data object Retry : Act
	data object Forget : Act
	data object Tailscale : Act
}

private val EMPHASIZED = CubicBezierEasing(0.2f, 0f, 0f, 1f)
private val CORAL = Color(0xFFE4897B)
private val BLUE = Color(0xFF4A8DB5)
private val GOLD = Color(0xFFEBB55A)

fun canvasOf(dark: Boolean): Int = if (dark) 0xFF141414.toInt() else 0xFFFDFDFD.toInt()

@Composable
fun Cover(
	stage: Stage,
	dark: Boolean,
	cameraRefused: Boolean,
	tailscaleHere: Boolean,
	act: (Act) -> Unit,
	hidden: () -> Unit,
) {
	val ink = if (dark) Color(0xFFF2F2F2) else Color(0xFF161616)
	val colors = if (dark) {
		darkColorScheme(primary = Color(0xFF8FC1E0), onPrimary = Color(0xFF0E2A3A), background = Color(canvasOf(true)), onBackground = ink)
	} else {
		lightColorScheme(primary = Color(0xFF2B647F), onPrimary = Color.White, background = Color(canvasOf(false)), onBackground = ink)
	}
	// Its last stage stays drawn while the cover leaves.
	var last by remember { mutableStateOf(stage) }
	if (stage != Stage.Showing) last = stage
	val seen = remember { MutableTransitionState(stage != Stage.Showing) }
	seen.targetState = stage != Stage.Showing
	LaunchedEffect(seen.isIdle, seen.currentState) { if (seen.isIdle && !seen.currentState) hidden() }

	MaterialTheme(colorScheme = colors) {
		AnimatedVisibility(
			seen,
			enter = fadeIn(tween(200)),
			exit = fadeOut(tween(260)) + scaleOut(tween(380, easing = EMPHASIZED), targetScale = 1.08f),
		) {
			AnimatedContent(
				last is Stage.Scanning,
				Modifier.fillMaxSize().background(colors.background),
				transitionSpec = {
					(fadeIn(tween(260, 90)) + scaleIn(tween(350, easing = EMPHASIZED), 0.94f)) togetherWith fadeOut(tween(120))
				},
				label = "scanner",
			) { scanning -> if (scanning) Scanner(act) else Still(last, cameraRefused, tailscaleHere, act) }
		}
	}
}

/** Every stage but the scanner: the mark, words, and what to do. */
@Composable
private fun Still(stage: Stage, cameraRefused: Boolean, tailscaleHere: Boolean, act: (Act) -> Unit) {
	Column(
		Modifier.fillMaxSize().safeDrawingPadding().imePadding().verticalScroll(rememberScrollState()).padding(horizontal = 28.dp),
		verticalArrangement = Arrangement.Center,
		horizontalAlignment = Alignment.CenterHorizontally,
	) {
		Mark(works = stage is Stage.Opening, sleeps = stage is Stage.Away)
		AnimatedContent(
			stage,
			Modifier.widthIn(max = 420.dp).padding(top = 28.dp),
			contentKey = { if (it is Stage.Opening) "opening" else it },
			transitionSpec = {
				(fadeIn(tween(280, 100)) + slideInVertically(tween(380, 60, EMPHASIZED)) { 48 }) togetherWith
					(fadeOut(tween(110)) + slideOutVertically(tween(180)) { -32 }) using SizeTransform(clip = false) { _, _ -> tween(320, easing = EMPHASIZED) }
			},
			contentAlignment = Alignment.TopCenter,
			label = "stage",
		) { now -> Words(now, cameraRefused, tailscaleHere, act) }
	}
}

@Composable
private fun Words(stage: Stage, cameraRefused: Boolean, tailscaleHere: Boolean, act: (Act) -> Unit) {
	Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
		when (stage) {
			Stage.Welcome -> {
				Title(stringResource(R.string.welcome_title))
				Detail(stringResource(R.string.welcome_text))
				Join(cameraRefused, act)
				if (!tailscaleHere) Quiet(R.string.get_tailscale) { act(Act.Tailscale) }
			}
			is Stage.SignedOut -> {
				Title(stringResource(R.string.signed_out_title))
				Detail(stringResource(R.string.signed_out_text, stage.host))
				Join(cameraRefused, act)
				Quiet(R.string.other_pi) { act(Act.Forget) }
			}
			is Stage.Opening -> {
				Detail(stringResource(R.string.opening, stage.host), Modifier.semantics { liveRegion = LiveRegionMode.Polite })
				AnimatedVisibility(stage.slow, enter = fadeIn() + expandVertically(), exit = fadeOut() + shrinkVertically()) {
					Column(horizontalAlignment = Alignment.CenterHorizontally) {
						Detail(stringResource(R.string.slow))
						Quiet(R.string.retry) { act(Act.Retry) }
						Quiet(R.string.other_pi) { act(Act.Forget) }
					}
				}
			}
			is Stage.Away -> {
				Title(stringResource(R.string.away_title))
				Detail(
					when (stage.why) {
						Why.Offline -> stringResource(R.string.away_offline)
						Why.NotPi -> stringResource(R.string.away_not_pi, stage.host)
						Why.Unsafe -> stringResource(R.string.away_unsafe, stage.host)
						Why.OldWebView -> stringResource(R.string.away_old)
						Why.NoAnswer -> stringResource(
							if (stage.host.endsWith(".ts.net")) R.string.away_tailscale else R.string.away_other,
							stage.host,
						)
					},
				)
				if (stage.why != Why.OldWebView) {
					Main(R.string.retry) { act(Act.Retry) }
					if (stage.why == Why.NoAnswer && stage.host.endsWith(".ts.net"))
						Quiet(if (tailscaleHere) R.string.open_tailscale else R.string.get_tailscale) { act(Act.Tailscale) }
					Quiet(R.string.other_pi) { act(Act.Forget) }
				}
			}
			is Stage.Scanning, Stage.Showing -> Unit
		}
	}
}

/** The two ways to a Pi: its code, or its link typed or pasted. */
@Composable
private fun Join(cameraRefused: Boolean, act: (Act) -> Unit) {
	var types by rememberSaveable { mutableStateOf(false) }
	var text by rememberSaveable { mutableStateOf("") }
	var wrong by remember { mutableStateOf(false) }
	val feel = LocalHapticFeedback.current
	val go = {
		val address = addressOf(text)
		wrong = address == null
		if (address == null) feel.performHapticFeedback(HapticFeedbackType.Reject) else act(Act.Open(address))
	}
	Main(R.string.scan) { act(Act.Scan) }
	AnimatedVisibility(cameraRefused, enter = fadeIn() + expandVertically()) { Detail(stringResource(R.string.scan_camera)) }
	AnimatedContent(types, label = "typing") { open ->
		Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
			if (!open) Quiet(R.string.type) { types = true }
			else {
				OutlinedTextField(
					text,
					{ text = it; wrong = false },
					Modifier.fillMaxWidth().padding(top = 16.dp),
					label = { Text(stringResource(R.string.type_label)) },
					supportingText = if (wrong) ({ Text(stringResource(R.string.type_wrong)) }) else null,
					isError = wrong,
					singleLine = true,
					shape = RoundedCornerShape(16.dp),
					keyboardOptions = KeyboardOptions(
						capitalization = KeyboardCapitalization.None,
						autoCorrectEnabled = false,
						keyboardType = KeyboardType.Uri,
						imeAction = ImeAction.Go,
					),
					keyboardActions = KeyboardActions(onGo = { go() }),
				)
				Main(R.string.open, enabled = text.isNotBlank()) { go() }
			}
		}
	}
}

@Composable
private fun Title(text: String) = Text(
	text,
	Modifier.semantics { heading() },
	color = MaterialTheme.colorScheme.onBackground,
	fontSize = 24.sp,
	fontWeight = FontWeight.SemiBold,
	lineHeight = 30.sp,
	textAlign = TextAlign.Center,
)

@Composable
private fun Detail(text: String, modifier: Modifier = Modifier) = Text(
	text,
	modifier.padding(top = 10.dp),
	color = MaterialTheme.colorScheme.onBackground.copy(alpha = 0.7f),
	fontSize = 16.sp,
	lineHeight = 23.sp,
	textAlign = TextAlign.Center,
)

@Composable
private fun Main(words: Int, enabled: Boolean = true, press: () -> Unit) {
	val touch = remember { MutableInteractionSource() }
	val pressed by touch.collectIsPressedAsState()
	val size by animateFloatAsState(if (pressed) 0.96f else 1f, spring(Spring.DampingRatioMediumBouncy, Spring.StiffnessMedium), label = "press")
	Button(
		press,
		Modifier.padding(top = 24.dp).fillMaxWidth().heightIn(min = 54.dp).scale(size),
		enabled = enabled,
		shape = RoundedCornerShape(18.dp),
		colors = ButtonDefaults.buttonColors(),
		interactionSource = touch,
	) { Text(stringResource(words), fontSize = 17.sp, fontWeight = FontWeight.Medium) }
}

@Composable
private fun Quiet(words: Int, press: () -> Unit) =
	TextButton(press, Modifier.padding(top = 8.dp).heightIn(min = 48.dp)) { Text(stringResource(words), fontSize = 16.sp) }

/** The mark: its blocks land one by one, take turns while something is on its way, and fade while Pi is away. */
@Composable
private fun Mark(works: Boolean, sleeps: Boolean) {
	var landed by rememberSaveable { mutableStateOf(false) }
	LaunchedEffect(Unit) { landed = true }
	val calm by animateFloatAsState(if (works) 1f else 0f, tween(400), label = "works")
	val light by animateFloatAsState(if (sleeps) 0.35f else 1f, tween(500), label = "sleeps")
	val wave = rememberInfiniteTransition(label = "wave")
	val blocks = listOf(
		Block(CORAL, Offset(0f, 0f), Size(42f, 11f)),
		Block(BLUE, Offset(6f, 11f), Size(11f, 27f)),
		Block(GOLD, Offset(25f, 11f), Size(11f, 27f)),
	)
	val drops = blocks.mapIndexed { index, _ ->
		animateFloatAsState(if (landed) 0f else 1f, tween(420, 60 * index, EMPHASIZED), label = "lands")
	}
	val lifts = blocks.mapIndexed { index, _ ->
		wave.animateFloat(
			0f, 1f,
			infiniteRepeatable(tween(620, easing = CubicBezierEasing(0.4f, 0f, 0.6f, 1f)), RepeatMode.Reverse, StartOffset(150 * index)),
			label = "lifts",
		)
	}
	Canvas(Modifier.size(84.dp, 76.dp).clearAndSetSemantics { }) {
		val unit = size.width / 42f
		blocks.forEachIndexed { index, block ->
			val up = lifts[index].value * calm * 4f + drops[index].value * 14f
			drawRect(
				block.color,
				Offset(block.at.x * unit, (block.at.y - up) * unit),
				Size(block.size.width * unit, block.size.height * unit),
				alpha = light * (1f - drops[index].value),
			)
		}
	}
}

private class Block(val color: Color, val at: Offset, val size: Size)

@Composable
private fun Scanner(act: (Act) -> Unit) {
	val feel = LocalHapticFeedback.current
	var wrong by remember { mutableStateOf(false) }
	val edge by animateFloatAsState(if (wrong) 1f else 0f, label = "wrong")
	Box(Modifier.fillMaxSize().background(Color.Black)) {
		var camera by remember { mutableStateOf<BarcodeView?>(null) }
		AndroidView(
			{ context ->
				BarcodeView(context).apply {
					decoderFactory = DefaultDecoderFactory(listOf(BarcodeFormat.QR_CODE))
					decodeContinuous { result ->
						val address = addressOf(result.text)
						if (address == null) {
							if (!wrong) feel.performHapticFeedback(HapticFeedbackType.Reject)
							wrong = true
						} else {
							stopDecoding()
							feel.performHapticFeedback(HapticFeedbackType.Confirm)
							act(Act.Open(address))
						}
					}
					resume()
					camera = this
				}
			},
			Modifier.fillMaxSize(),
		)
		DisposableEffect(Unit) { onDispose { camera?.pause() } }
		Box(
			Modifier.align(Alignment.Center).size(248.dp).clip(RoundedCornerShape(28.dp))
				.border(3.dp, if (edge > 0.5f) CORAL else Color.White, RoundedCornerShape(28.dp)),
		)
		Column(
			Modifier.fillMaxSize().safeDrawingPadding().padding(28.dp),
			verticalArrangement = Arrangement.SpaceBetween,
			horizontalAlignment = Alignment.CenterHorizontally,
		) {
			Column(horizontalAlignment = Alignment.CenterHorizontally) {
				Text(stringResource(R.string.scan_title), color = Color.White, fontSize = 22.sp, fontWeight = FontWeight.SemiBold)
				Text(
					stringResource(if (wrong) R.string.type_wrong else R.string.scan_text),
					Modifier.padding(top = 8.dp),
					color = Color.White.copy(alpha = 0.8f),
					fontSize = 16.sp,
					textAlign = TextAlign.Center,
				)
			}
			TextButton({ act(Act.Back) }) { Text(stringResource(R.string.cancel), color = Color.White, fontSize = 17.sp) }
		}
	}
}

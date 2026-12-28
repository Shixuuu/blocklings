// The app's own screens over Pi's page: Pi's logo, and under it only what there is to press. The logo stands where the
// splash had it and stays from stage to stage, so the way from the splash to the page reads as one movement.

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
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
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
import androidx.compose.ui.draw.scale
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.util.lerp
import androidx.compose.ui.viewinterop.AndroidView
import com.google.zxing.BarcodeFormat
import com.journeyapps.barcodescanner.BarcodeView
import com.journeyapps.barcodescanner.DefaultDecoderFactory
import kotlin.math.floor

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
private val CORAL = Color(0xFFE48A7A)
private val BLUE = Color(0xFF4F8EB3)
private val GOLD = Color(0xFFEAB65D)

fun canvasOf(dark: Boolean): Int = if (dark) 0xFF141414.toInt() else 0xFFFDFDFD.toInt()

@Composable
fun Cover(
	stage: Stage,
	fold: Fold?,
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
			) { scanning -> if (scanning) Scanner(fold, act) else Still(last, fold, cameraRefused, tailscaleHere, act) }
		}
	}
}

/** Every stage but the scanner: the logo, and what to do. */
@Composable
private fun Still(stage: Stage, fold: Fold?, cameraRefused: Boolean, tailscaleHere: Boolean, act: (Act) -> Unit) {
	// While Pi opens the logo has the whole window, as the splash gave it.
	val alone = stage is Stage.Opening && !stage.slow
	val parted by animateFloatAsState(if (alone) 0f else 1f, tween(380, easing = EMPHASIZED), label = "parted")
	Parted(fold, parted) {
		// As clear of the foot as of the status bar: the logo stays in the middle, and gets smaller where there is no room.
		val clear = WindowInsets.statusBars.asPaddingValues().calculateTopPadding() + 8.dp
		Box(Modifier.fillMaxSize().padding(vertical = clear), contentAlignment = Alignment.Center) {
			Logo(works = stage is Stage.Opening, sleeps = stage is Stage.Away)
		}
		AnimatedContent(
			stage,
			contentKey = {
				when (it) {
					is Stage.Opening -> it.slow
					// The same to the person: this phone has yet to be let in.
					is Stage.SignedOut -> Stage.Welcome
					else -> it
				}
			},
			transitionSpec = {
				(fadeIn(tween(280, 100)) + slideInVertically(tween(380, 60, EMPHASIZED)) { 48 }) togetherWith
					fadeOut(tween(110)) using SizeTransform(clip = false) { _, _ -> tween(380, easing = EMPHASIZED) }
			},
			contentAlignment = Alignment.TopCenter,
			label = "stage",
		) { now -> Actions(now, cameraRefused, tailscaleHere, act) }
	}
}

/**
 * The logo and what to do: one under the other, or beside each other in a low window, each on its own side of a crease.
 * Both stay the same however the phone is folded meanwhile, so what was typed does too. `parted`: how far they are from
 * the logo having it all.
 */
@Composable
private fun Parted(fold: Fold?, parted: Float, content: @Composable () -> Unit) {
	BoxWithConstraints(Modifier.fillMaxSize()) {
		val window = constraints
		Layout(content, Modifier.fillMaxSize().imePadding()) { (logo, acts), room ->
			val (width, height) = room.maxWidth to room.maxHeight
			// The window's own shape: what the keyboard leaves of it changes nothing.
			val beside = standOf(window.maxWidth, window.maxHeight, density, fold) == Stand.Beside
			val table = fold?.takeIf { !it.upright && it.end < height }
			val from = if (beside) fold?.end ?: (width / 2) else 0
			val top = table?.end ?: 0
			val below = acts.measure(Constraints(maxWidth = width - from, maxHeight = height - top))
			val logoWidth = if (beside) lerp(width, fold?.start ?: (width / 2), parted) else width
			val logoHeight = when {
				beside -> height
				table != null -> lerp(height, table.start, parted)
				else -> height - below.height
			}
			val above = logo.measure(Constraints.fixed(logoWidth, logoHeight))
			layout(width, height) {
				above.place(0, 0)
				val middle = from + (width - from - below.width) / 2
				below.place(middle, if (beside) (height - below.height) / 2 else if (table != null) top else height - below.height)
			}
		}
	}
}

@Composable
private fun Actions(stage: Stage, cameraRefused: Boolean, tailscaleHere: Boolean, act: (Act) -> Unit) {
	if (stage is Stage.Opening && !stage.slow) return
	val sides = WindowInsets.safeDrawing.only(WindowInsetsSides.Horizontal + WindowInsetsSides.Bottom)
	Column(
		Modifier.windowInsetsPadding(sides).verticalScroll(rememberScrollState())
			.padding(horizontal = 28.dp).padding(bottom = 20.dp).widthIn(max = 420.dp).fillMaxWidth(),
		horizontalAlignment = Alignment.CenterHorizontally,
	) {
		when (stage) {
			Stage.Welcome, is Stage.SignedOut -> Join(cameraRefused, act)
			is Stage.Opening -> {
				Quiet(R.string.retry) { act(Act.Retry) }
				Quiet(R.string.other_pi) { act(Act.Forget) }
			}
			is Stage.Away -> {
				Line(
					when (stage.why) {
						Why.Offline -> R.string.away_offline
						Why.NoAnswer -> R.string.away_no_answer
						Why.NotPi -> R.string.away_not_pi
						Why.Unsafe -> R.string.away_unsafe
						Why.OldWebView -> R.string.away_old
					},
				)
				if (stage.why != Why.OldWebView) {
					Main(R.string.retry) { act(Act.Retry) }
					if (stage.why == Why.NoAnswer && tailscaleHere && stage.host.endsWith(".ts.net"))
						Quiet(R.string.open_tailscale) { act(Act.Tailscale) }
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
	AnimatedVisibility(cameraRefused, enter = fadeIn() + expandVertically()) { Line(R.string.scan_camera) }
	AnimatedVisibility(!types) { Main(R.string.scan) { act(Act.Scan) } }
	AnimatedContent(types, label = "typing") { open ->
		Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
			if (!open) Quiet(R.string.type) { types = true }
			else {
				val field = remember { FocusRequester() }
				LaunchedEffect(Unit) { field.requestFocus() }
				OutlinedTextField(
					text,
					{ text = it; wrong = false },
					Modifier.fillMaxWidth().padding(top = 16.dp).focusRequester(field),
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

/** What is wrong, in one line, told aloud too. */
@Composable
private fun Line(words: Int) = Text(
	stringResource(words),
	Modifier.semantics { liveRegion = LiveRegionMode.Polite },
	color = MaterialTheme.colorScheme.onBackground.copy(alpha = 0.75f),
	fontSize = 17.sp,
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

/** Pi's logo, four blocks wide: its colours take turns while Pi is on its way, and it fades while Pi is away. */
@Composable
private fun Logo(works: Boolean, sleeps: Boolean) {
	val busy by animateFloatAsState(if (works) 1f else 0f, tween(400), label = "works")
	val light by animateFloatAsState(if (sleeps) 0.35f else 1f, tween(500), label = "sleeps")
	val wave = rememberInfiniteTransition(label = "wave")
	val dims = LOGO.indices.map { index ->
		wave.animateFloat(
			0f, 1f,
			infiniteRepeatable(tween(700, easing = CubicBezierEasing(0.4f, 0f, 0.6f, 1f)), RepeatMode.Reverse, StartOffset(230 * index)),
			label = "dims",
		)
	}
	val says = stringResource(if (works) R.string.opening else R.string.app)
	Canvas(Modifier.size(96.dp).semantics { contentDescription = says }) {
		// Whole pixels, so no seam shows between two blocks.
		val block = floor(size.minDimension / 4)
		val left = (size.width - 4 * block) / 2
		LOGO.forEachIndexed { index, (color, cells) ->
			for ((x, y, width, height) in cells)
				drawRect(
					color,
					Offset(left + x * block, y * block),
					Size(width * block, height * block),
					alpha = light * (1f - 0.6f * dims[index].value * busy),
				)
		}
	}
}

private data class Cells(val x: Int, val y: Int, val width: Int, val height: Int)

private val LOGO = listOf(
	CORAL to listOf(Cells(0, 0, 3, 1), Cells(2, 1, 1, 1)),
	BLUE to listOf(Cells(0, 1, 1, 3), Cells(1, 2, 1, 1)),
	GOLD to listOf(Cells(3, 2, 1, 2)),
)

@Composable
private fun Scanner(fold: Fold?, act: (Act) -> Unit) {
	val feel = LocalHapticFeedback.current
	var wrong by remember { mutableStateOf(false) }
	val edge by animateFloatAsState(if (wrong) 1f else 0f, label = "wrong")
	val says = stringResource(if (wrong) R.string.type_wrong else R.string.scanning)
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
		// Clear of the crease: the frame has the first of the two halves.
		val half = with(LocalDensity.current) { (fold?.start ?: 0).toDp() }
		val part = when {
			fold == null -> Modifier.fillMaxSize()
			fold.upright -> Modifier.fillMaxHeight().width(half)
			else -> Modifier.fillMaxWidth().height(half)
		}
		Box(part, contentAlignment = Alignment.Center) {
			Box(
				Modifier.size(248.dp).semantics { contentDescription = says; liveRegion = LiveRegionMode.Polite }
					.border(3.dp, if (edge > 0.5f) CORAL else Color.White, RoundedCornerShape(28.dp)),
			)
		}
		TextButton({ act(Act.Back) }, Modifier.align(Alignment.BottomCenter).safeDrawingPadding().padding(28.dp)) {
			Text(stringResource(R.string.cancel), color = Color.White, fontSize = 17.sp)
		}
	}
}

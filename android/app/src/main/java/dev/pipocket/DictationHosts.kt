// What puts dictation on the screen: Android's assistant, when the power button is held and Pi is the phone's assistant,
// over any app; or a window of the app's own, from the button in a chat, the icon's shortcut and Try it. Android hands
// its assistant a picture of the screen, so nothing is drawn until that is there, or late.

package dev.pipocket

import android.app.Activity
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Path
import android.graphics.PixelFormat
import android.graphics.RectF
import android.graphics.Region
import android.graphics.drawable.ColorDrawable
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.service.voice.VoiceInteractionService
import android.service.voice.VoiceInteractionSession
import android.service.voice.VoiceInteractionSessionService
import android.speech.RecognitionService
import android.speech.SpeechRecognizer
import android.view.HapticFeedbackConstants
import android.view.PixelCopy
import android.view.RoundedCorner
import android.view.View
import android.view.Window
import android.view.WindowInsets
import android.view.WindowManager.LayoutParams
import androidx.activity.ComponentActivity
import androidx.activity.addCallback
import androidx.activity.compose.setContent
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.waitForUpOrCancellation
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.withFrameMillis
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.platform.ViewCompositionStrategy
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.core.graphics.createBitmap
import androidx.core.view.WindowCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.LifecycleRegistry
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.setViewTreeLifecycleOwner
import androidx.savedstate.SavedStateRegistry
import androidx.savedstate.SavedStateRegistryController
import androidx.savedstate.SavedStateRegistryOwner
import androidx.savedstate.setViewTreeSavedStateRegistryOwner
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlin.math.abs

/** How long Android may take for its picture of the screen. */
private const val PICTURE_WITHIN = 300L

/** The phone's own numbers, in dp, where it tells them. */
fun screenOf(insets: WindowInsets?, width: Float, height: Float, density: Float): Screen {
	val curve = if (insets != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S)
		listOf(RoundedCorner.POSITION_BOTTOM_LEFT, RoundedCorner.POSITION_TOP_LEFT).firstNotNullOfOrNull(insets::getRoundedCorner)?.radius else null
	val cutout = insets?.displayCutout
	val path = if (cutout != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) cutout.cutoutPath else null
	val top = cutout?.boundingRectTop
	val hole = RectF().also { path?.computeBounds(it, true) }
	val camera = when {
		!hole.isEmpty && hole.top > 0 && hole.bottom < height * density / 4 -> hole.centerY()
		// Reaches from the edge down to the camera's foot, as wide as the camera.
		top != null && !top.isEmpty -> if (top.width() < top.height() * 1.5f) top.height() - top.width() / 2f else top.height() / 2f
		else -> 24 * density
	}
	val foot = insets?.getInsets(WindowInsets.Type.navigationBars())?.bottom ?: 0
	return Screen(width / density, height / density, ((curve ?: 0) / density).let { if (it > 0) it else 28f }, camera / density, maxOf(16f, foot / density))
}

/** `placed`: what of the screen takes touches now, in pixels; everything else is the app's below. */
@Composable
fun DictationView(now: Dictation, placed: (List<RectF>) -> Unit = {}) {
	val view = LocalView.current
	val scene = remember { DictationScene() }
	var clock by remember { mutableLongStateOf(SystemClock.uptimeMillis()) }
	val still = remember { !android.animation.ValueAnimator.areAnimatorsEnabled() }
	val setup = LocalConfiguration.current
	val dark = setup.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES
	val kept = remember { arrayOfNulls<Any>(3) }
	LaunchedEffect(Unit) {
		var last = emptyList<RectF>()
		while (true) {
			withFrameMillis { clock = SystemClock.uptimeMillis() }
			val over = now.phase == Phase.Sent || now.phase == Phase.Nothing || !now.open
			val by = view.resources.displayMetrics.density
			val takes = if (over) emptyList() else listOf(scene.botAt, scene.cancelAt, scene.sendAt)
				.map { RectF(it.left * by, it.top * by, it.right * by, it.bottom * by) }
			val moved = takes.size != last.size || takes.zip(last).any { (one, other) -> abs(one.top - other.top) > 4 || abs(one.left - other.left) > 4 }
			if (moved) {
				last = takes
				placed(takes)
			}
		}
	}
	val says = when (now.phase) {
		Phase.Sent, Phase.Nothing -> now.message
		else -> "${now.words.all.ifEmpty { now.hint }}. ${now.toWord}${now.bot.name}"
	}
	val act = view.context.let {
		listOf(
			CustomAccessibilityAction(it.getString(R.string.dictation_send)) { now.send(); true },
			CustomAccessibilityAction(it.getString(R.string.cancel)) { now.cancel(); true },
			CustomAccessibilityAction(it.getString(R.string.dictation_other_bot)) { now.turnTo(1); true },
		)
	}
	Canvas(
		Modifier.fillMaxSize().semantics {
			contentDescription = says
			customActions = act
			if (now.phase == Phase.Sent || now.phase == Phase.Nothing) liveRegion = LiveRegionMode.Polite
		}.pointerInput(Unit) {
			awaitEachGesture {
				val down = awaitFirstDown()
				val x = down.position.x / density
				val y = down.position.y / density
				if (scene.botAt.contains(x, y)) {
					down.consume()
					var at = down.position.x
					while (true) {
						val change = awaitPointerEvent().changes.firstOrNull { it.id == down.id } ?: break
						at = change.position.x
						change.consume()
						if (!change.pressed) break
					}
					val moved = at / density - x
					now.turnTo(if (moved > 24) -1 else 1)
					view.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
				} else if (scene.cancelAt.contains(x, y) || scene.sendAt.contains(x, y)) {
					val ends = scene.cancelAt.contains(x, y)
					if (waitForUpOrCancellation() != null) {
						view.performHapticFeedback(HapticFeedbackConstants.CONTEXT_CLICK)
						if (ends) now.cancel() else now.send()
					}
				}
			}
		},
	) {
		val insets = view.rootWindowInsets
		if (kept[0] !== insets || kept[1] != size || kept[2] == null) {
			kept[0] = insets
			kept[1] = size
			kept[2] = screenOf(insets, size.width, size.height, density)
		}
		val screen = kept[2] as Screen
		val at = clock
		drawIntoCanvas { scene.draw(it.nativeCanvas, now, at, screen, density, dark, fontScale, still) }
	}
}

/** Nothing of its own behind what is drawn, up to every edge, and the keys stay with the app below. */
private fun Window.isClear(takesKeys: Boolean) {
	setBackgroundDrawable(ColorDrawable(0))
	setFormat(PixelFormat.TRANSLUCENT)
	setLayout(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT)
	clearFlags(LayoutParams.FLAG_DIM_BEHIND)
	addFlags(LayoutParams.FLAG_LAYOUT_IN_SCREEN or LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS)
	if (!takesKeys) addFlags(LayoutParams.FLAG_NOT_FOCUSABLE or LayoutParams.FLAG_LAYOUT_NO_LIMITS)
	attributes = attributes.apply { layoutInDisplayCutoutMode = LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS }
	WindowCompat.setDecorFitsSystemWindows(this, false)
}

/** Kept by Android while Pi is the phone's assistant. */
class AssistantService : VoiceInteractionService() {
	override fun onReady() {
		super.onReady()
		running = this
		asks()
	}

	override fun onShutdown() {
		running = null
		super.onShutdown()
	}

	/** What Android gets together before a session: never the app's texts, and a picture only if it is wanted. */
	private fun asks() = setDisabledShowContext(unwanted(DictationLink(this)))

	companion object {
		private var running: AssistantService? = null

		fun isChosen(context: Context) = isActiveService(context, ComponentName(context, AssistantService::class.java))

		/** The person changed whether a picture goes along. */
		fun changed() = running?.asks()

		fun unwanted(link: DictationLink) = VoiceInteractionSession.SHOW_WITH_ASSIST or
			if (link.pictures) 0 else VoiceInteractionSession.SHOW_WITH_SCREENSHOT
	}
}

class AssistantSessions : VoiceInteractionSessionService() {
	override fun onNewSession(args: Bundle?): VoiceInteractionSession = AssistantSession(this)
}

private class AssistantSession(context: Context) : VoiceInteractionSession(context), SavedStateRegistryOwner, LifecycleOwner {
	private val alive = LifecycleRegistry(this)
	private val saved = SavedStateRegistryController.create(this)
	override val lifecycle: Lifecycle get() = alive
	override val savedStateRegistry: SavedStateRegistry get() = saved.savedStateRegistry

	private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
	private val main = Handler(Looper.getMainLooper())
	private val now by lazy { Dictation.of(context) }
	/** Whether the picture is taken, so that drawing may begin. */
	private var draws by mutableStateOf(false)
	private var isShown = false
	private var content: View? = null
	private var takes = emptyList<RectF>()
	private val late = Runnable {
		// One that comes after this has the bot in it.
		if (now.pictured && !draws) now.sees(null)
		begin()
	}

	override fun onCreate() {
		super.onCreate()
		saved.performAttach()
		saved.performRestore(null)
		alive.currentState = Lifecycle.State.CREATED
		window?.window?.isClear(false)
		setDisabledShowContext(AssistantService.unwanted(now.link))
		scope.launch { snapshotFlow { now.open }.collect { if (!it && isShown) hide() } }
	}

	override fun onCreateContentView(): View = ComposeView(context).also { view ->
		content = view
		view.setViewCompositionStrategy(ViewCompositionStrategy.DisposeOnViewTreeLifecycleDestroyed)
		view.setViewTreeLifecycleOwner(this)
		view.setViewTreeSavedStateRegistryOwner(this)
		view.setContent {
			if (draws) DictationView(now) {
				takes = it
				view.requestLayout()
			}
		}
	}

	override fun onShow(args: Bundle?, showFlags: Int) {
		super.onShow(args, showFlags)
		window?.window?.isClear(false)
		// Held again while it listens: that was all.
		if (isShown && now.open) return now.send()
		isShown = true
		alive.currentState = Lifecycle.State.RESUMED
		val withPicture = now.link.pictures && showFlags and SHOW_WITH_SCREENSHOT != 0
		draws = false
		if (!now.start(withPicture = withPicture)) {
			val settings = Intent(context, DictationSettings::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
			runCatching { startAssistantActivity(settings) }
			return hide()
		}
		main.removeCallbacks(late)
		if (withPicture) main.postDelayed(late, PICTURE_WITHIN) else begin()
	}

	override fun onHandleScreenshot(screenshot: Bitmap?) {
		if (draws || !now.pictured) return
		main.removeCallbacks(late)
		now.sees(screenshot)
		begin()
	}

	private fun begin() {
		if (draws) return
		now.appears()
		draws = true
	}

	override fun onComputeInsets(outInsets: Insets) {
		super.onComputeInsets(outInsets)
		outInsets.touchableInsets = Insets.TOUCHABLE_INSETS_REGION
		outInsets.touchableRegion.setEmpty()
		for (one in takes) outInsets.touchableRegion.op(one.left.toInt(), one.top.toInt(), one.right.toInt(), one.bottom.toInt(), Region.Op.UNION)
	}

	override fun onHide() {
		isShown = false
		draws = false
		takes = emptyList()
		main.removeCallbacks(late)
		// The person left, or the screen went off. What is on its way already isn't stopped by this.
		now.cancel()
		alive.currentState = Lifecycle.State.CREATED
		setDisabledShowContext(AssistantService.unwanted(now.link))
		super.onHide()
	}

	override fun onDestroy() {
		scope.cancel()
		alive.currentState = Lifecycle.State.DESTROYED
		super.onDestroy()
	}
}

/** Android has every assistant name one. Other apps get nothing written down here. */
class AssistantRecognition : RecognitionService() {
	override fun onStartListening(intent: Intent?, listener: Callback?) {
		runCatching { listener?.error(SpeechRecognizer.ERROR_CLIENT) }
	}

	override fun onCancel(listener: Callback?) = Unit

	override fun onStopListening(listener: Callback?) = Unit
}

/** Dictation in a window of the app's own. */
class DictationActivity : ComponentActivity() {
	private val now by lazy { Dictation.of(this) }

	override fun onCreate(savedInstanceState: Bundle?) {
		super.onCreate(savedInstanceState)
		window.isClear(true)
		val screen = taken
		taken = null
		if (!now.start(intent.getStringExtra(BOT).orEmpty(), screen != null)) {
			startActivity(Intent(this, DictationSettings::class.java))
			return finish()
		}
		if (screen != null) now.sees(screen)
		now.appears()
		onBackPressedDispatcher.addCallback(this) { now.cancel() }
		setContent { DictationView(now) }
		lifecycleScope.launch { snapshotFlow { now.open }.collect { if (!it) finish() } }
	}

	override fun onNewIntent(intent: Intent) {
		super.onNewIntent(intent)
		now.send()
	}

	override fun onStop() {
		super.onStop()
		if (!isFinishing && !isChangingConfigurations) now.cancel()
	}

	companion object {
		private const val BOT = "bot"
		/** What the app showed just before. */
		private var taken: Bitmap? = null

		/** Starts it over `from`, for `bot` or the one chosen for this, with a picture of `from` if one is wanted. */
		fun start(from: Activity, bot: String) {
			val open = {
				from.startActivity(Intent(from, DictationActivity::class.java).putExtra(BOT, bot))
			}
			val view = from.window.decorView
			if (!DictationLink(from).pictures || view.width == 0) return open()
			val screen = createBitmap(view.width, view.height)
			PixelCopy.request(from.window, screen, { result ->
				taken = if (result == PixelCopy.SUCCESS) screen else null
				open()
			}, Handler(Looper.getMainLooper()))
		}
	}
}

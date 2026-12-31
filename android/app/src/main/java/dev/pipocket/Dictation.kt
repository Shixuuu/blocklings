// One dictation at a time: from the first sound to the words being on their way to a bot. Recording starts at once, also
// while the model still loads; no pause counts until it is. When it stops, by a press, the power button or a pause, what was said is sent. A tap on the
// words stops it too and leaves them to be changed, for as long as the person likes; Copy puts them on the clipboard in
// place of sending them. Cancel, or leaving, does nothing with them. `DictationView` draws it, a host (`DictationHosts`) puts it over the screen.

package dev.pipocket

import android.Manifest.permission.RECORD_AUDIO
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.pm.PackageManager.PERMISSION_GRANTED
import android.graphics.Bitmap
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.SystemClock
import android.util.Log
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.TextFieldValue
import androidx.core.graphics.scale
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import java.io.ByteArrayOutputStream

enum class Phase { Arrive, Listening, Quiet, Editing, Writing, Sent, Copied, Nothing }

/** Whether nothing can be done with the words any more, or it is being done. */
val Phase.isPast get() = this == Phase.Writing || this == Phase.Sent || this == Phase.Copied || this == Phase.Nothing

/** Whether it only tells what has come of them. */
val Phase.isOver get() = this == Phase.Sent || this == Phase.Copied || this == Phase.Nothing

/** What a pause has come to: whether the bot waits, how far it is to being sent, and whether it is. */
data class Silence(val quiet: Boolean, val part: Float, val over: Boolean)

/** Nobody has spoken for `silent` ms after they had; `pause`: when it is sent, `0`: never by itself. */
fun silenceOf(silent: Long, pause: Int): Silence {
	val quiet = silent >= QUIET_AFTER
	if (pause <= 0 || !quiet) return Silence(quiet, 0f, false)
	val part = (silent - QUIET_AFTER).toFloat() / (pause - QUIET_AFTER).coerceAtLeast(1)
	return Silence(true, part.coerceIn(0f, 1f), silent >= pause)
}

/** For how long nobody has spoken, as far as that counts: words that aren't on the screen yet, nobody could have read. `ready`: since when all that was heard is, `0`: not yet. */
fun silentFor(now: Long, spoke: Long, ready: Long): Long = if (ready == 0L) 0 else now - maxOf(spoke, ready)

const val QUIET_AFTER = 900L
/** Nobody says anything at all. */
private const val GIVES_UP = 9_000L
private const val LONGEST = 5 * 60_000L
/** For how long Pi may take until the person is told it goes later. */
private const val ANSWERS_WITHIN = 6_000L
private const val WRITES_FOR = 900L
/** How long it says that the words were copied. */
const val COPIED_FOR = 1_300L
/** The last seconds' loudness, a step for every 20 ms. */
private const val STEPS = 120

class Dictation private constructor(private val context: Context) {
	private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
	val link = DictationLink(context)

	var open by mutableStateOf(false)
		private set
	var phase by mutableStateOf(Phase.Arrive)
		private set
	/** When this phase began, by `SystemClock.uptimeMillis`. */
	var since = 0L
		private set
	var words by mutableStateOf(Words("", ""))
		private set
	/** The words as the person changes them, with their cursor; `null`: they aren't, or the last of them is still written. */
	var draft by mutableStateOf<TextFieldValue?>(null)
		private set
	/** Said in the words' place once it is over. */
	var message by mutableStateOf("")
		private set
	var pauseIsOver = 0f
		private set
	var bots by mutableStateOf(emptyList<BotLook>())
		private set
	var bot by mutableStateOf(BotLook("", "", "T", "violet"))
		private set
	/** The last change of bots: from whom, which way and when. */
	var before: BotLook? = null
		private set
	var way = 1
		private set
	var switchedAt = 0L
		private set
	/** Whether a picture of the screen goes along. */
	var pictured by mutableStateOf(false)
		private set
	var style = DictationStyle.Clear
		private set

	/** The scene's few words of its own. */
	val hint: String = context.getString(R.string.dictation_speak)
	val sendWord: String = context.getString(R.string.dictation_send)
	val toWord: String = context.getString(R.string.dictation_to) + " "

	private val levels = FloatArray(STEPS)
	@Volatile private var step = 0
	private var recorder: Recorder? = null
	private var frames = Channel<Frame>(Channel.UNLIMITED)
	private var text: Deferred<String>? = null
	private var picture: Deferred<ByteArray?>? = null
	private var ticks: Job? = null
	private var startedAt = 0L
	/** Which dictation this is: what is left of one before it changes nothing here. */
	private var number = 0
	@Volatile private var spokeAt = 0L
	/** When speech was first heard. */
	@Volatile private var beganAt = 0L
	/** Since when the model keeps up with what is heard; `0`: it is still being loaded. */
	private var readyAt = 0L
	private var focus: AudioFocusRequest? = null

	/** What is still missing before anything can be dictated; `0`: nothing. */
	fun missing(): Int = when {
		context.checkSelfPermission(RECORD_AUDIO) != PERMISSION_GRANTED -> R.string.dictation_needs_microphone
		link.model == null -> R.string.dictation_needs_model
		link.bots.isEmpty() -> R.string.dictation_needs_pi
		else -> 0
	}

	/** How loud it was `ago` ms before now, 0 to 1. */
	fun levelAt(ago: Float): Float {
		val back = (ago / 20).toInt()
		if (back < 0 || back >= STEPS || phase.isOver) return 0f
		return levels[(step - back + STEPS) % STEPS]
	}

	/** Starts, for bot `to` or the one chosen for this; `false`: something is `missing`. */
	fun start(to: String = "", withPicture: Boolean = false): Boolean {
		if (open) return true
		val model = link.model
		if (missing() != 0 || model == null) return false
		bots = link.bots
		bot = bots.firstOrNull { it.id == to } ?: bots.firstOrNull { it.id == link.target } ?: bots.first()
		before = null
		words = Words("", "")
		draft = null
		message = ""
		pauseIsOver = 0f
		picture = null
		pictured = withPicture
		style = link.style
		levels.fill(0f)
		spokeAt = 0
		beganAt = 0
		readyAt = 0
		startedAt = now()
		number += 1
		open = true
		turn(Phase.Arrive)
		quietOthers(true)

		val heard = Channel<Frame>(Channel.UNLIMITED)
		frames = heard
		recorder = Recorder({ frame ->
			val next = (step + 1) % STEPS
			levels[next] = frame.level
			step = next
			if (frame.speech) {
				spokeAt = now()
				if (beganAt == 0L) beganAt = spokeAt
			}
			heard.trySend(frame)
		}, { scope.launch { if (heard === frames && open) nothing(R.string.dictation_no_microphone) } }).also(Recorder::start)
		text = scope.async(Speech.thread) {
			try {
				Speech.use(context, model, link.language) { listen(model, it, heard) }
			} catch (cancelled: CancellationException) {
				throw cancelled
			} catch (error: Throwable) {
				Log.w("Pi", "the speech model failed", error)
				// Told at once: no pause would ever send this. Whoever waits for the words already tells it himself.
				scope.launch { if (heard === frames && open && !phase.isPast && phase != Phase.Editing) nothing(R.string.dictation_failed) }
				throw error
			}
		}
		ticks = scope.launch { tick() }
		scope.launch { link.look() }
		return true
	}

	/** Writes down what comes in, until it ends; all of it. `took`: how long the model was loading, ms. */
	private suspend fun listen(model: SpeechModel, took: Long, heard: Channel<Frame>): String {
		var isReady = false
		var isTimed = false
		val live = LiveWords(model.stretch * RATE, Speech::write)
		while (true) {
			val waiting = mutableListOf(heard.receiveCatching().getOrNull() ?: break)
			while (true) waiting += heard.tryReceive().getOrNull() ?: break
			// Together as far as they are alike: writing takes longer than a frame.
			var from = 0
			while (from < waiting.size) {
				val speech = waiting[from].speech
				var to = from
				while (to < waiting.size && waiting[to].speech == speech) to += 1
				val some = waiting.subList(from, to)
				val samples = FloatArray(some.sumOf { it.samples.size })
				var at = 0
				for (one in some) {
					one.samples.copyInto(samples, at)
					at += one.samples.size
				}
				live.hear(samples, speech)?.let { now ->
					if (!isTimed && beganAt != 0L && now.all.isNotEmpty()) {
						isTimed = true
						link.started = (now() - beganAt).coerceAtLeast(1) to took
					}
					scope.launch { if (heard === frames && open) words = now }
				}
				from = to
			}
			if (!isReady) {
				isReady = true
				scope.launch { if (heard === frames) readyAt = now() }
			}
		}
		return live.finish()
	}

	private suspend fun tick() {
		while (open) {
			delay(40)
			val now = now()
			if (phase != Phase.Arrive && phase != Phase.Listening && phase != Phase.Quiet) return
			val spoke = spokeAt
			if (spoke == 0L) {
				if (now - startedAt > GIVES_UP) nothing(R.string.dictation_nothing)
				else if (phase == Phase.Arrive && now - since > (if (pictured) 1900 else 1100)) turn(Phase.Listening)
				continue
			}
			val silence = silenceOf(silentFor(now, spoke, readyAt), link.pause)
			pauseIsOver = silence.part
			when {
				silence.over || now - startedAt > LONGEST -> send()
				silence.quiet && phase != Phase.Quiet -> turn(Phase.Quiet)
				!silence.quiet && (phase == Phase.Quiet || (phase == Phase.Arrive && now - since > 700)) -> turn(Phase.Listening)
			}
		}
	}

	/** What was on the screen, taken before anything was drawn over it; `null`: this app allows none. */
	fun sees(screen: Bitmap?) {
		if (!open || picture != null) return
		if (screen == null) {
			pictured = false
			return
		}
		picture = scope.async(Dispatchers.Default) { runCatching { jpegOf(screen) }.getOrNull() }
	}

	/** It is on the screen from now on: the bot falls in from the start. */
	fun appears() {
		if (phase == Phase.Arrive) since = now()
	}

	fun turnTo(step: Int) {
		if (phase.isPast || bots.size < 2) return
		val at = bots.indexOfFirst { it.id == bot.id }
		before = bot
		way = if (step < 0) -1 else 1
		switchedAt = now()
		bot = bots[(at + step + bots.size) % bots.size]
	}

	/** Ends the recording and leaves the words to be changed; from now on nothing is sent by itself. */
	fun edit() {
		if (!open || phase.isPast || phase == Phase.Editing || words.all.isEmpty()) return
		hush()
		turn(Phase.Editing)
		val mine = number
		scope.launch {
			val said = written(mine) ?: return@launch
			// Sent or copied before the last word was there: that waits for it itself.
			if (number != mine || !open || phase != Phase.Editing) return@launch
			words = Words(said, "")
			draft = TextFieldValue(said, TextRange(said.length))
		}
	}

	/** The person changed the words, or only moved the cursor. */
	fun edited(to: TextFieldValue) {
		if (phase == Phase.Editing && draft != null) draft = to
	}

	/** All that was said, once it is written down; `null`: there is nothing, and the person is told. */
	private suspend fun written(mine: Int): String? {
		val said = try {
			text?.await().orEmpty()
		} catch (cancelled: CancellationException) {
			throw cancelled
		} catch (error: Throwable) {
			Log.w("Pi", "nothing was written down", error)
			if (number == mine) nothing(R.string.dictation_failed)
			return null
		}
		if (said.isEmpty() && number == mine) nothing(R.string.dictation_nothing)
		return said.ifEmpty { null }
	}

	/** Ends the recording, or the changing, and hands `use` the words as they are then, and which dictation they are of. */
	private fun finish(use: suspend (said: String, mine: Int) -> Unit) {
		if (!open || phase.isPast) return
		val changed = draft?.text?.trim()
		// Everything was deleted: there is Cancel for that.
		if (changed != null && changed.isEmpty()) return
		hush()
		if (spokeAt == 0L) return nothing(R.string.dictation_nothing)
		if (changed != null) words = Words(changed, "")
		draft = null
		turn(Phase.Writing)
		val mine = number
		scope.launch {
			val said = changed ?: written(mine) ?: return@launch
			if (number == mine) words = Words(said, "")
			use(said, mine)
		}
	}

	/** Tells for `time` ms what has come of the words, then goes. */
	private suspend fun tells(mine: Int, how: Phase, what: String, time: Long) {
		if (number != mine) return
		message = what
		turn(how)
		delay(time)
		if (number == mine) close()
	}

	/** Puts the words on the clipboard, and sends nothing. */
	fun copy() = finish { said, mine ->
		val board = context.getSystemService(ClipboardManager::class.java)
		try {
			board.setPrimaryClip(ClipData.newPlainText(context.getString(R.string.dictation), said))
		} catch (error: RuntimeException) {
			Log.w("Pi", "nothing was copied", error)
			if (number != mine) return@finish
			// The words stay, to be sent or copied again.
			draft = TextFieldValue(said, TextRange(said.length))
			return@finish turn(Phase.Editing)
		}
		tells(mine, Phase.Copied, context.getString(R.string.dictation_copied), COPIED_FOR)
	}

	/** Sends the words to the bot, with the picture if there is one. */
	fun send() {
		val (seen, to) = picture to bot
		finish { said, mine ->
			// From here on it is kept: nothing takes it back, whatever becomes of what is on the screen.
			val id = withContext(NonCancellable) { link.add(to.id, said, seen?.await()) }
			val went = scope.async { link.flush() }
			withTimeoutOrNull(ANSWERS_WITHIN) { went.await() }
			delay((WRITES_FOR - (now() - since)).coerceIn(0, WRITES_FOR))
			val what = if (link.waits(id)) R.string.dictation_later else R.string.dictation_sent
			tells(mine, Phase.Sent, context.getString(what, to.name), 2_200)
		}
	}

	/** Ends it, and nothing is sent. What is on its way already goes on. */
	fun cancel() {
		if (!open) return
		if (phase == Phase.Writing || phase.isOver) return close()
		hush()
		text?.cancel()
		close()
	}

	private fun nothing(why: Int) {
		hush()
		text?.cancel()
		message = context.getString(why)
		turn(Phase.Nothing)
		val mine = number
		scope.launch {
			delay(1_800)
			if (number == mine && phase == Phase.Nothing) close()
		}
	}

	private fun hush() {
		ticks?.cancel()
		recorder?.stop()
		recorder = null
		frames.close()
		pauseIsOver = 0f
		quietOthers(false)
	}

	private fun close() {
		open = false
		draft = null
	}

	private fun turn(next: Phase) {
		since = now()
		phase = next
	}

	/** Music makes room for the microphone. */
	private fun quietOthers(on: Boolean) {
		val audio = context.getSystemService(AudioManager::class.java)
		focus?.let(audio::abandonAudioFocusRequest)
		focus = null
		if (!on) return
		val speech = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANT)
			.setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build()
		focus = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_EXCLUSIVE).setAudioAttributes(speech).build()
			.also(audio::requestAudioFocus)
	}

	private fun now() = SystemClock.uptimeMillis()

	companion object {
		private const val LONG_SIDE = 1800
		private var only: Dictation? = null

		/** On the main thread, as everything here. */
		fun of(context: Context): Dictation = only ?: Dictation(context.applicationContext).also { only = it }

		private fun jpegOf(screen: Bitmap): ByteArray {
			val plain = if (screen.config == Bitmap.Config.HARDWARE) screen.copy(Bitmap.Config.ARGB_8888, false) else screen
			val by = LONG_SIDE.toFloat() / maxOf(plain.width, plain.height)
			val small = if (by < 1) plain.scale((plain.width * by).toInt(), (plain.height * by).toInt()) else plain
			return ByteArrayOutputStream().also { small.compress(Bitmap.CompressFormat.JPEG, 82, it) }.toByteArray()
		}
	}
}

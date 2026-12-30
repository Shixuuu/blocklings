// Hearing: the microphone, telling speech from silence, and live words out of models that only take whole recordings.
// All three come from Open WhisperFlow (Shixuuu/open-whisperflow, Apache-2.0), cut down to what is used here.

package dev.pipocket

import android.annotation.SuppressLint
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.os.Process
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.sqrt

const val RATE = 16_000
/** Samples in 20 ms. */
const val FRAME = RATE / 50

/** 20 ms of sound: whether somebody speaks in it, and how loud it is, 0 to 1. */
class Frame(val samples: FloatArray, val speech: Boolean, val level: Float)

/** Tells speech from the noise of the place, which it goes on measuring. */
class Ear {
	private var floor = -52f
	private var level = 0f
	private var speech = false
	private var above = 0
	private var below = 0

	fun hear(samples: FloatArray): Frame {
		var sum = 0.0
		for (one in samples) sum += one * one
		val db = (20 * log10(max(sqrt(sum / max(samples.size, 1)), 1e-5))).toFloat()
		if (!speech) {
			if (db >= max(-42f, floor + 10)) above += 1
			else {
				above = 0
				floor = (floor + 0.02f * (db - floor)).coerceIn(-68f, -30f)
			}
			if (above >= 4) {
				speech = true
				below = 0
			}
		} else {
			below = if (db < max(-46f, floor + 6)) below + 1 else 0
			if (below >= 13) {
				speech = false
				above = 0
			}
		}
		val target = ((db + 55) / 45).coerceIn(0f, 1f)
		level += (if (target > level) 0.55f else 0.14f) * (target - level)
		return Frame(samples, speech, level)
	}
}

/** Records until it is stopped, each frame to `heard`, on a thread of its own; `failed`: the microphone gives nothing. */
class Recorder(private val heard: (Frame) -> Unit, private val failed: () -> Unit) {
	@Volatile private var runs = true
	private val thread = Thread(::record, "dictation-microphone")

	fun start() = thread.start()

	/** Nothing is heard any more once this is back. */
	fun stop() {
		runs = false
		runCatching { thread.join(500) }
	}

	@SuppressLint("MissingPermission")
	private fun record() {
		Process.setThreadPriority(Process.THREAD_PRIORITY_URGENT_AUDIO)
		val least = AudioRecord.getMinBufferSize(RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
		val source = runCatching {
			AudioRecord(
				MediaRecorder.AudioSource.VOICE_RECOGNITION, RATE, AudioFormat.CHANNEL_IN_MONO,
				AudioFormat.ENCODING_PCM_16BIT, max(least, FRAME * 2 * 8),
			)
		}.getOrNull()
		if (source == null || source.state != AudioRecord.STATE_INITIALIZED) {
			source?.release()
			return failed()
		}
		try {
			source.startRecording()
			if (source.recordingState != AudioRecord.RECORDSTATE_RECORDING) return failed()
			val ear = Ear()
			val raw = ShortArray(FRAME)
			// The first tenth of a second is the microphone's own click.
			var skip = 5
			while (runs) {
				val read = source.read(raw, 0, FRAME, AudioRecord.READ_BLOCKING)
				if (read < 0) return if (runs) failed() else Unit
				if (skip > 0) skip -= 1
				else if (read > 0) heard(ear.hear(FloatArray(read) { raw[it] / 32768f }))
			}
		} catch (_: IllegalStateException) {
			if (runs) failed()
		} finally {
			runCatching { source.stop() }
			source.release()
		}
	}
}

/** What was heard so far: words that stay, and the newest, which may still change. */
data class Words(val sure: String, val live: String) {
	val all: String get() = join(sure, live)
}

private fun join(first: String, second: String) =
	if (first.isEmpty()) second else if (second.isEmpty()) first else "$first $second"

/**
 * Live words from a model that only takes whole recordings: the last seconds are written down again and again, and words
 * two passes agree on stay. After a pause, or `most` samples, a stretch is done with and the next begins.
 */
class LiveWords(
	private val most: Int,
	private val write: (FloatArray) -> String,
	private val now: () -> Long = { System.nanoTime() / 1_000_000 },
) {
	private var stretch = FloatArray(RATE * 8)
	private var size = 0
	private val before = ArrayDeque<FloatArray>()
	private var started = false
	private val done = mutableListOf<String>()
	private val agreed = mutableListOf<String>()
	private var last = emptyList<String>()
	private var writtenSize = 0
	private var writtenAt = 0L
	private var spokenAt = 0L
	private var fresh = false
	private var takes = 0.0

	/** Takes sound; the words now, where there is something new to them. */
	fun hear(samples: FloatArray, speech: Boolean): Words? {
		val at = now()
		if (!started) {
			before += samples
			if (!speech) {
				while (before.sumOf { it.size } > RATE / 4) before.removeFirst()
				return null
			}
			started = true
			before.forEach(::add)
			before.clear()
		} else add(samples)
		if (speech) {
			fresh = true
			spokenAt = at
		}
		if (size >= most) return settle(split(write(stretch.copyOf(size))))
		if (!speech && !fresh && last.isNotEmpty() && at - spokenAt >= 900) return settle(last)
		if (!fresh || size < RATE / 5 || size == writtenSize) return null
		// Never more than two thirds of the time is spent writing.
		if (writtenAt != 0L && at - writtenAt < (takes * 1.45).toLong().coerceIn(350, 1200)) return null

		val words = split(write(stretch.copyOf(size)))
		writtenAt = now()
		takes = if (takes == 0.0) (writtenAt - at).toDouble() else takes + 0.35 * (writtenAt - at - takes)
		writtenSize = size
		fresh = false
		if (words.isEmpty()) return null
		val same = words.zip(last).takeWhile { (one, other) -> one == other }.size
		if (same > agreed.size) agreed += words.subList(agreed.size, same)
		last = words
		return Words((done + agreed).joinToString(" "), words.drop(agreed.size).joinToString(" "))
	}

	/** Everything, the last stretch written down once more as a whole. */
	fun finish(): String {
		val rest = if (started && size > 0 && !(last.isNotEmpty() && size == writtenSize)) split(write(stretch.copyOf(size))) else last
		val all = join(done.joinToString(" "), (rest.ifEmpty { agreed }).joinToString(" "))
		restart()
		done.clear()
		return all
	}

	private fun settle(words: List<String>): Words {
		done += words.ifEmpty { agreed.toList() }
		restart()
		return Words(done.joinToString(" "), "")
	}

	private fun restart() {
		size = 0
		started = false
		before.clear()
		agreed.clear()
		last = emptyList()
		writtenSize = 0
		writtenAt = 0
		fresh = false
	}

	private fun add(samples: FloatArray) {
		if (size + samples.size > stretch.size) stretch = stretch.copyOf(max(stretch.size * 2, size + samples.size))
		samples.copyInto(stretch, size)
		size += samples.size
	}

	private fun split(text: String) = text.trim().split(Regex("\\s+")).filter(String::isNotEmpty)
}

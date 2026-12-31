package dev.pipocket

import org.json.JSONArray
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.PI
import kotlin.math.sin

class DictationTest {
	private fun sound(ms: Int, loud: Float) = FloatArray(RATE / 1000 * ms) { (loud * sin(2 * PI * 220 * it / RATE)).toFloat() }

	@Test fun `tells speech from silence and lets short gaps pass`() {
		val ear = Ear()
		fun hear(ms: Int, loud: Float) = List(ms / 20) { ear.hear(sound(20, loud)).speech }
		assertTrue("a quiet room", hear(1000, 0.001f).none { it })
		assertTrue("one click is no speech", hear(40, 0.3f).none { it })
		hear(100, 0.001f)
		assertTrue(hear(400, 0.3f).last())
		assertTrue("between two words", hear(200, 0.001f).all { it })
		assertFalse(hear(200, 0.001f).last())
	}

	/** Writes down one word for each half second of sound. */
	private class Model(val clock: LongArray) {
		val words = "one two three four five six seven eight nine ten eleven twelve".split(" ")
		var from = 0
		var calls = 0
		fun write(samples: FloatArray): String {
			calls += 1
			clock[0] += 50
			return words.drop(from).take(samples.size / (RATE / 2)).joinToString(" ")
		}
	}

	@Test fun `keeps the words two passes agree on, and all of them in the end`() {
		val clock = longArrayOf(1000)
		val model = Model(clock)
		val live = LiveWords(20 * RATE, model::write) { clock[0] }
		assertNull("silence isn't written down", live.hear(FloatArray(FRAME), false))
		assertEquals(0, model.calls)
		val seen = mutableListOf<Words>()
		repeat(150) {
			clock[0] += 20
			live.hear(FloatArray(FRAME), true)?.let(seen::add)
		}
		assertTrue(seen.size > 3)
		assertTrue("the newest may change", seen.any { it.live.isNotEmpty() })
		for ((one, next) in seen.zipWithNext()) assertTrue("what stays, stays", next.sure.startsWith(one.sure))
		assertEquals("one two three four five six", live.finish())
		assertEquals("nothing is left for the next", "", live.finish())
	}

	@Test fun `goes on after a pause without writing the old again`() {
		val clock = longArrayOf(1000)
		val model = Model(clock)
		val live = LiveWords(20 * RATE, model::write) { clock[0] }
		fun hear(times: Int, speech: Boolean) = repeat(times) {
			clock[0] += 20
			live.hear(FloatArray(FRAME), speech)
		}
		hear(100, true)
		hear(120, false)
		model.from = 6
		hear(100, true)
		val all = live.finish()
		assertTrue(all, all.startsWith("one two three four"))
		assertTrue(all, all.contains("seven eight nine ten"))
		assertEquals("each once", all.split(" ").size, all.split(" ").toSet().size)
	}

	@Test fun `ends a stretch that gets too long for the model`() {
		val clock = longArrayOf(1000)
		var longest = 0
		val live = LiveWords(2 * RATE, { longest = maxOf(longest, it.size); "word" }) { clock[0] }
		repeat(500) {
			clock[0] += 20
			live.hear(FloatArray(FRAME), true)
		}
		assertTrue("$longest", longest <= 2 * RATE + FRAME)
		assertTrue(live.finish().split(" ").size >= 5)
	}

	@Test fun `cuts where it is quietest, and loses no sound`() {
		val clock = longArrayOf(1000)
		val parts = mutableListOf<Int>()
		val live = LiveWords(4 * RATE, { parts += it.size; clock[0] += 5; "w" }) { clock[0] }
		// Loud, but for a tenth of a second after three.
		repeat(200) { at ->
			clock[0] += 20
			live.hear(sound(20, if (at in 150..154) 0.001f else 0.4f), true)
		}
		val ends = parts.filter { it in 3 * RATE - 1600..3 * RATE + 3200 }
		assertTrue("$parts", parts[parts.size - 2] in ends)
		assertEquals("the rest goes on", 4 * RATE, parts[parts.size - 2] + parts.last())
	}

	@Test fun `keeps the moment before the first word, in however long a piece the silence came`() {
		/** All the model is given of 0.6 s of silence, in pieces of `by` ms, and then 0.4 s of speech. */
		fun given(by: Int): Int {
			val clock = longArrayOf(1000)
			var most = 0
			val live = LiveWords(20 * RATE, { most = maxOf(most, it.size); "word" }) { clock[0] }
			repeat(600 / by) {
				clock[0] += by.toLong()
				live.hear(FloatArray(RATE / 1000 * by), false)
			}
			live.hear(FloatArray(RATE / 1000 * 400), true)
			live.finish()
			return most / (RATE / 1000)
		}
		assertEquals("a loaded model gets frames", 650, given(20))
		assertEquals("one still loading, all at once", 650, given(600))
		assertEquals(650, given(200))
	}

	@Test fun `counts no pause before the words are on the screen`() {
		assertEquals("still loading", 0, silentFor(9_000, 2_000, 0))
		assertEquals("loaded after the last word", 500, silentFor(9_000, 2_000, 8_500))
		assertEquals("loaded all along", 7_000, silentFor(9_000, 2_000, 100))
		assertFalse(silenceOf(silentFor(9_000, 2_000, 0), 2000).quiet)
	}

	@Test fun `sends after the pause that was chosen, or never by itself`() {
		assertEquals(Silence(false, 0f, false), silenceOf(500, 3000))
		val half = silenceOf(1950, 3000)
		assertTrue(half.quiet && !half.over)
		assertEquals(0.5f, half.part, 0.01f)
		assertTrue(silenceOf(3000, 3000).over)
		assertEquals(Silence(true, 0f, false), silenceOf(60_000, 0))
	}

	@Test fun `breaks words into lines`() {
		val lines = linesOf("Remind me to  back up the key", 12f) { it.length.toFloat() }
		assertEquals(listOf("Remind me to", "back up the", "key"), lines)
		assertEquals("one too long stands alone", listOf("a", "bbbbbbbbbbbbbbbb", "c"), linesOf("a bbbbbbbbbbbbbbbb c", 5f) { it.length.toFloat() })
		assertEquals(listOf(""), linesOf("", 5f) { 0f })
	}

	@Test fun `cuts a bot's name to the room there is`() {
		val wide: (String) -> Float = { it.length.toFloat() }
		assertEquals("Boss", fitted("Boss", 4f, wide))
		assertEquals("no blank before the dots", "PM…", fitted("PM (Blocklings)", 4f, wide))
		assertEquals("something is always left", "P…", fitted("PM (Blocklings)", 0f, wide))
	}

	@Test fun `lets the words be changed until something is done with them`() {
		assertEquals(listOf(Phase.Arrive, Phase.Listening, Phase.Quiet, Phase.Editing), Phase.entries.filterNot { it.isPast })
		assertEquals(listOf(Phase.Sent, Phase.Copied, Phase.Nothing), Phase.entries.filter { it.isOver })
	}

	@Test fun `fits the island to the screen's curve and camera`() {
		val vivo = islandOf(Screen(405.33f, 880f, 50f, 26.5f, 16f))
		assertEquals(380f, vivo.width, 0f)
		assertEquals(12.67f, vivo.side, 0.01f)
		assertEquals(50 - 12.67f, vivo.curve, 0.01f)
		assertEquals("the camera in the middle of its first line", 41f, vivo.head, 0f)
		val small = islandOf(Screen(340f, 700f, 0f, 14f, 16f))
		assertEquals(316f, small.width, 0f)
		assertEquals(28f, small.curve, 0f)
		assertEquals(36f, small.head, 0f)
	}

	@Test fun `reads the bots Pi tells, and draws one it doesn't know the look of`() {
		val bots = botsIn(JSONArray("""[{"id":"a","name":"Boss","piece":"T","tint":"cyan"},{"name":"no id"},7,{"id":"b","name":"New","piece":"?","tint":"?"}]"""))
		assertEquals(listOf(BotLook("a", "Boss", "T", "cyan"), BotLook("b", "New", "?", "?")), bots)
		assertEquals(3, shapeOf("?").columns)
	}

	@Test fun `names every file of a model with its checksum`() {
		for (model in SpeechModel.entries) for (file in model.files) assertTrue(file.name, file.sha256.matches(Regex("[0-9a-f]{64}")))
	}
}

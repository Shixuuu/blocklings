// The two looks of dictation, drawn over whatever is on the screen, in dp. Clear: the bot stands on the words themselves,
// with nothing behind them, and faint blurred cubes run along the screen's own curve as it is spoken. Island: a black pill
// around the camera, whose sizes are Open WhisperFlow's, its curve the screen's.

package dev.pipocket

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import androidx.core.graphics.createBitmap
import androidx.core.graphics.withClip
import androidx.core.graphics.withSave
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.exp
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sin

/** The screen, in dp: its sides, the curve of its corners, where its camera is, and what its foot keeps for itself. */
data class Screen(val width: Float, val height: Float, val curve: Float, val cameraY: Float, val foot: Float)

/** An island's sizes for a screen. */
data class IslandSize(val side: Float, val width: Float, val curve: Float, val head: Float)

fun islandOf(screen: Screen): IslandSize {
	val width = min(380f, screen.width - 24)
	val side = (screen.width - width) / 2
	// As far from the screen's curve all along it as from its side; and the camera in the middle of its first line.
	val curve = (screen.curve - max(12f, min(side, 20f))).coerceIn(28f, 44f)
	return IslandSize(side, width, curve, (2 * (screen.cameraY - ISLAND_TOP)).coerceIn(36f, 56f))
}

/** `words` as lines no wider than `width`, `measured` telling how wide a piece of them is. */
fun linesOf(words: String, width: Float, measured: (String) -> Float): List<String> {
	val lines = mutableListOf("")
	for (word in words.split(' ').filter(String::isNotEmpty)) {
		val with = if (lines.last().isEmpty()) word else "${lines.last()} $word"
		if (lines.last().isNotEmpty() && measured(with) > width) lines += word else lines[lines.size - 1] = with
	}
	return lines
}

/** `name`, cut short where there is no more `room` for it. */
fun fitted(name: String, room: Float, measured: (String) -> Float): String {
	if (measured(name) <= room) return name
	var most = name.length - 1
	while (most > 1 && measured(name.take(most).trimEnd() + "…") > room) most -= 1
	return name.take(most).trimEnd() + "…"
}

private const val ISLAND_TOP = 6f
private const val PAD = 20f
private const val ROW = 34f
/** How long one bot takes to roll off and the next to roll in. */
const val SWITCH = 720f

private val CROSS = listOf("x...x", ".x.x.", "..x..", ".x.x.", "x...x")
private val ARROW = listOf("..x..", ".xxx.", "x.x.x", "..x..", "..x..")
private val SHEETS = listOf("xxxx..", "x..x..", "x.xxxx", "xxx..x", "..x..x", "..xxxx")
private val TICK = listOf("....x", "...x.", "x.x..", ".x...", ".....")

/** The colours of light or dark, for what lies on the screen without anything behind it. */
private class Ink(dark: Boolean) {
	val words = if (dark) Color.WHITE else 0xFF101012.toInt()
	val halo = if (dark) 0xFF141414.toInt() else 0xFFFDFDFD.toInt()
	val glass = if (dark) 0xB83C3C40.toInt() else 0xCCE2E3E8.toInt()
}

class DictationScene {
	private val text = Paint(Paint.ANTI_ALIAS_FLAG)
	private val fill = Paint(Paint.ANTI_ALIAS_FLAG)
	private val smooth = Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG)
	private var soft: Bitmap? = null
	private var density = 1f
	private var linesFrom = 1f
	private var linesTo = 1f
	private var linesAt = -1000f

	/** When each word came, by its place: it fades in then, and a changed one stays where it is. */
	private val cameAt = ArrayList<Float>()
	/** Where each line begins, and which is the first shown: both glide to where they belong. */
	private val begins = ArrayList<Float>()
	private var firstNow = 0f
	private var drawnAt = 0f

	/** Where each is, in dp, for the finger. */
	val cancelAt = RectF()
	val sendAt = RectF()
	val copyAt = RectF()
	/** The words that can be tapped; empty while there are none, or it is too late. */
	val wordsAt = RectF()
	/** Where the words are written, and the field they are changed in lies. */
	val fieldAt = RectF()
	/** How many lines that field has: it tells. */
	var fieldLines = 1
	val botAt = RectF()
	/** All that belongs to dictation: a touch anywhere else is the app's below. */
	val allAt = RectF()

	fun draw(on: Canvas, now: Dictation, clock: Long, screen: Screen, density: Float, dark: Boolean, scale: Float, still: Boolean) {
		this.density = density
		val ms = (clock - now.since).toFloat().coerceAtLeast(0f)
		// Whole milliseconds since the first one, or a float has no room for them.
		val t = (clock % 3_600_000L).toFloat()
		val part = if (now.before == null || still) 1f else ((clock - now.switchedAt) / SWITCH).coerceIn(0f, 1f)
		val shown = Shown(on, now, ms, t, screen, Ink(dark), scale.coerceIn(0.85f, 1.3f), still, part, dark)
		on.withSave {
			scale(density, density)
			if (now.style == DictationStyle.Island) shown.island() else shown.clear()
		}
	}

	private fun snap(value: Float) = (value * density).roundToInt() / density
	private fun unit(value: Float) = max(1, (value * density).roundToInt()) / density

	/** How many lines there is room for, gliding as another is added. */
	private fun glide(lines: Int, t: Float): Float {
		val at = mix(linesFrom, linesTo, ease((t - linesAt) / 220))
		if (lines.toFloat() == linesTo) return at
		linesFrom = at
		linesTo = lines.toFloat()
		linesAt = t
		return at
	}

	/** Words that come together follow each other, so that none of it jumps. */
	private fun comes(words: Int, t: Float) {
		while (cameAt.size > words) cameAt.removeAt(cameAt.size - 1)
		// The clock begins anew every hour.
		if (cameAt.isNotEmpty() && cameAt.last() > t + 2000) cameAt.replaceAll { t }
		while (cameAt.size < words) cameAt += max(t, (cameAt.lastOrNull() ?: 0f) + 35)
	}

	private inner class Shown(
		val on: Canvas, val now: Dictation, val ms: Float, val t: Float, val screen: Screen, val ink: Ink, val scale: Float,
		val still: Boolean, val switched: Float, val dark: Boolean,
	) {
		val brush = Brush(on)
		val phase = now.phase
		val over = phase.isOver
		/** The words are in a field over this, which draws them itself. */
		val inField = now.draft != null
		val tint = tintOf(now.bot.tint).let { to ->
			val from = now.before?.takeIf { switched < 1 }?.let { tintOf(it.tint) } ?: return@let to
			val part = ease(switched)
			Tint(blend(from.face, to.face, part), blend(from.lit, to.lit, part), blend(from.shade, to.shade, part))
		}

		fun voice(ago: Float) = if (still) 0.5f else now.levelAt(ago)

		// Whoever changed them may have made lines of their own.
		fun words(): String = if (over) now.message else now.words.all.replace(BREAKS, " ").ifEmpty { now.hint }

		/** Notes where there is room for the words, and that they are `wide` as they are drawn. */
		fun wordsLie(left: Float, top: Float, width: Float, foot: Float, wide: Float, centred: Boolean) {
			fieldAt.set(left, top, left + width, foot)
			if (inField) return wordsAt.set(left, top, left + width, foot)
			if (phase.isPast || now.words.all.isEmpty()) return wordsAt.set(0f, 0f, 0f, 0f)
			val from = if (centred) left + (width - wide) / 2 else left
			wordsAt.set(from - 12, top, from + wide + 12, foot)
		}

		fun stage(x: Float, foot: Float, pixel: Float, drop: Float, far: Float, letterUp: Float?) = on.withSave {
			val by = unit(pixel)
			translate(snap(x), snap(foot))
			scale(by, by)
			val craft = Stagecraft(drop, far, letterUp, still, now.pictured)
			val before = now.before
			if (before == null || switched >= 1) return@withSave brush.bot(now.bot, phase, ms, t, ::voice, craft)
			val from = shapeOf(before.piece).columns * 6
			val to = shapeOf(now.bot.piece).columns * 6
			brush.bot(before, phase, ms, t, ::voice, craft, Roll(switched, now.way, true, from, to))
			brush.bot(now.bot, phase, ms, t, ::voice, craft, Roll(switched, now.way, false, from, to))
		}

		fun letters(size: Float, weight: Int) {
			text.textSize = size * scale
			text.typeface = if (weight >= 600) BOLD else MEDIUM
		}

		/** The middle of a line of text at `y`. */
		fun write(line: String, x: Float, y: Float, color: Int, by: Float = 1f) {
			text.color = color
			text.alpha = (255 * by.coerceIn(0f, 1f)).toInt()
			on.drawText(line, x, y - (text.ascent() + text.descent()) / 2, text)
		}

		/** Writes with a halo, so that it reads on anything. */
		fun haloed(put: () -> Unit) {
			text.setShadowLayer(7f, 0f, 0f, ink.halo)
			repeat(4) { put() }
			text.clearShadowLayer()
			put()
		}

		/** Hands each line to `put` with its first word's number: the last `most`, moving up as another comes. */
		fun lines(all: List<String>, most: Int, put: (line: String, word: Int, number: Int, up: Float) -> Unit) {
			val spoken = !over && now.words.all.isNotEmpty()
			val counts = all.map { line -> line.split(' ').count(String::isNotEmpty) }
			if (spoken) comes(counts.sum(), t) else cameAt.clear()
			val first = max(0, all.size - most)
			val step = if (still || !spoken || t < drawnAt) 1f else 1 - exp(-(t - drawnAt) / 70)
			firstNow = if (first < firstNow) first.toFloat() else mix(firstNow, first.toFloat(), step)
			for (at in first until all.size) put(all[at], counts.take(at).sum(), at, first - firstNow)
			drawnAt = t
		}

		/** Where line `number` begins, on its way to `to`. */
		fun begin(number: Int, to: Float): Float {
			while (begins.size > number + 1) begins.removeAt(begins.size - 1)
			if (begins.size <= number || over || still || cameAt.size < 2) {
				while (begins.size <= number) begins += to
				begins[number] = to
			} else begins[number] = mix(begins[number], to, 0.22f)
			return begins[number]
		}

		/** Words, each fading in, the newest fainter while they may still change. `word`: the number of the first. */
		fun line(line: String, word: Int, x: Float, y: Float, color: Int) {
			if (cameAt.isEmpty() || still) return write(line, x, y, color)
			val sure = if (phase == Phase.Writing || phase == Phase.Editing) Int.MAX_VALUE else now.words.sure.split(' ').count(String::isNotEmpty)
			var from = 0
			line.split(' ').forEachIndexed { at, one ->
				val came = cameAt.getOrNull(word + at) ?: 0f
				val by = ease((t - came) / 180) * if (word + at < sure) 1f else 0.62f
				if (by > 0) write(one, x + text.measureText(line.substring(0, from)), y, color, by)
				from += one.length + 1
			}
		}

		/** Whom it goes to; the old name leaves upwards as the new one comes. */
		fun name(x: Float, y: Float, fromRight: Boolean, room: Float, color: Int, dim: Int) {
			fun put(name: String, by: Float, shift: Float) {
				letters(13f, 500)
				val to = now.toWord
				val before = text.measureText(to)
				letters(13f, 600)
				val fits = fitted(name.take(24), room - before, text::measureText)
				val all = before + text.measureText(fits)
				val left = if (fromRight) x - all else x - all / 2
				write(fits, left + before, y + shift, color, by)
				letters(13f, 500)
				write(to, left, y, dim, by)
			}
			val part = ease(switched)
			val before = now.before
			if (before != null && part < 0.5f) put(before.name, 1 - part * 2, -part * 14)
			else put(now.bot.name, if (before == null) 1f else part * 2 - 1, (1 - part) * 14 * if (before == null) 0 else 1)
		}

		fun icon(rows: List<String>, x: Float, y: Float, pixel: Float, color: Int) {
			val by = unit(pixel)
			val left = snap(x - rows[0].length / 2f * by)
			val top = snap(y - rows.size / 2f * by)
			rows.forEachIndexed { j, row -> row.forEachIndexed { i, one -> if (one == 'x') brush.fill(color, left + i * by, top + j * by, by, by) } }
		}

		fun round(color: Int, left: Float, top: Float, width: Float, height: Float, curve: Float) {
			fill.color = color
			on.drawRoundRect(left, top, left + width, top + height, curve, curve, fill)
		}

		fun clear() {
			edge()
			letters(18f, 600)
			val high = 25 * scale
			val lines = linesOf(words(), screen.width - 72, text::measureText)
			val row = screen.height - screen.foot - 12 - 20
			val foot = row - 20 - 14
			val top = foot - high * glide(min(3, if (inField) fieldLines else lines.size), t)
			wordsLie(36f, top, screen.width - 72, foot, lines.maxOf(text::measureText), true)
			val shape = shapeOf(now.bot.piece)
			val aside = (if (shape.columns == 4) 9 else 0) + if (phase == Phase.Editing || phase == Phase.Writing || phase == Phase.Sent) 12 else 0
			val x = screen.width / 2 - 15 - aside
			if (phase == Phase.Sent) on.withClip(0f, 0f, screen.width, top - 2) { stage(x, top - 4, 3f, 58f, 58f, 60f) }
			else stage(x, top - 4, 3f, 58f, 58f, 60f)
			botAt.set(x - 60, top - 66, x + 90, top)
			letters(18f, 600)
			val dim = now.words.all.isEmpty() && !over
			if (!inField) lines(lines, 3) { line, word, number, up ->
				val left = begin(number, (screen.width - text.measureText(line)) / 2)
				val y = top + high * (number - max(0, lines.size - 3) + up + 0.5f)
				haloed { if (dim) write(line, left, y, ink.words, 0.75f) else line(line, word, left, y, ink.words) }
			}
			val left = 24f
			val right = screen.width - 64
			val copy = right - 50
			if (!phase.isPast) {
				round(ink.glass, left, row - 20, 40f, 40f, 20f)
				icon(CROSS, left + 20, row, 2.4f, ink.words)
				round(ink.glass, copy, row - 20, 40f, 40f, 20f)
				icon(SHEETS, copy + 20, row, 2.4f, ink.words)
			}
			if (phase != Phase.Nothing) {
				round(tint.shade, right, row - 20, 40f, 40f, 20f)
				if (now.pauseIsOver > 0) on.withClip(right, row + 20 - 40 * now.pauseIsOver, right + 40, row + 20) {
					round(tint.lit, right, row - 20, 40f, 40f, 20f)
				}
				if (over) icon(TICK, right + 20, row + 1, 2.6f, Color.WHITE) else icon(ARROW, right + 20, row, 2.6f, Color.WHITE)
			}
			// In the middle of what the buttons leave.
			if (!over) haloed { name((left + 40 + copy) / 2, row, false, copy - left - 56, ink.words, ink.words) }
			cancelAt.set(left - 6, row - 26, left + 46, row + 26)
			copyAt.set(copy - 6, row - 26, right - 6, row + 26)
			sendAt.set(right - 6, row - 26, right + 46, row + 26)
			allAt.set(0f, top - 66, screen.width, row + 28)
		}

		/** See-through cubes along the screen's curve, blurred, brightest by the bot; the voice runs outwards from it. */
		fun edge() {
			val (w, h) = screen
			val r = screen.curve
			val columns = (w / 14).roundToInt().coerceAtLeast(1)
			val side = w / columns
			val rows = ceil(h / side).toInt()
			val small = 0.17f
			val bitmap = soft?.takeIf { it.width == ceil(w * small).toInt() && it.height == ceil(h * small).toInt() }
				?: createBitmap(ceil(w * small).toInt(), ceil(h * small).toInt()).also { soft = it }
			bitmap.eraseColor(Color.TRANSPARENT)
			val under = Brush(Canvas(bitmap).apply { scale(small, small) })
			val shown = when (phase) {
				Phase.Arrive -> ease((ms - 420) / 700)
				Phase.Sent -> 1 - ease((ms - 900) / 900)
				Phase.Copied, Phase.Nothing -> 1 - ease(ms / 900)
				else -> 1f
			}
			if (shown <= 0) return
			val crisp = ArrayList<FloatArray>()
			for (b in 0 until rows) for (a in 0 until columns) {
				// Only what is near an edge is looked at closer.
				if (a in 5 until columns - 5 && b in 5 until rows - 5) continue
				val x = (a + 0.5f) * side
				val y = (b + 0.5f) * side
				val qx = abs(x - w / 2) - w / 2 + r
				val qy = abs(y - h / 2) - h / 2 + r
				val deep = -(hypot(max(qx, 0f), max(qy, 0f)) + min(max(qx, qy), 0f) - r)
				if (deep > 58 || deep < -side) continue
				val far = hypot(x - w / 2, (h - y) * 0.8f)
				val loud = when (phase) {
					Phase.Listening -> voice(far * 2.1f)
					Phase.Writing -> 0.3f + 0.25f * sin((t - far * 2.1f) / 210)
					Phase.Sent -> 0.75f * max(0f, 1 - abs(ms * 1.15f - far) / 170) + 0.15f
					Phase.Arrive -> 0.4f
					else -> 0.12f
				}
				val twinkle = if (still) 0.8f else 0.55f + 0.45f * sin(t / 520 + chance(a, b) * 6.3f)
				val near = 0.5f + 0.5f * exp(-far / 330)
				val by = shown * near * exp(-max(0f, deep - 4) / (9 + 14 * loud)) * ((58 - deep) / 34).coerceIn(0f, 1f) *
					(0.3f + 0.8f * loud) * (0.45f + 0.55f * twinkle)
				if (by < 0.012f) continue
				val color = if (chance(b, a) > 0.7f) tint.lit else if (chance(a + 9, b) > 0.75f) tint.shade else tint.face
				under.fill(color, a * side + 0.8f, b * side + 0.8f, side - 1.6f, side - 1.6f, min(0.85f, by))
				crisp += floatArrayOf(a * side, b * side, by)
			}
			smooth.alpha = 204
			on.drawBitmap(bitmap, null, RectF(0f, 0f, bitmap.width / small, bitmap.height / small), smooth)
			for ((x, y, by) in crisp) {
				brush.fill(Color.WHITE, x + 1, y + 1, side - 2, 1f, by * 0.07f)
				brush.fill(Color.WHITE, x + 1, y + 1, 1f, side - 2, by * 0.07f)
			}
		}

		fun island() {
			val size = islandOf(screen)
			val open = if (still) 1f else when (phase) {
				Phase.Arrive -> ease(ms / 410)
				Phase.Sent -> 1 - ease((ms - 1890) / 310)
				Phase.Copied -> 1 - ease((ms - COPIED_FOR + 310) / 310)
				Phase.Nothing -> 1 - ease((ms - 1490) / 310)
				else -> 1f
			}
			letters(16f, 500)
			val high = 23 * scale
			val lines = linesOf(words(), size.width - 2 * PAD, text::measureText)
			val full = size.head + 6 + high * glide(min(4, if (inField) fieldLines else lines.size), t) + 16 + ROW + PAD
			val w = mix(118f, size.width, open)
			val h = mix(size.head, full, open)
			val left = screen.width / 2 - w / 2
			val top = ISLAND_TOP
			fill.setShadowLayer(18f, 0f, 6f, 0x73000000)
			round(Color.BLACK, left, top, w, h, min(size.curve, h / 2))
			fill.clearShadowLayer()
			if (dark) {
				fill.style = Paint.Style.STROKE
				fill.strokeWidth = 1f
				round(0xFF2C2C2E.toInt(), left + 0.5f, top + 0.5f, w - 1, h - 1, min(size.curve, h / 2))
				fill.style = Paint.Style.FILL
			}
			allAt.set(left, top, left + w, top + h)
			val wide = lines.maxOf(text::measureText)
			wordsLie(left + PAD, top + size.head + 6, w - 2 * PAD, top + h - PAD - ROW - 16, wide, false)
			val by = (open * 1.6f - 0.6f).coerceIn(0f, 1f)
			if (by <= 0) return
			on.withClip(left, top, left + w, top + h) {
				val layer = if (by < 1) saveLayerAlpha(left, top, left + w, top + h, (by * 255).toInt()) else save()
				// The voice in cubes left of the camera, whom it goes to right of it, both on the camera's own line.
				val cube = unit(4f)
				val gap = unit(1f)
				val middle = top + size.head / 2
				for (i in 0..4) {
					val loud = when (phase) {
						Phase.Listening -> voice(i * 90f)
						Phase.Writing -> 0.5f + 0.5f * sin(t / 150 - i)
						else -> 0.1f
					}
					val up = 1 + (loud * 3.4f).roundToInt()
					val foot = snap(middle + (up * (cube + gap) - gap) / 2) - cube
					for (j in 0 until up) brush.cube(tint, snap(left + 26) + i * (cube + gap), foot - j * (cube + gap), cube)
				}
				// The camera is in between.
				if (phase != Phase.Copied) name(left + w - 26, middle, true, w / 2 - 26 - 24, Color.WHITE, 0xFFA3A3A3.toInt())
				letters(16f, 500)
				val dim = now.words.all.isEmpty() && !over
				val color = if (dim) 0xFF868686.toInt() else Color.WHITE
				val under = top + size.head + 6
				if (!inField) withClip(left, under - 2, left + w, top + h) {
					lines(lines, 4) { line, word, number, up -> line(line, word, left + PAD, under + high * (number - max(0, lines.size - 4) + up + 0.5f), color) }
				}

				val row = top + h - PAD - ROW / 2
				letters(13f, 600)
				val pill = text.measureText(now.sendWord) + 49
				val copy = left + w - PAD - pill - 8 - ROW
				if (!phase.isPast) {
					button(CROSS, left + PAD, row)
					button(SHEETS, copy, row)
				}
				if (phase != Phase.Nothing) sendPill(left + w - PAD, row, pill)
				cancelAt.set(left + PAD - 8, row - 24, left + PAD + 42, row + 24)
				copyAt.set(copy - 6, row - 24, copy + ROW + 4, row + 24)
				sendAt.set(copy + ROW + 4, row - 24, left + w - PAD + 8, row + 24)
				// Its stage is what the two buttons leave.
				clipRect(left, top, left + w, top + h - PAD + 1)
				val columns = shapeOf(now.bot.piece).columns
				val holds = phase == Phase.Editing || phase == Phase.Writing || phase == Phase.Sent
				val aside = (if (columns == 4) 6 else 0) + if (holds) 14 else 0
				// `x` is the bot's middle: what it holds is right of it, and Copy after that.
				val x = min(screen.width / 2 - 38 - aside, copy - 8 - columns * 9 - 40)
				stage(x, top + h - PAD, 3f, 24f, 24f, null)
				botAt.set(max(x - 40, cancelAt.right), row - 32, min(x + 88, copyAt.left), row + 30)
				restoreToCount(layer)
			}
		}

		fun button(rows: List<String>, left: Float, y: Float) {
			round(0xFF333333.toInt(), left, y - 17, ROW, ROW, 17f)
			round(0xFF191919.toInt(), left + 1, y - 16, ROW - 2, ROW - 2, 16f)
			icon(rows, left + 17, y, 2.2f, 0xFFE5E5E5.toInt())
		}

		fun sendPill(right: Float, y: Float, full: Float) {
			letters(13f, 600)
			val label = now.sendWord
			val wide = if (over) ROW else full
			round(tint.shade, right - wide, y - 17, wide, ROW, 17f)
			if (now.pauseIsOver > 0) on.withClip(right - wide, y - 17, right - wide + wide * now.pauseIsOver, y + 17) {
				round(tint.face, right - wide, y - 17, wide, ROW, 17f)
			}
			if (over) return icon(TICK, right - 17, y + 1, 2.4f, Color.WHITE)
			write(label, right - wide + 15, y, Color.WHITE)
			icon(ARROW, right - 22, y, 2.2f, Color.WHITE)
		}
	}

	private companion object {
		val BREAKS = Regex("\\s+")
		val MEDIUM: Typeface = Typeface.create(Typeface.SANS_SERIF, 500, false)
		val BOLD: Typeface = Typeface.create(Typeface.SANS_SERIF, 600, false)

		fun chance(a: Int, b: Int): Float {
			val n = sin(a * 127.1 + b * 311.7) * 43758.5453
			return (n - kotlin.math.floor(n)).toFloat()
		}

		fun blend(from: Int, to: Int, part: Float) = Color.rgb(
			mix(Color.red(from).toFloat(), Color.red(to).toFloat(), part).roundToInt(),
			mix(Color.green(from).toFloat(), Color.green(to).toFloat(), part).roundToInt(),
			mix(Color.blue(from).toFloat(), Color.blue(to).toFloat(), part).roundToInt(),
		)
	}
}

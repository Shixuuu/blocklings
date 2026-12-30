// A bot on its stage: the falling block of the page (`block.tsx`), here with a microphone. It falls in and lands, takes
// its picture of the screen, sings into the mic with the person's voice, taps it when nobody speaks, writes it all down
// and throws the letter. Drawn in its own pixels, six to a cell, twelve pictures a second, as on an old screen.

package dev.pipocket

import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import androidx.core.graphics.toColorInt
import androidx.core.graphics.withSave
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt
import kotlin.math.sin

/** A block's own colours, as in `block.module.css`: its face, its lit and its shaded edge. */
class Tint(val face: Int, val lit: Int, val shade: Int)

private fun tint(face: String, lit: String, shade: String) = Tint(face.toColorInt(), lit.toColorInt(), shade.toColorInt())

private val TINTS by lazy {
	mapOf(
		"blue" to tint("#0082e6", "#46a9fa", "#0065b3"),
		"yellow" to tint("#f7a600", "#ffcb52", "#c98500"),
		"violet" to tint("#8b5cf6", "#ae8dfb", "#6b3fd6"),
		"green" to tint("#34a270", "#62c698", "#237a53"),
		"coral" to tint("#e85d75", "#f58c9e", "#bd4058"),
		"cyan" to tint("#1ea3b5", "#56c8d7", "#147c8b"),
		"orange" to tint("#ff5229", "#ff8563", "#cb3a16"),
	)
}

fun tintOf(name: String): Tint = TINTS[name] ?: TINTS.getValue("violet")

/** Its cells, how many wide and high, and the cell its eyes are in, as in `block-shapes.ts`. */
class BlockShape(val cells: List<Pair<Int, Int>>, val columns: Int, val rows: Int, val faceX: Float, val faceY: Float)

private fun shape(faceX: Float, faceY: Float, vararg rows: String) = BlockShape(
	rows.flatMapIndexed { y, row -> row.indices.filter { row[it] == 'X' }.map { it to y } }, rows[0].length, rows.size, faceX, faceY,
)

private val SHAPES = mapOf(
	"I" to shape(1.5f, 0f, "XXXX"),
	"O" to shape(0.5f, 0f, "XX", "XX"),
	"T" to shape(1f, 1f, ".X.", "XXX"),
	"S" to shape(1f, 0f, ".XX", "XX."),
	"Z" to shape(1f, 1f, "XX.", ".XX"),
	"J" to shape(1f, 1f, "X..", "XXX"),
	"L" to shape(1f, 1f, "..X", "XXX"),
)

fun shapeOf(piece: String): BlockShape = SHAPES[piece] ?: SHAPES.getValue("T")

private val MIC = listOf(
	"..ooo..", ".owggo.", "owgdgdo", "ogdgdgo", "oyyyyyo", "ogdgdgo", ".ogdgo.", "..oko..", "...h...", "...h...", "...h...", ".hhkkk.",
)
/** For a block one cell high. */
private val LOW_MIC = MIC.filterIndexed { at, _ -> at < 8 || at > 10 }
private val CAMERA = listOf("..kk.....", "ooooooooo", "ohhgggyho", "ohgwsghho", "ohgssghho", "ohhggghho", "ooooooooo")
private val LETTER = listOf(
	"oooooooooooooooo", "offwwwwwwwwwwffo", "owwffwwwwwwffwwo", "owwwwffwwffwwwwo", "owwwwwwffwwwwwwo", "owwwwwttttwwwwwo",
	"owwwwwttttwwwwwo", "owwwwwwttwwwwwwo", "owwwwwwwwwwwwwwo", "owwwwwwwwwwwwwwo", "owwwwwwwwwwwwwwo", "oooooooooooooooo",
)
private val SHEET = LETTER.mapIndexed { at, row -> if (at == 0 || at == 11) row else "o${"w".repeat(14)}o" }
private val PICTURE = listOf("wwwwwwww", "wsssssyw", "wssssssw", "wsgsssgw", "wgggsggw", "wwwwwwww", "wwwwwwww")
private val PEN = listOf("...yk", "..yyy", ".yyy.", "wyy..", "kw...")
/** How long each line of a letter is. */
private val WRITTEN = intArrayOf(11, 9, 11, 8, 5)
private val SWAY = intArrayOf(0, 0, 1, 1, 1, 0, 0, -1, -1, -1, 0, 0, 0, 0)

private val METAL by lazy {
	mapOf(
		'o' to "#2a2a33", 'w' to "#ffffff", 'g' to "#e2e5ec", 'd' to "#a3a9b8", 'y' to "#ffcb52", 'h' to "#9aa0b0", 'k' to "#666b7a",
		's' to "#58b7f0",
	).mapValues { it.value.toColorInt() }
}
private val PAPER by lazy { mapOf('o' to "#7d7a75", 'w' to "#fbf6ea", 'f' to "#a59c8a").mapValues { it.value.toColorInt() } }
private val DARK by lazy { "#241433".toColorInt() }

fun ease(part: Float): Float = 1 - (1 - part.coerceIn(0f, 1f)).pow(3)

fun mix(from: Float, to: Float, part: Float): Float = from + (to - from) * part

/** Fills on a canvas, all with one see-through. */
class Brush(val on: Canvas) {
	private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
	var alpha = 1f

	fun fill(color: Int, left: Float, top: Float, width: Float, height: Float, by: Float = 1f) {
		paint.color = color
		paint.alpha = (Color.alpha(color) * (alpha * by).coerceIn(0f, 1f)).toInt()
		on.drawRect(left, top, left + width, top + height, paint)
	}

	fun cube(tint: Tint, left: Float, top: Float, side: Float) {
		val edge = side / 6
		fill(tint.face, left, top, side, side)
		fill(tint.lit, left, top, side, edge)
		fill(tint.lit, left, top, edge, side)
		fill(tint.shade, left, top + side - edge, side, edge)
		fill(tint.shade, left + side - edge, top, edge, side)
	}

	fun sprite(rows: List<String>, left: Float, top: Float, ink: Map<Char, Int>) = rows.forEachIndexed { y, row ->
		var x = 0
		while (x < row.length) {
			var to = x
			while (to < row.length && row[to] == row[x]) to += 1
			ink[row[x]]?.let { fill(it, left + x, top + y, (to - x).toFloat(), 1f) }
			x = to
		}
	}
}

/** One bot rolling off as the next rolls in. `part`: how far that is; `from` and `to`: how wide each is, in pixels. */
class Roll(val part: Float, val way: Int, val leaves: Boolean, val from: Int, val to: Int)

/** How a stage differs from the other: how far a bot falls and rolls, and where its letter goes. */
class Stagecraft(
	val drop: Float, val far: Float, val letterUp: Float?, val still: Boolean, val pictured: Boolean,
	/** The bot and nothing else, looking ahead: its face in a list. */
	val alone: Boolean = false,
)

private enum class Eyes { Open, Wide, Up, Down, Blink, Shut, Happy }
private enum class Hand { Mic, Reach, Camera, Up, Wave, Side, Tap, TapUp }

/** Draws `look` standing at (0, 0), `ms` into `phase`; `t` runs on through all of them. `voice`: how loud it was ms ago. */
fun Brush.bot(look: BotLook, phase: Phase, ms: Float, t: Float, voice: (Float) -> Float, stage: Stagecraft, roll: Roll? = null) {
	val shape = shapeOf(look.piece)
	val tint = tintOf(look.tint)
	val still = stage.still
	val width = shape.columns * 6
	val height = shape.rows * 6
	val beat = if (still) 0 else (t / 83).toInt()
	val loud = if (still) 0.5f else voice(0f)
	val faceX = shape.faceX * 6 - width / 2f
	val faceY = shape.faceY * 6 - height
	var dx = 0f
	var dy = 0f
	var squash = 0f
	var turn = 0f
	var eyes = Eyes.Open
	var glance = 0
	var mouth = 0
	var mic: Float? = null
	var tilt = 0f
	var left: Hand? = null
	var right: Hand? = null
	var shake = 0
	val m = if (still) 1500f else ms
	val mics = if (shape.rows == 1) LOW_MIC else MIC
	var micX = width / 2f + 4
	val micY = -mics.size.toFloat()

	when (phase) {
		Phase.Arrive -> {
			val fall = (m / 480).coerceIn(0f, 1f)
			dy = -((1 - fall * fall) * stage.drop).roundToInt().toFloat()
			if (fall < 1) {
				turn = floor(fall * 4) * 90
				eyes = Eyes.Wide
			} else squash = max(0f, 1 - (m - 480) / 190)
			val grabs = if (stage.pictured) 1350f else 620f
			if (stage.pictured && m > 640 && m < grabs) {
				right = Hand.Camera
				if (m > 900 && m < 1010) eyes = Eyes.Shut
			}
			if (m > grabs) {
				val part = ((m - grabs) / 240).coerceIn(0f, 1f)
				mic = -((1 - part * part) * 22).roundToInt().toFloat()
				eyes = if (part < 1) Eyes.Up else Eyes.Happy
				glance = if (part < 1) 1 else 0
				right = if (part < 1) Hand.Reach else Hand.Mic
			}
		}
		Phase.Listening -> {
			mic = 0f
			glance = 1
			right = Hand.Mic
			val at = beat % 14
			mouth = if (loud > 0.62f) 2 else if (loud > 0.3f) 1 else 0
			if (!still && m % 3600 > 2500 && loud > 0.2f) {
				turn = -9f
				tilt = -9f
				eyes = Eyes.Shut
				mouth = 2
				left = Hand.Up
			} else {
				if (!still) {
					dy = -(if (at == 3 || at == 4) 1f else 0f) - (if (loud > 0.75f) 1f else 0f)
					dx = SWAY[at].toFloat()
				}
				squash = if (at == 6) 0.5f else 0f
				if (beat % 44 < 2 && !still) eyes = Eyes.Blink else left = if (at > 6) Hand.Wave else Hand.Side
			}
		}
		Phase.Quiet, Phase.Nothing -> {
			mic = 0f
			val at = if (still) 1 else (m / 200).toInt() % 15
			if (at < 4) glance = if (at < 2) -1 else 1
			else if (at < 10) {
				glance = 1
				left = if (at % 2 == 1) Hand.Tap else Hand.TapUp
				shake = at % 2
			} else {
				left = if (at % 2 == 1) Hand.Wave else Hand.Up
				if (at == 12) eyes = Eyes.Blink
			}
			right = if (at < 4 || at > 9) Hand.Mic else null
		}
		Phase.Writing, Phase.Editing -> {
			glance = 1
			eyes = if (!still && beat % 30 < 2) Eyes.Blink else Eyes.Down
			if (!still && beat % 8 < 2) dy = -1f
		}
		Phase.Sent, Phase.Copied -> {
			if (m < 150) squash = 0.8f
			else if (m < 1470) dy = -(abs(sin((m - 150) / 330 * PI)) * (if (m < 495) 5 else if (m < 990) 3 else 2)).roundToInt().toFloat()
			eyes = Eyes.Happy
			left = Hand.Up
			right = Hand.Up
			if (m > 1650) dy = (((m - 1650) / 300).pow(2) * 22).roundToInt().toFloat()
		}
	}
	if (roll != null) {
		dx = 0f
		dy = 0f
		squash = 0f
		mouth = 0
		left = null
		right = null
		tilt = 0f
		turn = 0f
		glance = roll.way
		if (roll.leaves) {
			val part = ease(roll.part / 0.7f)
			dx = -roll.way * (part * stage.far).roundToInt().toFloat()
			turn = -roll.way * floor(part * 4) * 90
			dy = -(abs(sin(part * 4 * PI)) * 2).roundToInt().toFloat()
			eyes = Eyes.Wide
		} else {
			val part = ((roll.part - 0.12f) / 0.63f).coerceIn(0f, 1f)
			val smooth = part * part * (3 - 2 * part)
			if (part < 1) {
				dx = roll.way * ((1 - smooth) * stage.far).roundToInt().toFloat()
				turn = roll.way * ((4 - floor(smooth * 4)) % 4) * 90
				dy = -(abs(sin(smooth * 4 * PI)) * 2).roundToInt().toFloat()
				eyes = Eyes.Wide
			} else {
				eyes = Eyes.Happy
				glance = 0
				squash = max(0f, 1 - (roll.part - 0.75f) / 0.12f)
				left = Hand.Up
			}
		}
		micX = mix(roll.from / 2f + 4, roll.to / 2f + 4, ease(roll.part)).roundToInt().toFloat()
	}
	if (stage.alone) {
		eyes = Eyes.Open
		glance = 0
	}
	if (still && phase != Phase.Listening) {
		dy = 0f
		turn = 0f
	}

	fun hand(x: Float, y: Float) {
		fill(tint.lit, x, y, 3f, 2f)
		fill(tint.shade, x, y + 2, 3f, 1f)
	}
	if (phase == Phase.Arrive && m > 480 && m < 760) {
		val part = (m - 480) / 280
		for (side in intArrayOf(-1, 1)) for (i in 0..2) fill(
			tint.lit, (side * (width / 2 + 1 + part * (4 + i * 3)) - 0.5f).roundToInt().toFloat(),
			(-1 - sin(part * 3.1f) * (2 + i)).roundToInt().toFloat(), 1f, 1f, 1 - part,
		)
	}

	val whole = alpha
	if (roll != null) alpha = whole * (
		if (roll.leaves) 1 - ((ease(roll.part / 0.7f) - 0.5f) / 0.4f).coerceIn(0f, 1f) else ((roll.part - 0.12f) / 0.2f).coerceIn(0f, 1f)
	)
	on.withSave {
		translate(dx, dy)
		scale(1 + squash * 0.1f, 1 - squash * 0.18f)
		// Leaning back it stands on one corner; falling and rolling it turns about its middle.
		if (turn == -9f) rotate(turn, -width / 2f, 0f) else rotate(turn, 0f, -height / 2f)
		for ((x, y) in shape.cells) cube(tint, x * 6 - width / 2f, y * 6f - height, 6f)
		val eyeX = faceX + if (eyes == Eyes.Happy || eyes == Eyes.Shut) 0 else glance
		fun both(y: Float, high: Float) {
			fill(Color.WHITE, eyeX + 1, faceY + y, 1f, high)
			fill(Color.WHITE, eyeX + 4, faceY + y, 1f, high)
		}
		when (eyes) {
			Eyes.Open -> both(2f, 2f)
			Eyes.Wide -> both(1f, 3f)
			Eyes.Up, Eyes.Happy -> both(1f, 2f)
			Eyes.Down -> both(3f, 2f)
			Eyes.Blink -> both(3f, 0.6f)
			Eyes.Shut -> {
				fill(Color.WHITE, faceX, faceY + 3, 2f, 0.7f)
				fill(Color.WHITE, faceX + 4, faceY + 3, 2f, 0.7f)
			}
		}
		if (eyes == Eyes.Happy) {
			fill(DARK, faceX + 1, faceY + 3.5f, 4f, 1f)
			fill(DARK, faceX + 2, faceY + 4.5f, 2f, 1f)
		} else if (mouth > 0) fill(DARK, faceX + 2, faceY + 4, 2f, mouth.toFloat())
		if (right == Hand.Camera) {
			sprite(CAMERA, faceX + 5, faceY - 1, METAL)
			hand(faceX + 12, faceY + 4)
		}
		val lift = if (beat % 4 < 2) 1 else 0
		when (left) {
			Hand.Up -> hand(-width / 2f - 4, -height - 2f - lift)
			Hand.Wave -> hand(-width / 2f - 4, -5f - lift)
			Hand.Side -> hand(-width / 2f - 3, -3f)
			else -> Unit
		}
		if (right == Hand.Up) hand(width / 2f + 1, -height - 3f + lift)
	}
	alpha = whole
	if (roll?.leaves == true || stage.alone) return

	mic?.let { high ->
		on.withSave {
			rotate(tilt, micX + 3.5f, high)
			translate(0f, high)
			sprite(mics, micX + shake, micY, METAL)
			if (right == Hand.Mic) hand(micX + if (tilt != 0f) 1 else 2, -4f)
		}
		if (right == Hand.Reach) hand(micX + 2, -4f)
		if (left == Hand.Tap) hand(micX + 2 + shake, micY - 3)
		if (left == Hand.TapUp) hand(micX + 3, micY - 6)
	}
	if (phase == Phase.Arrive && stage.pictured && m > 880 && m < 1010) {
		val (x, y) = faceX + 17 to faceY - 3
		fill(Color.WHITE, x - 3, y, 7f, 1f)
		fill(Color.WHITE, x, y - 3, 1f, 7f)
		fill(Color.WHITE, x - 1, y - 1, 3f, 3f)
	}
	// The voice, in small squares that leave the mic.
	if (phase == Phase.Listening && !still) for (i in 0..5) {
		val part = (t / 900 + i / 6f) % 1
		val was = voice(part * 900)
		if (was < 0.3f) continue
		val side = if (was > 0.65f && part < 0.5f) 2f else 1f
		fill(
			if (i % 2 == 0) tint.face else tint.lit, (micX + 6 + part * (9 + i * 2)).roundToInt().toFloat(),
			(micY + 1 - part * 11 - sin(part * 6 + i) * 1.5f).roundToInt().toFloat(), side, side, (1 - part) * 0.9f,
		)
	}
	if (shake == 1) for ((x, y) in listOf(8 to -1, 9 to 1, -1 to -1)) fill(tint.lit, micX + x, micY + y, 1f, 1f)

	val letterX = width / 2f + 4
	val paper = PAPER + ('t' to tint.face)
	if (phase == Phase.Writing || phase == Phase.Editing) {
		val lines = if (still) 4f else (m / 1750).coerceIn(0f, 1f) * 5
		val done = !still && m > 1900 && phase == Phase.Writing
		sprite(if (done) LETTER else SHEET, letterX, -12f, paper)
		if (!done) {
			for (i in 0..4) {
				val part = (lines - i).coerceIn(0f, 1f)
				if (part > 0) fill(tint.face, letterX + 2, -10f + i * 2, (WRITTEN[i] * part).roundToInt().toFloat(), 1f)
			}
			val at = min(4, lines.toInt())
			val x = letterX + 2 + (WRITTEN[at] * (lines - at)).roundToInt()
			val y = -10f + at * 2 - beat % 2
			sprite(PEN, x, y - 4, METAL)
			hand(x + 4, y - 3)
		}
		if (stage.pictured && (done || lines > 4.2f)) sprite(PICTURE, letterX + 11, -15f, METAL)
	}
	if (phase == Phase.Sent && !still) {
		val part = ((m - 130) / 620).coerceIn(0f, 1f)
		if (part < 1) {
			val up = (stage.letterUp?.let { part * part * it } ?: (sin(part * 2.6f) * 5)).roundToInt()
			val over = (if (stage.letterUp == null) part * part * 30 else part * 7).roundToInt()
			alpha = whole * (1 - part.pow(4))
			if (part > 0.15f) for (i in 1..3) fill(
				if (i % 2 == 0) tint.face else tint.lit, letterX + 4 + over + i * 3, -up + i * 2f, 1f, 1f + i % 2,
			)
			sprite(LETTER, letterX + over, -12f - up, paper)
			if (stage.pictured) sprite(PICTURE, letterX + over + 11, -15f - up, METAL)
			alpha = whole
		}
	}
}

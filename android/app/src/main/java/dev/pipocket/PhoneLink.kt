// What this phone sends of itself to Pi: notifications and health, each only once the person connected it. Requests
// carry a key of their own (`phone/serve.ts` in the plugin), apart from the widgets'. Notifications wait here, in a small
// database, until Pi says it has them; health data waits in Health Connect itself.

package dev.pipocket

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import androidx.core.content.edit
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

enum class Part(val word: String) { Notifications("notifications"), Health("health") }

/** How a request ended: `Later` is worth another try, `Refused` never is with the same words. */
enum class Sent { Done, Later, Refused, Stopped }

private const val SENDS_TO = "/x/shixu.blocklings/phone"
private const val SENDS_WITH = "x-pi-phone"
/** What Pi takes at most in one request, with room to spare. */
const val ROWS_AT_ONCE = 200
const val BYTES_AT_ONCE = 400 * 1024

/** What an answer of Pi's means for what was sent. */
fun sentOf(status: Int): Sent = when (status) {
	200 -> Sent.Done
	// Signed out, or the connector is gone: nothing more goes until the person connects it again.
	401, 409 -> Sent.Stopped
	408, 429, in 500..599 -> Sent.Later
	else -> Sent.Refused
}

/** Splits `rows` so that each part is within what Pi takes at once; a row too large on its own comes alone. */
fun <T> batchesOf(rows: List<T>, most: Int = ROWS_AT_ONCE, bytes: Int = BYTES_AT_ONCE, sizeOf: (T) -> Int): List<List<T>> {
	val batches = mutableListOf<MutableList<T>>()
	var size = 0
	for (row in rows) {
		val own = sizeOf(row)
		if (batches.isEmpty() || batches.last().size >= most || size + own > bytes) {
			batches += mutableListOf<T>()
			size = 0
		}
		batches.last() += row
		size += own
	}
	return batches
}

/**
 * Sends `rows` in batches. Where Pi refuses some together each half goes alone, so that one bad row holds up no other;
 * one refused alone is passed over. `Done`, or what stopped it.
 */
suspend fun <T> sendAll(rows: List<T>, sizeOf: (T) -> Int, send: suspend (List<T>) -> Sent): Sent {
	val next = ArrayDeque(batchesOf(rows, sizeOf = sizeOf))
	while (next.isNotEmpty()) {
		val batch = next.removeFirst()
		when (val sent = send(batch)) {
			Sent.Done -> Unit
			Sent.Refused -> if (batch.size > 1) next.addAll(0, batch.chunked((batch.size + 1) / 2))
			else -> return sent
		}
	}
	return Sent.Done
}

class PhoneLink(private val context: Context) {
	private val kept = context.getSharedPreferences("phone", Context.MODE_PRIVATE)

	private val origin: String get() = kept.getString("origin", null).orEmpty()
	private val key: String get() = kept.getString("key", null).orEmpty()

	/** The key for the Pi at `origin`; `""`: none for it. */
	fun keyFor(origin: String): String = if (origin == this.origin) key else ""

	/** Whether what is connected here is connected to the Pi at `origin`. */
	fun isFor(origin: String): Boolean = origin == this.origin

	fun keep(origin: String, key: String) {
		// Another Pi gets nothing that waits for this one, and is connected anew.
		if (origin != this.origin) forget()
		kept.edit { putString("origin", origin).putString("key", key) }
	}

	/** Another Pi, or none: nothing of this phone waits or goes any more. */
	fun forget() {
		kept.edit { clear() }
		Queue.of(context).clear()
	}

	fun isOn(part: Part): Boolean = kept.getBoolean("on:${part.word}", false)

	fun turn(part: Part, on: Boolean) {
		kept.edit { putBoolean("on:${part.word}", on).remove("trouble:${part.word}") }
		if (on) return
		if (part == Part.Notifications) Queue.of(context).clear() else Health.forget(context)
	}

	/** What is wrong with a part, in words for the person; `""`: nothing. */
	fun trouble(part: Part): String = kept.getString("trouble:${part.word}", null).orEmpty()

	fun trouble(part: Part, words: String) = kept.edit { putString("trouble:${part.word}", words) }

	/** Whether all apps are sent but the picked ones, instead of only those. */
	val all: Boolean get() = kept.getBoolean("all", false)
	val picked: Set<String> get() = kept.getStringSet("picked", null).orEmpty().toSet()

	fun all(on: Boolean) {
		if (on == all) return
		// The picked ones were on and would be off now, or the other way round: chosen anew.
		kept.edit { putBoolean("all", on).remove("picked") }
	}

	fun pick(app: String, on: Boolean) {
		val now = if (on != all) picked + app else picked - app
		kept.edit { putStringSet("picked", now) }
	}

	fun takes(app: String): Boolean = isPicked(app, all, picked)

	/** Sends `body` as `part`; what stops a part is kept as its trouble. */
	suspend fun send(part: Part, body: JSONObject): Sent {
		if (!isOn(part)) return Sent.Stopped
		if (key.isEmpty()) {
			trouble(part, context.getString(R.string.phone_signed_out))
			return Sent.Stopped
		}
		val used = key
		val status = try {
			withContext(Dispatchers.IO) { post("$origin$SENDS_TO/${part.word}", used, body.toString().toByteArray()) }
		} catch (cancelled: CancellationException) {
			throw cancelled
		} catch (_: Exception) {
			// No network, no Tailscale, or the computer is off: what waits goes later.
			return Sent.Later
		}
		val sent = sentOf(status)
		when {
			status == 401 -> {
				// Signed out there. The page makes a new key as it opens, unless it did meanwhile.
				if (key == used) kept.edit { remove("key") }
				trouble(part, context.getString(R.string.phone_signed_out))
			}
			status == 409 -> turn(part, false)
			sent == Sent.Done -> if (trouble(part).isNotEmpty()) trouble(part, "")
		}
		return sent
	}

	private fun post(url: String, key: String, body: ByteArray): Int {
		val connection = URL(url).openConnection() as HttpURLConnection
		try {
			connection.requestMethod = "POST"
			connection.connectTimeout = 10_000
			connection.readTimeout = 30_000
			connection.instanceFollowRedirects = false
			connection.doOutput = true
			connection.setFixedLengthStreamingMode(body.size)
			connection.setRequestProperty("Content-Type", "application/json")
			connection.setRequestProperty(SENDS_WITH, key)
			connection.outputStream.use { it.write(body) }
			return connection.responseCode
		} finally {
			connection.disconnect()
		}
	}

	/** Sends the notifications that wait, oldest first; `false`: some wait for another try. */
	suspend fun flush(): Boolean = sending.withLock {
		val queue = Queue.of(context)
		if (!isOn(Part.Notifications)) return true
		var waiting = withContext(Dispatchers.IO) { queue.oldest(ROWS_AT_ONCE) }
		while (waiting.isNotEmpty()) {
			val sent = sendAll(waiting, { it.body.toByteArray().size }) { rows ->
				val body = JSONObject().put("rows", JSONArray(rows.map { JSONObject(it.body) }))
				send(Part.Notifications, body).also {
					// One that Pi won't have is dropped too, once it is alone.
					if (it == Sent.Done || (it == Sent.Refused && rows.size == 1)) withContext(Dispatchers.IO) { queue.drop(rows) }
				}
			}
			if (sent != Sent.Done) return sent != Sent.Later
			waiting = withContext(Dispatchers.IO) { queue.oldest(ROWS_AT_ONCE) }
		}
		return true
	}

	private companion object {
		/** One at a time, whoever asks. */
		val sending = Mutex()
	}
}

/** Notifications that wait to be sent. */
class Queue private constructor(context: Context) : SQLiteOpenHelper(context, "phone.db", null, 1) {
	/** `turn`: which writing of a row this is, so that one changed while it was sent isn't dropped. */
	data class Row(val turn: Long, val id: String, val body: String)

	override fun onCreate(db: SQLiteDatabase) =
		db.execSQL("CREATE TABLE waiting (turn INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, body TEXT NOT NULL)")

	override fun onUpgrade(db: SQLiteDatabase, from: Int, to: Int) = Unit

	fun add(id: String, body: String) {
		val row = ContentValues().apply {
			put("id", id)
			put("body", body)
		}
		writableDatabase.insertWithOnConflict("waiting", null, row, SQLiteDatabase.CONFLICT_REPLACE)
		// A Pi that is off for weeks fills no phone: the oldest go.
		writableDatabase.execSQL("DELETE FROM waiting WHERE turn <= (SELECT MAX(turn) FROM waiting) - $MOST_WAITING")
	}

	fun oldest(most: Int): List<Row> =
		readableDatabase.rawQuery("SELECT turn, id, body FROM waiting ORDER BY turn LIMIT $most", null).use { found ->
			buildList { while (found.moveToNext()) add(Row(found.getLong(0), found.getString(1), found.getString(2))) }
		}

	fun drop(rows: List<Row>) = with(writableDatabase) {
		beginTransaction()
		try {
			for (row in rows) delete("waiting", "turn = ?", arrayOf("${row.turn}"))
			setTransactionSuccessful()
		} finally {
			endTransaction()
		}
	}

	fun size(): Int = readableDatabase.rawQuery("SELECT COUNT(*) FROM waiting", null).use { it.moveToFirst(); it.getInt(0) }

	fun clear() {
		writableDatabase.delete("waiting", null, null)
	}

	companion object {
		private const val MOST_WAITING = 5000
		@Volatile private var only: Queue? = null

		fun of(context: Context): Queue = only ?: synchronized(this) {
			only ?: Queue(context.applicationContext).also { only = it }
		}
	}
}

// What dictation keeps on the phone, and how words get to a bot: written to a file first, then sent with a key of its own
// (`talk/` in the plugin). Without a network they wait and go later, also after the app was closed. Each has an id Pi
// knows it by, so one sent twice is said once.

package dev.pipocket

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.util.Base64
import androidx.core.app.NotificationCompat
import androidx.core.content.edit
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.util.UUID
import java.util.concurrent.TimeUnit

/** A bot as dictation shows it. */
data class BotLook(val id: String, val name: String, val piece: String, val tint: String)

/** Reads the bots Pi tells, leaving out what this app doesn't understand. */
fun botsIn(list: JSONArray): List<BotLook> = List(list.length()) { list.optJSONObject(it) }.mapNotNull { one ->
	val id = one?.optString("id").orEmpty()
	if (id.isEmpty()) null else BotLook(id, one!!.optString("name"), one.optString("piece"), one.optString("tint"))
}

enum class DictationStyle(val word: String) { Clear("clear"), Island("island") }

private const val TALK = "/x/shixu.blocklings/talk"
private const val TALKS_WITH = "x-pi-talk"
private const val SEND = "dictation-send"
private const val WAITING = "dictation"

class DictationLink(private val context: Context) {
	private val kept = context.getSharedPreferences("dictation", Context.MODE_PRIVATE)
	private val folder get() = File(context.filesDir, "said").apply { mkdirs() }

	private val origin: String get() = kept.getString("origin", null).orEmpty()
	val key: String get() = kept.getString("key", null).orEmpty()

	fun keyFor(origin: String): String = if (origin == this.origin) key else ""

	fun keep(origin: String, key: String) {
		// Another Pi has other bots, and gets nothing that waits for this one.
		if (origin != this.origin) forget()
		kept.edit { putString("origin", origin).putString("key", key) }
		sendSoon()
	}

	fun forget() {
		kept.edit { for (one in listOf("origin", "key", "bots", "first", "bot")) remove(one) }
		folder.deleteRecursively()
	}

	/** The bots as last told, so switching needs no network. */
	val bots: List<BotLook> get() = runCatching { botsIn(JSONArray(kept.getString("bots", "[]"))) }.getOrDefault(emptyList())

	/** Whom words go to: the person's choice, or Pi's while they made none or it is gone. */
	var target: String
		get() {
			val all = bots
			val chosen = kept.getString("bot", null)
			val first = kept.getString("first", null)
			return (all.firstOrNull { it.id == chosen } ?: all.firstOrNull { it.id == first } ?: all.firstOrNull())?.id.orEmpty()
		}
		set(bot) = kept.edit { putString("bot", bot) }
	var style: DictationStyle
		get() = DictationStyle.entries.firstOrNull { it.word == kept.getString("style", null) } ?: DictationStyle.Clear
		set(style) = kept.edit { putString("style", style.word) }
	/** Whether what is on the screen goes along. */
	var pictures: Boolean
		get() = kept.getBoolean("pictures", false)
		set(on) = kept.edit { putBoolean("pictures", on) }
	/** For how long nobody speaks until it is sent, ms; `0`: only at a press. */
	var pause: Int
		get() = kept.getInt("pause", 3000)
		set(ms) = kept.edit { putInt("pause", ms) }
	var language: String
		get() = kept.getString("language", null) ?: "auto"
		set(language) = kept.edit { putString("language", language) }
	/** The model in use: the chosen one, or any that is there; `null`: none is. */
	var model: SpeechModel?
		get() = SpeechModel.of(kept.getString("model", null).orEmpty())?.takeIf { it.isThere(context) }
			?: SpeechModel.entries.firstOrNull { it.isThere(context) }
		set(model) = kept.edit { putString("model", model?.id) }

	/** How often a model was loaded ahead since that last went well. Written at once: the app may be gone the next moment. */
	var loads: Int
		get() = kept.getInt("loads", 0)
		set(times) {
			if (times != loads) kept.edit(commit = true) { putInt("loads", times) }
		}
	/** The last dictation's start, ms: from the first sound of speech to the first words, and the model's loading, `0` if it was there. */
	var started: Pair<Long, Long>?
		get() = kept.getLong("firstWords", 0).takeIf { it > 0 }?.let { it to kept.getLong("loading", 0) }
		set(took) = kept.edit { putLong("firstWords", took?.first ?: 0).putLong("loading", took?.second ?: 0) }

	/** Asks Pi for its bots; `false`: it couldn't be asked. */
	suspend fun look(): Boolean {
		val (status, body) = ask("bots", null) ?: return false
		if (status == 401) signedOut()
		if (status != 200) return false
		return runCatching {
			val said = JSONObject(body)
			kept.edit { putString("bots", said.getJSONArray("bots").toString()).putString("first", said.optString("first")) }
		}.isSuccess
	}

	/** Keeps what was said until Pi has it; its id. */
	suspend fun add(bot: String, text: String, picture: ByteArray?): String = withContext(Dispatchers.IO) {
		val id = UUID.randomUUID().toString()
		if (picture != null) File(folder, "$id.jpg").writeBytes(picture)
		val row = JSONObject().put("id", id).put("bot", bot).put("text", text).put("at", System.currentTimeMillis())
		// In place whole or not at all.
		val part = File(folder, "$id.part").apply { writeText(row.toString()) }
		part.renameTo(File(folder, "$id.json"))
		sendSoon()
		id
	}

	fun waits(id: String) = File(folder, "$id.json").exists()

	private fun rows(): List<JSONObject> = folder.listFiles { file -> file.name.endsWith(".json") }.orEmpty()
		.mapNotNull { file -> runCatching { JSONObject(file.readText()) }.getOrNull() }.sortedBy { it.optLong("at") }

	private fun sent(id: String) {
		File(folder, "$id.json").delete()
		File(folder, "$id.jpg").delete()
	}

	/** Sends what waits, in order; `false`: some is worth another try. */
	suspend fun flush(): Boolean = sending.withLock {
		for (row in withContext(Dispatchers.IO) { rows() }) {
			if (key.isEmpty()) return signedOut().let { true }
			val id = row.getString("id")
			val picture = File(folder, "$id.jpg")
			val body = withContext(Dispatchers.IO) {
				JSONObject().put("id", id).put("bot", row.getString("bot")).put("text", row.getString("text")).apply {
					if (picture.exists()) put("picture", Base64.encodeToString(picture.readBytes(), Base64.NO_WRAP))
				}
			}
			val (status, _) = ask("say", body) ?: return false
			when (sentOf(status)) {
				Sent.Done -> withContext(Dispatchers.IO) { sent(id) }
				Sent.Later -> return false
				Sent.Stopped -> return signedOut().let { true }
				// Pi won't have it with a picture that size: the words matter more. Else they are given back.
				Sent.Refused -> if (picture.exists()) {
					picture.delete()
					return false
				} else {
					note(id, R.string.dictation_refused, row.getString("text"))
					withContext(Dispatchers.IO) { sent(id) }
				}
			}
		}
		true
	}

	private fun signedOut() {
		kept.edit { remove("key") }
		if (folder.list().orEmpty().any { it.endsWith(".json") }) note("out", R.string.dictation_waits, context.getString(R.string.dictation_open_pi))
	}

	private fun note(tag: String, title: Int, text: String) {
		val shown = context.getSystemService(NotificationManager::class.java)
		val name = context.getString(R.string.dictation)
		shown.createNotificationChannel(NotificationChannel(WAITING, name, NotificationManager.IMPORTANCE_DEFAULT))
		val open = PendingIntent.getActivity(context, 0, Intent(context, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
		val note = NotificationCompat.Builder(context, WAITING).setSmallIcon(R.drawable.mark_small)
			.setContentTitle(context.getString(title)).setContentText(text)
			.setStyle(NotificationCompat.BigTextStyle().bigText(text)).setContentIntent(open).setAutoCancel(true).build()
		shown.notify("dictation:$tag", 0, note)
	}

	/** Has Android send what waits, once there is a network, whether or not the app still runs. */
	private fun sendSoon() {
		val work = OneTimeWorkRequestBuilder<DictationWork>()
			.setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
			.setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 15, TimeUnit.SECONDS).build()
		WorkManager.getInstance(context).enqueueUniqueWork(SEND, ExistingWorkPolicy.REPLACE, work)
	}

	/** Pi's answer; `null`: none came. */
	private suspend fun ask(what: String, body: JSONObject?): Pair<Int, String>? {
		val with = key
		if (with.isEmpty()) return null
		return try {
			withContext(Dispatchers.IO) {
				val connection = URL("$origin$TALK/$what").openConnection() as HttpURLConnection
				try {
					connection.connectTimeout = 10_000
					connection.readTimeout = 30_000
					connection.instanceFollowRedirects = false
					connection.setRequestProperty(TALKS_WITH, with)
					if (body != null) {
						val bytes = body.toString().toByteArray()
						connection.requestMethod = "POST"
						connection.doOutput = true
						connection.setFixedLengthStreamingMode(bytes.size)
						connection.setRequestProperty("Content-Type", "application/json")
						connection.outputStream.use { it.write(bytes) }
					}
					val status = connection.responseCode
					status to if (status == 200) connection.inputStream.bufferedReader().use { it.readText() } else ""
				} finally {
					connection.disconnect()
				}
			}
		} catch (cancelled: CancellationException) {
			throw cancelled
		} catch (_: Exception) {
			null
		}
	}

	private companion object {
		/** One at a time, whoever sends. */
		val sending = Mutex()
	}
}

class DictationWork(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
	override suspend fun doWork(): Result = if (DictationLink(applicationContext).flush()) Result.success() else Result.retry()
}

// What Pi sends while the app is away. It comes over Google's push service, encrypted for this phone alone (Web Push,
// `alerts/webpush.ts` in the plugin), and is shown as the phone's own notifications: a bot's with its block, a press
// opening the chat it is about.

package dev.pipocket

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.os.Handler
import android.os.Looper
import androidx.core.app.NotificationCompat
import androidx.core.content.edit
import androidx.core.graphics.createBitmap
import androidx.core.graphics.toColorInt
import org.json.JSONObject
import org.unifiedpush.android.connector.FailedReason
import org.unifiedpush.android.connector.PushService
import org.unifiedpush.android.connector.UnifiedPush
import org.unifiedpush.android.connector.data.PushEndpoint
import org.unifiedpush.android.connector.data.PushMessage

private const val MESSAGES = "messages"
private const val ASKS = "asks"
/** Where a press of a notification leads, in its intent and on the notification itself. */
const val PATH = "dev.pipocket.path"
/** How long the push service may take to name this phone. */
private const val PATIENCE = 20_000L

/** Whether `path` is a place in Pi: any app may start this one with a path. */
fun isPlace(path: String?): Boolean =
	path != null && path.length <= 500 && Regex("/([^/\\\\_].*)?").matches(path)

/** Whether the address `at` shows the place `path` leads to, or a part of it. */
fun isAt(at: String, path: String): Boolean {
	val place = path.substringBefore('?')
	return place.length > 1 && "${at.substringBefore('?')}/".startsWith("$place/")
}

/** The name of the registration at the push service for messages signed by `key`. */
fun instanceOf(key: String): String = "pi-${key.takeLast(24)}"

class Alerts(private val context: Context) {
	private val kept = context.getSharedPreferences("alerts", Context.MODE_PRIVATE)
	private val shown = context.getSystemService(NotificationManager::class.java)

	/** Has the phone reached with messages signed by `key`; `done` gets its address there. */
	fun on(key: String, done: (JSONObject) -> Unit) {
		waiting?.let(main::removeCallbacksAndMessages)
		answer = done
		val old = kept.getString("key", null)
		val before = kept.getString("address", null)?.takeIf { old == key }
		kept.edit {
			putString("key", key)
			if (before == null) remove("address")
		}
		if (before != null) tell(JSONObject(before))
		val token = Any()
		waiting = token
		main.postDelayed({ tell(JSONObject().put("failed", true)) }, token, PATIENCE)
		runCatching {
			// The app reaches Google's service itself. A phone without it may have another app for this.
			val ways = UnifiedPush.getDistributors(context)
			val way = context.packageName.takeIf { it in ways } ?: ways.firstOrNull() ?: error("no push service")
			UnifiedPush.saveDistributor(context, way)
			UnifiedPush.register(context, instanceOf(key), vapid = key)
			// Google takes nothing for an address whose key changed, so each key has its own.
			if (old != null && old != key) UnifiedPush.unregister(context, instanceOf(old))
		}.onFailure { tell(JSONObject().put("failed", true)) }
	}

	fun off() {
		val key = kept.getString("key", null)
		kept.edit { clear() }
		if (key != null) runCatching { UnifiedPush.unregister(context, instanceOf(key)) }
		shown.cancelAll()
	}

	/** Whether `instance` is the registration in use, not one turned off or replaced. */
	fun isOn(instance: String): Boolean = kept.getString("key", null)?.let(::instanceOf) == instance

	/** The phone's address at the push service, new or changed. */
	fun reachedAt(address: JSONObject) {
		kept.edit { putString("address", address.toString()) }
		tell(address)
	}

	private fun tell(address: JSONObject) {
		main.post {
			answer?.invoke(address)
			answer = null
			waiting?.let(main::removeCallbacksAndMessages)
			waiting = null
		}
	}

	/** Shows what Pi sent, or takes back what the person saw elsewhere. */
	fun arrived(message: JSONObject) {
		message.optJSONArray("widgets")?.let { kinds ->
			return Widgets(context).news(List(kinds.length()) { kinds.optString(it) }.toSet())
		}
		message.optString("seen").takeIf { it.isNotEmpty() }?.let { return shown.cancel(it, 0) }
		val urgent = message.optBoolean("urgent")
		makeChannels()
		val path = message.optString("path").takeIf(::isPlace) ?: "/"
		val tag = message.optString("tag", "pi")
		val body = message.optString("body")
		val open = Intent(context, MainActivity::class.java).putExtra(PATH, path)
		val press = PendingIntent.getActivity(
			context, tag.hashCode(), open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
		)
		val notification = NotificationCompat.Builder(context, if (urgent) ASKS else MESSAGES)
			.setSmallIcon(R.drawable.mark_small)
			.setContentTitle(message.optString("title", "Pi"))
			.setContentText(body)
			.setStyle(NotificationCompat.BigTextStyle().bigText(body))
			.setLargeIcon(message.optJSONObject("face")?.let { runCatching { blockOf(it) }.getOrNull() })
			.setCategory(if (urgent) NotificationCompat.CATEGORY_REMINDER else NotificationCompat.CATEGORY_MESSAGE)
			.setPriority(NotificationCompat.PRIORITY_HIGH)
			.setContentIntent(press)
			.setAutoCancel(true)
			.addExtras(android.os.Bundle().apply { putString(PATH, path) })
			.build()
		shown.notify(tag, 0, notification)
	}

	/** The page shows `at`: what was told about it goes. */
	fun shows(at: String) {
		for (one in shown.activeNotifications) {
			val path = one.notification.extras.getString(PATH) ?: continue
			if (isAt(at, path)) shown.cancel(one.tag, one.id)
		}
	}

	private fun makeChannels() {
		val high = NotificationManager.IMPORTANCE_HIGH
		shown.createNotificationChannels(
			listOf(
				NotificationChannel(MESSAGES, context.getString(R.string.channel_messages), high),
				NotificationChannel(ASKS, context.getString(R.string.channel_asks), high),
			),
		)
	}

	companion object {
		private val main = Handler(Looper.getMainLooper())
		private var answer: ((JSONObject) -> Unit)? = null
		private var waiting: Any? = null
	}
}

private const val SIDE = 192

/** A bot's block, drawn as the page draws it: its cells, and two eyes in one of them. */
private fun blockOf(face: JSONObject): Bitmap {
	val list = face.getJSONArray("cells")
	val cells = List(list.length()) { list.getJSONArray(it).let { cell -> cell.getInt(0) to cell.getInt(1) } }
	val columns = cells.maxOf { it.first } + 1
	val rows = cells.maxOf { it.second } + 1
	val cell = (SIDE / maxOf(columns, rows, 3)).toFloat()
	val left = (SIDE - columns * cell) / 2
	val top = (SIDE - rows * cell) / 2
	val bitmap = createBitmap(SIDE, SIDE)
	val canvas = Canvas(bitmap)
	val paint = Paint().apply { color = face.getString("tint").toColorInt() }
	for ((x, y) in cells) canvas.drawRect(left + x * cell, top + y * cell, left + (x + 1) * cell, top + (y + 1) * cell, paint)
	paint.color = Color.WHITE
	val eyes = face.getJSONArray("eyes")
	for (at in listOf(1, 4)) {
		val x = left + (eyes.getDouble(0).toFloat() + at / 6f) * cell
		val y = top + (eyes.getDouble(1).toFloat() + 2 / 6f) * cell
		canvas.drawRect(x, y, x + cell / 6, y + cell / 3, paint)
	}
	return bitmap
}

/** Woken by the push service, also while the app is closed. */
class AlertService : PushService() {
	private val alerts by lazy { Alerts(this) }

	override fun onMessage(message: PushMessage, instance: String) {
		// One that didn't open with this phone's key is nobody's.
		if (!message.decrypted || !alerts.isOn(instance)) return
		runCatching { JSONObject(message.content.decodeToString()) }.getOrNull()?.let(alerts::arrived)
	}

	override fun onNewEndpoint(endpoint: PushEndpoint, instance: String) {
		if (!alerts.isOn(instance)) return
		val keys = endpoint.pubKeySet ?: return
		alerts.reachedAt(
			JSONObject().put("endpoint", endpoint.url).put("p256dh", keys.pubKey).put("auth", keys.auth),
		)
	}

	// Asked again as the app opens.
	override fun onRegistrationFailed(reason: FailedReason, instance: String) = Unit

	override fun onUnregistered(instance: String) = Unit
}

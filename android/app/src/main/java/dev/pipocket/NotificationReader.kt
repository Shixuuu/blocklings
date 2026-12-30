// The phone's notifications, as they are shown. Only apps the person picked are read, and what looks like a one-time code
// is dropped here, before anything is kept. Android starts this by itself once the person allowed it.

package dev.pipocket

import android.app.Notification
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Process
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.security.MessageDigest

/** What of a notification decides whether it is sent. */
data class Notice(
	val app: String,
	val title: String,
	val text: String,
	val category: String? = null,
	/** It stays while something goes on: music, a call, a download, a timer. */
	val goesOn: Boolean = false,
	/** It only sums up others that are there too. */
	val sumsUp: Boolean = false,
)

fun isPicked(app: String, all: Boolean, picked: Set<String>): Boolean = (app in picked) != all

private val PASSING = setOf(
	Notification.CATEGORY_TRANSPORT, Notification.CATEGORY_PROGRESS, Notification.CATEGORY_SERVICE,
	Notification.CATEGORY_NAVIGATION, Notification.CATEGORY_SYSTEM,
)

/** Whether a notification of a picked app says something to keep. */
fun isWorth(shown: Notice): Boolean = !shown.goesOn && !shown.sumsUp && shown.category !in PASSING &&
	(shown.title.isNotBlank() || shown.text.isNotBlank()) && !holdsCode("${shown.title}\n${shown.text}")

private val CODE_WORDS = Regex(
	"""\b(otp|totp|2fa|mfa|tac|pin|passcode|pass code|password|code|codes|kode|verification|verify|one[- ]time|authenticat\w*|security (code|number)|log ?in|sign[- ]in)\b|验证码|校验码|动态码|動態碼|驗證碼|認証コード|인증번호|код""",
	RegexOption.IGNORE_CASE,
)
/** 4 to 8 digits, also in two halves ("123-456"), or as "G-123456"; or letters and digits mixed. */
private val CODE = Regex("""(?<![\d.,$€£])(\d{4,8}|\d{3}[- ]\d{3,4})(?![\d%]|[.,]\d)|\b(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{5,8}\b""")

/**
 * Whether `text` looks like it holds a one-time code. It errs towards yes: a message about a door code that is never
 * sent does less harm than a bank's code that is.
 */
fun holdsCode(text: String): Boolean = CODE_WORDS.containsMatchIn(text) && CODE.containsMatchIn(text)

/** The apps whose notifications say that a watch or a workout has news, besides anything of the category "workout". */
private val FITNESS = setOf(
	"com.fitbit.FitbitMobile", "com.google.android.apps.fitness", "com.google.android.apps.healthdata", "com.strava",
	"com.garmin.android.apps.connectmobile", "com.sec.android.app.shealth", "com.vivo.health", "com.nike.plusgps",
)

fun isFitness(app: String, category: String?): Boolean = app in FITNESS || category == Notification.CATEGORY_WORKOUT

/** One id for the same notification with the same words, so that Pi has it once however often it is sent. */
fun idOf(key: String, at: Long, words: String): String =
	MessageDigest.getInstance("SHA-256").digest("$key\n$at\n$words".toByteArray()).take(16).joinToString("") { "%02x".format(it) }

class NotificationReader : NotificationListenerService() {
	private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
	private val link by lazy { PhoneLink(this) }
	/** By a notification's key: the words it had last. An app that shows it anew with the same ones says nothing new. */
	private val last = object : LinkedHashMap<String, String>(64, 0.75f, true) {
		override fun removeEldestEntry(eldest: Map.Entry<String, String>) = size > 500
	}

	override fun onListenerConnected() {
		// What came while this wasn't running, as far as it is still there. Pi has each once.
		if (link.isOn(Part.Notifications)) runCatching { activeNotifications }.getOrNull()?.forEach(::take)
		sendNow()
	}

	// Android drops the connection at times, after an update of the app for one, and takes it up again only when asked.
	override fun onListenerDisconnected() = requestRebind(componentOf(this))

	override fun onNotificationPosted(posted: StatusBarNotification) {
		if (posted.packageName == packageName || posted.user != Process.myUserHandle()) return
		if (isFitness(posted.packageName, posted.notification.category)) PhoneWork.healthSoon(this)
		if (take(posted)) sendNow()
	}

	override fun onNotificationRemoved(removed: StatusBarNotification) {
		synchronized(last) { last.remove(removed.key) }
	}

	override fun onDestroy() {
		scope.cancel()
		super.onDestroy()
	}

	/** Puts it with what waits to be sent; `false`: it isn't for sending. */
	private fun take(posted: StatusBarNotification): Boolean {
		val app = posted.packageName
		if (app == packageName || posted.user != Process.myUserHandle()) return false
		// Nothing of an app that wasn't picked is even read.
		if (!link.isOn(Part.Notifications) || !link.takes(app)) return false
		val (shown, at, told) = runCatching { read(posted) }.getOrNull() ?: return false
		if (!isWorth(shown)) return false
		val words = "${shown.title}\n${shown.text}"
		// A chat says when each message was written: the same words at another time are another message.
		val now = if (told) "$words\n$at" else words
		synchronized(last) { if (last.put(posted.key, now) == now) return false }
		val id = idOf(posted.key, at, words)
		val row = JSONObject().put("id", id).put("app", app.take(200)).put("name", nameOf(this, app).take(200))
			.put("title", shown.title.take(1000)).put("text", shown.text.take(8000)).put("at", at)
		return runCatching { Queue.of(this).add(id, row.toString()) }.isSuccess
	}

	/** What it says and when that was said; `true`: as the chat itself tells it. */
	private fun read(posted: StatusBarNotification): Triple<Notice, Long, Boolean> {
		val notification = posted.notification
		val extras = notification.extras
		fun words(name: String) = extras.getCharSequence(name)?.toString()?.trim().orEmpty()
		// A chat shows its last messages together: only the newest is new.
		val chat = NotificationCompat.MessagingStyle.extractMessagingStyleFromNotification(notification)
		val newest = chat?.messages?.lastOrNull()
		val lines = extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES)?.joinToString("\n").orEmpty()
		val plain = listOf(words(Notification.EXTRA_BIG_TEXT), words(Notification.EXTRA_TEXT), lines, notification.tickerText?.toString().orEmpty())
			.firstOrNull(String::isNotBlank).orEmpty()
		val title = chat?.conversationTitle?.toString()?.takeIf(String::isNotBlank)
			?: words(Notification.EXTRA_TITLE).ifBlank { words(Notification.EXTRA_TITLE_BIG) }
		val said = newest?.text?.toString()?.takeIf(String::isNotBlank)
		val from = newest?.person?.name?.toString().orEmpty()
		val text = if (said == null) plain else if (from.isEmpty() || from == title) said else "$from: $said"
		val flags = notification.flags
		val shown = Notice(
			posted.packageName, title, text, notification.category,
			goesOn = flags and (Notification.FLAG_ONGOING_EVENT or Notification.FLAG_FOREGROUND_SERVICE) != 0,
			sumsUp = flags and Notification.FLAG_GROUP_SUMMARY != 0,
		)
		val written = newest?.timestamp?.takeIf { said != null && it > 0 }
		return Triple(shown, written ?: posted.postTime, written != null)
	}

	/** At once, from here: this runs already. What doesn't get through goes with the next work that may. */
	private fun sendNow() {
		scope.launch { if (!link.flush()) PhoneWork.sendLater(this@NotificationReader) }
	}

	companion object {
		fun componentOf(context: Context) = ComponentName(context, NotificationReader::class.java)

		fun isAllowed(context: Context): Boolean =
			context.packageName in NotificationManagerCompat.getEnabledListenerPackages(context)
	}
}

fun nameOf(context: Context, app: String): String = runCatching {
	val manager = context.packageManager
	manager.getApplicationLabel(manager.getApplicationInfo(app, 0)).toString()
}.getOrDefault(app)

/** The apps a person can open, by name, without Pi itself. */
fun appsOf(context: Context): List<Pair<String, String>> {
	val manager = context.packageManager
	val open = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
	return manager.queryIntentActivities(open, PackageManager.MATCH_ALL).map { it.activityInfo.packageName }.distinct()
		.filter { it != context.packageName }.map { it to nameOf(context, it) }.sortedBy { it.second.lowercase() }
}

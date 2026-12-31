// What Pi's page may have the app do for the phone's connectors: turn them on and off, choose apps, open the screens
// where Android is asked, and say how all of that stands. What is sent never passes through the page.

package dev.pipocket

import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.Intent
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.core.net.toUri
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject

private const val HEALTH_APP = "com.google.android.apps.healthdata"
/** Opening Pi again and again asks Health Connect no more often than this. */
private const val OPENED_EVERY = 60_000L
/** Android answers faster than a person when it doesn't ask them any more. */
private const val NOT_ASKED = 700L

/** `changed`: tells the page to look again. */
class PhoneDesk(private val activity: ComponentActivity, private val changed: () -> Unit) {
	private val link by lazy { PhoneLink(activity) }
	private val talk by lazy { DictationLink(activity) }
	private var before = emptySet<String>()
	private var askedAt = 0L
	private var openedAt = 0L

	private val askHealth = activity.registerForActivityResult(PermissionController.createRequestPermissionResultContract()) { granted ->
		// Said no twice before: Android shows its question no more, only its settings change that.
		if ((granted - before).isEmpty() && System.currentTimeMillis() - askedAt < NOT_ASKED) open("healthSettings")
		else sync()
	}

	/** Pi came to the screen: what Android was asked for may have changed, and health is brought up to date. */
	fun opened() {
		Health.isOpen = true
		Speech.shown(activity, true)
		changed()
		PhoneWork.follow(activity)
		activity.lifecycleScope.launch {
			link.flush()
			talk.look()
		}
		val now = System.currentTimeMillis()
		if (!link.isOn(Part.Health) || !isDue(openedAt, now, OPENED_EVERY)) return
		openedAt = now
		sync()
	}

	fun left() {
		Health.isOpen = false
		Speech.shown(activity, false)
	}

	private fun sync() {
		activity.lifecycleScope.launch {
			Health.sync(activity)
			changed()
		}
	}

	/** Another Pi, or none. */
	fun forget() {
		for (part in Part.entries) link.turn(part, false)
		link.forget()
		talk.forget()
		PhoneWork.follow(activity)
	}

	/** Answers the page at `origin`. */
	fun ask(origin: String, what: String, given: JSONObject, done: (JSONObject) -> Unit) {
		activity.lifecycleScope.launch {
			val part = Part.entries.firstOrNull { it.word == given.optString("part") }
			when (what) {
				"keep" -> given.optString("key").takeIf(String::isNotEmpty)?.let { link.keep(origin, it) }
				// Only for the Pi it has a key of: that is where all of it goes.
				"turn" -> if (part != null && (!given.optBoolean("on") || link.keyFor(origin).isNotEmpty())) {
					link.turn(part, given.optBoolean("on"))
					PhoneWork.follow(activity)
				}
				"open" -> open(given.optString("screen"))
				"apps" -> return@launch done(apps())
				"pick" -> given.optString("app").takeIf(String::isNotEmpty)?.let { link.pick(it, given.optBoolean("on")) }
				"all" -> link.all(given.optBoolean("on"))
				"talk" -> DictationActivity.start(activity, given.optString("bot"))
				"talkSettings" -> activity.startActivity(Intent(activity, DictationSettings::class.java))
				"talkKeep" -> given.optString("key").takeIf(String::isNotEmpty)?.let {
					talk.keep(origin, it)
					activity.lifecycleScope.launch { talk.look() }
				}
				"sync" -> {
					link.flush()
					if (!Health.sync(activity) && link.trouble(Part.Health).isEmpty())
						return@launch done(state(origin).also { it.getJSONObject("health").put("trouble", activity.getString(R.string.phone_not_synced)) })
				}
			}
			done(state(origin))
		}
	}

	private suspend fun apps(): JSONObject = withContext(Dispatchers.IO) {
		JSONObject().put(
			"rows",
			JSONArray(appsOf(activity).map { (id, name) -> JSONObject().put("id", id).put("name", name).put("on", link.takes(id)) }),
		)
	}

	private suspend fun state(origin: String): JSONObject {
		val key = link.keyFor(origin)
		// Connected to another Pi: to this one nothing is.
		fun on(part: Part) = link.isOn(part) && link.isFor(origin)
		val granted = Health.granted(activity)
		val waiting = withContext(Dispatchers.IO) { Queue.of(activity).size() }
		val notifications = JSONObject().put("on", on(Part.Notifications)).put("allowed", NotificationReader.isAllowed(activity))
			.put("all", link.all).put("picked", link.picked.size).put("waiting", waiting).put("trouble", link.trouble(Part.Notifications))
		val background = when {
			Health.CLOSED in granted -> "yes"
			Health.canWhileClosed(activity) -> "no"
			else -> "never"
		}
		val health = JSONObject().put("on", on(Part.Health)).put("there", Health.there(activity).name.lowercase())
			.put("granted", Health.READS.count { it in granted }).put("of", Health.READS.size).put("background", background)
			.put("syncedAt", Health.syncedAt(activity)).put("trouble", link.trouble(Part.Health))
		val power = activity.getSystemService(PowerManager::class.java)
		return JSONObject().put("key", key).put("notifications", notifications).put("health", health)
			.put("unrestricted", power.isIgnoringBatteryOptimizations(activity.packageName))
			.put("talk", JSONObject().put("key", talk.keyFor(origin)))
	}

	// The app reads notifications and health for the person around the clock, which is what this question is for.
	@SuppressLint("BatteryLife")
	private fun open(screen: String) {
		val own = "package:${activity.packageName}".toUri()
		when (screen) {
			"access" -> start(
				Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS).putExtra(
					Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME, NotificationReader.componentOf(activity).flattenToString(),
				),
				Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS),
			)
			"info" -> start(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, own))
			"battery" -> start(
				Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, own),
				Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS),
			)
			"health" -> if (Health.there(activity) == There.Ready) activity.lifecycleScope.launch {
				before = Health.granted(activity)
				askedAt = System.currentTimeMillis()
				askHealth.launch(if (Health.canWhileClosed(activity)) Health.READS + Health.CLOSED else Health.READS)
			}
			"healthSettings" -> if (Health.there(activity) == There.Old) start(Intent(Intent.ACTION_VIEW, "market://details?id=$HEALTH_APP".toUri()))
			else start(
				if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
					Intent("android.health.connect.action.MANAGE_HEALTH_PERMISSIONS").putExtra(Intent.EXTRA_PACKAGE_NAME, activity.packageName)
				else Intent(HealthConnectClient.ACTION_HEALTH_CONNECT_SETTINGS),
				Intent(HealthConnectClient.ACTION_HEALTH_CONNECT_SETTINGS),
			)
		}
	}

	/** Opens the first of these screens that this phone has. */
	private fun start(vararg screens: Intent) {
		for (screen in screens) try {
			return activity.startActivity(screen)
		} catch (_: ActivityNotFoundException) {
			continue
		} catch (_: SecurityException) {
			continue
		}
	}
}

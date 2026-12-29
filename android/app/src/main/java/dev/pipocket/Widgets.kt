// Pi on the Home Screen: the Inbox, the providers' limits, and any space. A widget asks Pi with a key of the phone's own
// (`widgets/serve.ts` in the plugin), which opens these answers and nothing else. It is brought up to date by a job:
// every quarter of an hour, when Pi says there is news, as the app is left, and at a press of its Refresh button.

package dev.pipocket

import android.app.PendingIntent
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.os.Build
import android.os.Bundle
import android.os.PersistableBundle
import androidx.core.content.edit
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

enum class WidgetKind(val word: String, val provider: Class<out PiWidget>) {
	Inbox("inbox", InboxWidget::class.java),
	Usage("usage", UsageWidget::class.java),
	Space("spaces", SpaceWidget::class.java),
}

/** Why a widget shows what it had, or nothing. */
enum class Trouble { Unpaired, Unchosen, Gone, Offline, NoAnswer }

private const val FEED = "/x/shixu.blocklings/widget"
private const val HEADER = "x-pi-widget"
private const val REFRESH = "dev.pipocket.widget.REFRESH"
private const val PINNED = "dev.pipocket.widget.PINNED"
private const val SPACE = "space"
private const val ROUND = 1
private const val QUARTER = 15 * 60_000L
/** How long a press on "Add widget" may take until the Home Screen has it. */
private const val PIN_LASTS = 2 * 60_000L

class Refused(val status: Int) : Exception("Pi answered $status")

class Widgets(private val context: Context) {
	private val kept = context.getSharedPreferences("widgets", Context.MODE_PRIVATE)
	private val manager = AppWidgetManager.getInstance(context)

	val key: String get() = kept.getString("key", null).orEmpty()
	private val origin: String get() = kept.getString("origin", null).orEmpty()

	/** The key for the Pi at `origin`; `""`: none for it. */
	fun keyFor(origin: String): String = if (origin == this.origin) key else ""

	fun keep(origin: String, key: String) {
		kept.edit { putString("origin", origin).putString("key", key) }
		refreshAll()
	}

	/** Another Pi, or none: what the widgets show of this one goes with its key. */
	fun forget() {
		kept.edit { clear() }
		all().forEach { (kind, id) -> draw(kind, id) }
	}

	fun spaceOf(id: Int): String = kept.getString("$SPACE:$id", null).orEmpty()

	fun choose(id: Int, space: String) {
		// It becomes part of an address.
		if (!space.matches(Regex("[0-9A-Za-z-]{1,64}"))) return
		kept.edit { putString("$SPACE:$id", space).remove("said:$id").remove("pinned") }
		refresh(WidgetKind.Space, id, false)
	}

	fun dropped(ids: IntArray) = kept.edit {
		for (id in ids) remove("$SPACE:$id").remove("said:$id")
	}

	fun said(id: Int): JSONObject? = kept.getString("said:$id", null)?.let { runCatching { JSONObject(it) }.getOrNull() }

	private fun all(): List<Pair<WidgetKind, Int>> = WidgetKind.entries.flatMap { kind ->
		manager.getAppWidgetIds(ComponentName(context, kind.provider)).map { kind to it }
	}

	fun refreshAll() = all().forEach { (kind, id) -> refresh(kind, id, false) }

	/** Pi says these kinds have news. */
	fun news(kinds: Set<String>) = all().forEach { (kind, id) -> if (kind.word in kinds) refresh(kind, id, false) }

	/** Has widget `id` ask Pi; `pressed`: a person waits, so the maker of what it shows is asked too. */
	fun refresh(kind: WidgetKind, id: Int, pressed: Boolean) {
		val jobs = context.getSystemService(JobScheduler::class.java)
		val what = PersistableBundle().apply {
			putString("kind", kind.name)
			putInt("id", id)
			putInt("pressed", if (pressed) 1 else 0)
		}
		fun job(at: (JobInfo.Builder) -> Unit) = JobInfo.Builder(1000 + id, ComponentName(context, WidgetJob::class.java))
			.setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setExtras(what).also(at).build()
		val soon = if (pressed && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) jobs.schedule(job { it.setExpedited(true) }) else 0
		if (soon != JobScheduler.RESULT_SUCCESS) jobs.schedule(job { it.setOverrideDeadline(1000) })
		if (jobs.getPendingJob(ROUND) == null) {
			val round = JobInfo.Builder(ROUND, ComponentName(context, WidgetJob::class.java))
				.setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPeriodic(QUARTER).build()
			jobs.schedule(round)
		}
	}

	fun noneLeft() {
		if (all().isEmpty()) context.getSystemService(JobScheduler::class.java).cancel(ROUND)
	}

	/** Asks Pi for what widget `id` shows, and draws it, or what kept it from that. */
	suspend fun fetch(kind: WidgetKind, id: Int, pressed: Boolean) {
		val space = spaceOf(id)
		if (key.isEmpty() || (kind == WidgetKind.Space && space.isEmpty())) return draw(kind, id)
		val trouble = try {
			val said = withContext(Dispatchers.IO) {
				when (kind) {
					WidgetKind.Inbox -> ask("/inbox")
					WidgetKind.Usage -> ask(if (pressed) "/usage?now" else "/usage")
					WidgetKind.Space -> {
						if (pressed) ask("/space/$space/refresh", "POST")
						ask("/space/$space")
					}
				}
			}
			kept.edit { putString("said:$id", said.toString()) }
			null
		} catch (refused: Refused) {
			when (refused.status) {
				401 -> {
					kept.edit { remove("key") }
					Trouble.Unpaired
				}
				404 -> Trouble.Gone
				else -> Trouble.NoAnswer
			}
		} catch (_: Exception) {
			if (isOnline()) Trouble.NoAnswer else Trouble.Offline
		}
		draw(kind, id, trouble)
		if (kind == WidgetKind.Space && trouble == null) {
			val (width, height) = sizeOf(id)
			val pictures = SpacePictures(context).take({ theme -> pageOf(space, width, height - HEAD, theme) }, mapOf(HEADER to key), width, height - HEAD)
			// Kept as a file: a Home Screen that starts anew is drawn without asking Pi.
			if (pictures != null) keepPictures(context, id, pictures)
			draw(kind, id, if (pictures == null) Trouble.NoAnswer else null)
		}
	}

	private fun pageOf(space: String, width: Int, height: Int, theme: String) =
		"$origin$FEED/space/$space/page?width=$width&height=$height&theme=$theme"

	/** The spaces there are, for choosing one. */
	suspend fun spaces(): JSONObject = withContext(Dispatchers.IO) { ask("/spaces") }

	private fun ask(path: String, method: String = "GET"): JSONObject {
		val connection = URL("$origin$FEED$path").openConnection() as HttpURLConnection
		try {
			connection.requestMethod = method
			connection.connectTimeout = 10_000
			// A space's own script may take a minute.
			connection.readTimeout = 70_000
			connection.instanceFollowRedirects = false
			connection.setRequestProperty(HEADER, key)
			if (connection.responseCode != 200) throw Refused(connection.responseCode)
			return JSONObject(connection.inputStream.bufferedReader().use { it.readText() })
		} finally {
			connection.disconnect()
		}
	}

	fun draw(kind: WidgetKind, id: Int, trouble: Trouble? = null, busy: Boolean = false) {
		val now = when {
			key.isEmpty() -> Trouble.Unpaired
			kind == WidgetKind.Space && spaceOf(id).isEmpty() -> Trouble.Unchosen
			else -> trouble
		}
		manager.updateAppWidget(id, WidgetDrawing(context, kind, id, sizeOf(id)).draw(said(id), now, busy))
	}

	/** How wide and high widget `id` is with the phone upright, in dp. */
	private fun sizeOf(id: Int): Pair<Int, Int> {
		val options: Bundle = manager.getAppWidgetOptions(id)
		val width = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH).takeIf { it > 0 } ?: 250
		val height = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT).takeIf { it > 0 } ?: 180
		return width to maxOf(height, HEAD + 40)
	}

	fun isOnline() = context.getSystemService(ConnectivityManager::class.java).activeNetwork != null

	/** Has the Home Screen ask the person where the widget goes. */
	fun pin(kind: WidgetKind, space: String) {
		if (!manager.isRequestPinAppWidgetSupported) return
		// Some Home Screens have the person choose a space all the same: they have (`takePinned`).
		kept.edit { putString("pinned", space).putLong("pinnedAt", System.currentTimeMillis()) }
		val done = Intent(context, kind.provider).setAction(PINNED).putExtra(SPACE, space)
		val flags = PendingIntent.FLAG_UPDATE_CURRENT or if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0
		manager.requestPinAppWidget(
			ComponentName(context, kind.provider), null, PendingIntent.getBroadcast(context, kind.ordinal, done, flags),
		)
	}

	/** The space whose widget is being put on the Home Screen now; `""`: none. */
	fun takePinned(): String {
		val lately = System.currentTimeMillis() - kept.getLong("pinnedAt", 0) < PIN_LASTS
		return if (lately) kept.getString("pinned", null).orEmpty() else ""
	}
}

/** What each of the three has in common; which it is, is its class. */
abstract class PiWidget(private val kind: WidgetKind) : AppWidgetProvider() {
	override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
		val widgets = Widgets(context)
		for (id in ids) {
			widgets.draw(kind, id)
			widgets.refresh(kind, id, false)
		}
	}

	override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) {
		val widgets = Widgets(context)
		widgets.draw(kind, id)
		// A space is drawn for its size.
		if (kind == WidgetKind.Space) widgets.refresh(kind, id, false)
	}

	override fun onDeleted(context: Context, ids: IntArray) {
		Widgets(context).dropped(ids)
		ids.forEach { dropPictures(context, it) }
	}

	override fun onDisabled(context: Context) = Widgets(context).noneLeft()

	override fun onReceive(context: Context, intent: Intent) {
		super.onReceive(context, intent)
		val id = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID)
		if (id == AppWidgetManager.INVALID_APPWIDGET_ID) return
		val widgets = Widgets(context)
		when (intent.action) {
			REFRESH -> {
				val online = widgets.isOnline()
				widgets.draw(kind, id, if (online) null else Trouble.Offline, busy = online)
				widgets.refresh(kind, id, true)
			}
			PINNED -> intent.getStringExtra(SPACE)?.takeIf(String::isNotEmpty)?.let { widgets.choose(id, it) }
		}
	}

	companion object {
		fun refreshing(context: Context, kind: WidgetKind, id: Int): PendingIntent {
			val press = Intent(context, kind.provider).setAction(REFRESH).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id)
				.addFlags(Intent.FLAG_RECEIVER_FOREGROUND)
			return PendingIntent.getBroadcast(context, id, press, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
		}
	}
}

class InboxWidget : PiWidget(WidgetKind.Inbox)

class UsageWidget : PiWidget(WidgetKind.Usage)

class SpaceWidget : PiWidget(WidgetKind.Space)

class WidgetJob : JobService() {
	private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
	private val running = mutableMapOf<Int, Job>()

	override fun onStartJob(params: JobParameters): Boolean {
		val widgets = Widgets(this)
		if (params.jobId == ROUND) {
			widgets.refreshAll()
			return false
		}
		val kind = WidgetKind.entries.firstOrNull { it.name == params.extras.getString("kind") } ?: return false
		running[params.jobId] = scope.launch {
			try {
				widgets.fetch(kind, params.extras.getInt("id"), params.extras.getInt("pressed") == 1)
			} finally {
				running.remove(params.jobId)
				jobFinished(params, false)
			}
		}
		return true
	}

	override fun onStopJob(params: JobParameters): Boolean {
		running.remove(params.jobId)?.cancel()
		// The next round asks again.
		return false
	}

	override fun onDestroy() {
		scope.cancel()
		super.onDestroy()
	}
}

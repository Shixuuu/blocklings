// How a widget looks: its name and Refresh button over what Pi said last, in rows a press opens, or a space's picture.

package dev.pipocket

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.graphics.drawable.Icon
import android.os.Build
import android.text.format.DateFormat
import android.view.View
import android.widget.RemoteViews
import org.json.JSONArray
import org.json.JSONObject
import java.util.Calendar
import java.util.Date

/** The height of a widget's head, in dp. */
const val HEAD = 48
private const val ASK_ROW = 58
private const val LIMIT_ROW = 40
/** From this width on, in dp, a limit has room for when it is full again. */
private const val ROOMY = 230

data class Limit(val who: String, val window: String, val left: Int, val resetsAt: Long)

/**
 * The limits that fit `rows`. When not all do, each provider's tightest come before any provider's second; they stay in
 * the order they were told.
 */
fun limitsFor(providers: JSONArray, rows: Int): List<Limit> {
	val each = List(providers.length()) { providers.getJSONObject(it) }.map { provider ->
		val limits = provider.optJSONArray("limits") ?: JSONArray()
		List(limits.length()) { limits.getJSONObject(it) }.map {
			Limit(it.optString("who"), it.optString("window"), it.optInt("left"), if (it.isNull("resetsAt")) 0 else it.optLong("resetsAt"))
		}
	}
	val all = each.flatten()
	if (all.size <= rows) return all
	val ranked = each.flatMap { limits -> limits.sortedBy(Limit::left).mapIndexed { rank, limit -> rank to limit } }
	val chosen = ranked.sortedWith(compareBy({ it.first }, { it.second.left })).take(rows).map { it.second }
	return all.filter { it in chosen }
}

class WidgetDrawing(
	private val context: Context,
	private val kind: WidgetKind,
	private val id: Int,
	private val size: Pair<Int, Int>,
) {
	private val views = RemoteViews(context.packageName, R.layout.widget)

	fun draw(said: JSONObject?, trouble: Trouble?, busy: Boolean): RemoteViews {
		val name = when (kind) {
			WidgetKind.Inbox -> context.getString(R.string.widget_inbox)
			WidgetKind.Usage -> context.getString(R.string.widget_usage)
			WidgetKind.Space -> said?.optString("name")?.ifEmpty { null } ?: context.getString(R.string.widget_space)
		}
		views.setTextViewText(R.id.widget_name, name)
		val emoji = said?.optString("emoji").orEmpty()
		views.setTextViewText(R.id.widget_emoji, emoji)
		views.setViewVisibility(R.id.widget_emoji, if (emoji.isEmpty()) View.GONE else View.VISIBLE)
		val count = if (kind == WidgetKind.Inbox) said?.optInt("count") ?: 0 else 0
		views.setTextViewText(R.id.widget_count, "$count")
		views.setViewVisibility(R.id.widget_count, if (count == 0) View.GONE else View.VISIBLE)
		views.setTextViewText(R.id.widget_when, if (trouble == null) said?.optLong("at")?.let(::clock) ?: "" else words(trouble))
		views.setViewVisibility(R.id.widget_refresh, if (busy) View.INVISIBLE else View.VISIBLE)
		views.setViewVisibility(R.id.widget_busy, if (busy) View.VISIBLE else View.GONE)
		views.setOnClickPendingIntent(R.id.widget_refresh, PiWidget.refreshing(context, kind, id))
		views.setOnClickPendingIntent(R.id.widget, opens(said?.optString("path").orEmpty(), trouble))
		views.removeAllViews(R.id.widget_rows)
		// What was said last stays through a passing trouble; with nothing to show, the trouble is said in full.
		val lasting = trouble == Trouble.Unpaired || trouble == Trouble.Unchosen || trouble == Trouble.Gone
		val empty = if (said == null || lasting) trouble?.let(::help) ?: "" else body(said)
		if (lasting) views.setTextViewText(R.id.widget_when, "")
		views.setTextViewText(R.id.widget_empty, empty.orEmpty())
		views.setViewVisibility(R.id.widget_empty, if (empty.isNullOrEmpty()) View.GONE else View.VISIBLE)
		if (kind != WidgetKind.Space || !empty.isNullOrEmpty()) views.setViewVisibility(R.id.widget_picture, View.GONE)
		return views
	}

	/** Draws what Pi said; the words to show in its place when it is nothing. */
	private fun body(said: JSONObject): String? = when (kind) {
		WidgetKind.Inbox -> asks(said)
		WidgetKind.Usage -> limits(said)
		WidgetKind.Space -> picture()
	}

	private fun asks(said: JSONObject): String? {
		val rows = said.optJSONArray("rows") ?: JSONArray()
		if (rows.length() == 0) return context.getString(R.string.widget_clear)
		for (at in 0 until minOf(rows.length(), room(ASK_ROW))) {
			val row = rows.getJSONObject(at)
			val view = RemoteViews(context.packageName, R.layout.widget_ask)
			view.setTextViewText(R.id.ask_from, row.optString("title"))
			view.setTextViewText(R.id.ask_text, row.optString("text"))
			view.setOnClickPendingIntent(R.id.ask, opens(row.optString("path"), null))
			views.addView(R.id.widget_rows, view)
		}
		return null
	}

	private fun limits(said: JSONObject): String? {
		val limits = limitsFor(said.optJSONArray("providers") ?: JSONArray(), room(LIMIT_ROW))
		if (limits.isEmpty()) return context.getString(R.string.widget_no_limits)
		for (limit in limits) {
			val view = RemoteViews(context.packageName, R.layout.widget_limit)
			view.setTextViewText(R.id.limit_name, limit.who)
			view.setTextViewText(R.id.limit_left, context.getString(R.string.widget_left, limit.left))
			val roomy = size.first >= ROOMY && limit.resetsAt > 0
			val window = if (roomy) context.getString(R.string.widget_resets, limit.window, moment(limit.resetsAt)) else limit.window
			view.setTextViewText(R.id.limit_window, window)
			val bar = if (limit.left <= 10) R.drawable.widget_bar_bad else if (limit.left <= 25) R.drawable.widget_bar_low else R.drawable.widget_bar
			view.setImageViewResource(R.id.limit_bar, bar)
			view.setInt(R.id.limit_bar, "setImageLevel", limit.left * 100)
			views.addView(R.id.widget_rows, view)
		}
		return null
	}

	private fun picture(): String? {
		val (light, dark) = picturesOf(context, id) ?: return context.getString(R.string.widget_drawing)
		if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S)
			views.setIcon(R.id.widget_picture, "setImageIcon", Icon.createWithBitmap(light), Icon.createWithBitmap(dark))
		else {
			val night = context.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES
			views.setImageViewBitmap(R.id.widget_picture, if (night) dark else light)
		}
		views.setViewVisibility(R.id.widget_picture, View.VISIBLE)
		return null
	}

	/** How many rows this high fit under the head. */
	private fun room(row: Int) = maxOf(1, (size.second - HEAD - 8) / row)

	private fun opens(path: String, trouble: Trouble?): PendingIntent {
		val flags = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
		if (trouble == Trouble.Unchosen || trouble == Trouble.Gone) {
			val choose = Intent(context, SpaceChoice::class.java).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id)
				.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)
			return PendingIntent.getActivity(context, id, choose, flags)
		}
		val open = Intent(context, MainActivity::class.java)
		if (isPlace(path)) open.putExtra(PATH, path)
		return PendingIntent.getActivity(context, "widget:$path".hashCode(), open, flags)
	}

	/** In the head, where there is little room. */
	private fun words(trouble: Trouble) = context.getString(if (trouble == Trouble.Offline) R.string.widget_offline else R.string.widget_no_answer)

	/** In place of the rows. */
	private fun help(trouble: Trouble) = context.getString(
		when (trouble) {
			Trouble.Unpaired -> R.string.widget_unpaired
			Trouble.Unchosen -> R.string.widget_unchosen
			Trouble.Gone -> R.string.widget_gone
			Trouble.Offline -> R.string.away_offline
			Trouble.NoAnswer -> R.string.away_no_answer
		},
	)

	private fun clock(at: Long) = if (at == 0L) "" else DateFormat.getTimeFormat(context).format(Date(at))

	/** The time for one within a day, else its day too. */
	private fun moment(at: Long): String {
		val day = Calendar.getInstance().apply { timeInMillis = at }
		val today = Calendar.getInstance()
		val same = day.get(Calendar.DAY_OF_YEAR) == today.get(Calendar.DAY_OF_YEAR) && day.get(Calendar.YEAR) == today.get(Calendar.YEAR)
		return if (same) clock(at) else "${DateFormat.format("EEE d MMM", day)}"
	}
}

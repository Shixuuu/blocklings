// Which space a widget shows: asked as it is put on the Home Screen, and again when the person holds it and presses its
// settings, or presses one whose space is gone.

package dev.pipocket

import android.app.Activity
import android.appwidget.AppWidgetManager
import android.content.Intent
import android.content.res.Configuration
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.launch
import org.json.JSONObject

private data class Choice(val id: String, val name: String, val emoji: String, val line: String)

private sealed interface Shown {
	data object Asking : Shown
	data class Spaces(val all: List<Choice>) : Shown
	/** Words, and whether asking again may help. */
	data class Said(val words: Int, val again: Boolean) : Shown
}

class SpaceChoice : ComponentActivity() {
	private var shown by mutableStateOf<Shown>(Shown.Asking)
	private val widgets by lazy { Widgets(this) }
	private var id = AppWidgetManager.INVALID_APPWIDGET_ID

	override fun onCreate(savedInstanceState: Bundle?) {
		super.onCreate(savedInstanceState)
		enableEdgeToEdge()
		id = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id)
		// Left without choosing, a new widget isn't put there.
		setResult(Activity.RESULT_CANCELED, Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id))
		if (id == AppWidgetManager.INVALID_APPWIDGET_ID) return finish()
		val pinned = widgets.takePinned()
		if (pinned.isNotEmpty()) return choose(pinned)
		val dark = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES
		val canvas = Color(canvasOf(dark))
		setContent {
			val colors = if (dark) darkColorScheme(primary = Color(0xFF8FC1E0), onPrimary = Color(0xFF0E2A3A), surface = canvas)
			else lightColorScheme(primary = Color(0xFF2B647F), surface = canvas)
			MaterialTheme(colors) { Surface(Modifier.fillMaxSize()) { Page() } }
		}
		ask()
	}

	private fun ask() {
		if (widgets.key.isEmpty()) {
			shown = Shown.Said(R.string.widget_unpaired, false)
			return
		}
		shown = Shown.Asking
		lifecycleScope.launch {
			shown = try {
				val all = read(widgets.spaces())
				if (all.isEmpty()) Shown.Said(R.string.widget_no_spaces, false) else Shown.Spaces(all)
			} catch (refused: Refused) {
				Shown.Said(if (refused.status == 401) R.string.widget_unpaired else R.string.away_no_answer, refused.status != 401)
			} catch (_: Exception) {
				Shown.Said(if (widgets.isOnline()) R.string.away_no_answer else R.string.away_offline, true)
			}
		}
	}

	private fun read(said: JSONObject): List<Choice> {
		val all = said.getJSONArray("spaces")
		return List(all.length()) { all.getJSONObject(it) }
			.map { Choice(it.getString("id"), it.getString("name"), it.getString("emoji"), it.getString("line")) }
	}

	private fun choose(space: String) {
		widgets.choose(id, space)
		setResult(Activity.RESULT_OK, Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id))
		finish()
	}

	@Composable
	private fun Page() {
		Column(
			Modifier.safeDrawingPadding().verticalScroll(rememberScrollState()).padding(horizontal = 24.dp, vertical = 32.dp),
			verticalArrangement = Arrangement.spacedBy(8.dp),
		) {
			Text(stringResource(R.string.widget_choose), Modifier.padding(bottom = 16.dp), fontSize = 28.sp, lineHeight = 34.sp)
			when (val now = shown) {
				Shown.Asking -> Text(stringResource(R.string.widget_asking), color = MaterialTheme.colorScheme.onSurfaceVariant)
				is Shown.Spaces -> for (space in now.all) Row(
					Modifier.fillMaxWidth().heightIn(min = 64.dp).clickable { choose(space.id) }.padding(vertical = 8.dp),
					Arrangement.spacedBy(16.dp),
					Alignment.CenterVertically,
				) {
					Text(space.emoji, fontSize = 28.sp)
					Column {
						Text(space.name, fontSize = 17.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
						if (space.line.isNotEmpty()) Text(
							space.line, fontSize = 14.sp, color = MaterialTheme.colorScheme.onSurfaceVariant,
							maxLines = 2, overflow = TextOverflow.Ellipsis,
						)
					}
				}
				is Shown.Said -> {
					Text(stringResource(now.words), Modifier.padding(bottom = 16.dp))
					if (now.again) Button(::ask) { Text(stringResource(R.string.retry)) }
					else Button({
						startActivity(Intent(this@SpaceChoice, MainActivity::class.java))
						finish()
					}) { Text(stringResource(R.string.widget_open)) }
				}
			}
		}
	}
}

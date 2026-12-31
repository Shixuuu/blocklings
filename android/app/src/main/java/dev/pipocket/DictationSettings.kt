// Dictation's own page: the speech model, which bot it goes to, how it looks, and making Pi the phone's assistant.

package dev.pipocket

import android.Manifest.permission.POST_NOTIFICATIONS
import android.Manifest.permission.RECORD_AUDIO
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager.PERMISSION_GRANTED
import android.content.res.Configuration
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts.RequestPermission
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.graphics.withSave
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.launch
import java.util.Locale

private val PAUSES = listOf(2000 to R.string.dictation_pause_2, 3000 to R.string.dictation_pause_3, 5000 to R.string.dictation_pause_5, 0 to R.string.dictation_pause_never)

class DictationSettings : ComponentActivity() {
	private val link by lazy { DictationLink(this) }
	/** Counts up whenever something it shows was changed: what is kept is read anew. */
	private var turn by mutableIntStateOf(0)
	private var removing by mutableStateOf<SpeechModel?>(null)

	private var refused = false
	private val askMicrophone = registerForActivityResult(RequestPermission()) { allowed ->
		// Said no twice: Android asks no more, only its settings change that.
		if (!allowed && refused && !shouldShowRequestPermissionRationale(RECORD_AUDIO))
			open(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", packageName, null)))
		refused = !allowed
		turn += 1
	}
	private val askNotes = registerForActivityResult(RequestPermission()) { }

	override fun onCreate(savedInstanceState: Bundle?) {
		super.onCreate(savedInstanceState)
		enableEdgeToEdge()
		val dark = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES
		val canvas = Color(canvasOf(dark))
		setContent {
			val colors = if (dark) darkColorScheme(primary = Color(0xFF8FC1E0), onPrimary = Color(0xFF0E2A3A), surface = canvas)
			else lightColorScheme(primary = Color(0xFF2B647F), surface = canvas)
			MaterialTheme(colors) { Surface(Modifier.fillMaxSize()) { Page(turn) } }
		}
	}

	override fun onResume() {
		super.onResume()
		turn += 1
		lifecycleScope.launch { if (link.look()) turn += 1 }
	}

	private fun change(what: () -> Unit) {
		what()
		turn += 1
	}

	private fun takes(model: SpeechModel) = change {
		link.model = model
		// Another one may load where the last couldn't.
		link.loads = 0
		Speech.warm(this)
	}

	private fun speaks(language: String) {
		link.language = language
		Speech.warm(this)
	}

	private fun open(vararg screens: Intent) {
		for (screen in screens) try {
			return startActivity(screen)
		} catch (_: ActivityNotFoundException) {
			continue
		} catch (_: SecurityException) {
			continue
		}
	}

	private fun download(model: SpeechModel) {
		if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && checkSelfPermission(POST_NOTIFICATIONS) != PERMISSION_GRANTED)
			askNotes.launch(POST_NOTIFICATIONS)
		Downloads.start(this, model)
	}

	/** `turn`: read by none of it, but another one draws all of it again. */
	@OptIn(ExperimentalLayoutApi::class)
	@Composable
	private fun Page(@Suppress("UNUSED_PARAMETER") turn: Int) {
		val hears = checkSelfPermission(RECORD_AUDIO) == PERMISSION_GRANTED
		val bots = link.bots
		val used = link.model
		Column(
			Modifier.safeDrawingPadding().verticalScroll(rememberScrollState()).padding(horizontal = 24.dp, vertical = 32.dp),
			verticalArrangement = Arrangement.spacedBy(12.dp),
		) {
			Text(stringResource(R.string.dictation), fontSize = 28.sp, lineHeight = 34.sp)
			Said(R.string.dictation_about)
			if (!hears) Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(16.dp), Alignment.CenterVertically) {
				Text(stringResource(R.string.dictation_needs_microphone), Modifier.weight(1f))
				Button({ askMicrophone.launch(RECORD_AUDIO) }) { Text(stringResource(R.string.dictation_allow)) }
			}
			if (hears && used != null && bots.isNotEmpty()) Button({ DictationActivity.start(this@DictationSettings, "") }) {
				Text(stringResource(R.string.dictation_try))
			}

			Title(R.string.dictation_model)
			for (model in SpeechModel.entries) Model(model, used)
			link.started?.let { (first, loading) ->
				fun seconds(ms: Long) = String.format(Locale.getDefault(), "%.1f", ms / 1000f)
				Text(
					if (loading == 0L) stringResource(R.string.dictation_started, seconds(first))
					else stringResource(R.string.dictation_started_cold, seconds(first), seconds(loading)),
					fontSize = 14.sp, lineHeight = 19.sp, color = MaterialTheme.colorScheme.onSurfaceVariant,
				)
			}
			if (used == SpeechModel.Cohere) FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
				Chip(stringResource(R.string.dictation_any_language), link.language == "auto") { speaks("auto") }
				for ((code, name) in listOf("en" to "English", "zh" to "中文")) Chip(name, link.language == code) { speaks(code) }
			}

			Title(R.string.dictation_goes_to)
			if (bots.isEmpty()) Said(R.string.dictation_needs_pi)
			FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
				for (bot in bots) FilterChip(
					link.target == bot.id, { change { link.target = bot.id } }, { Text(bot.name) },
					leadingIcon = { Face(bot) },
				)
			}
			if (bots.size > 1) Said(R.string.dictation_switch)
			Said(R.string.dictation_change_first)

			Title(R.string.dictation_look)
			FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
				Chip(stringResource(R.string.dictation_look_clear), link.style == DictationStyle.Clear) { link.style = DictationStyle.Clear }
				Chip(stringResource(R.string.dictation_look_island), link.style == DictationStyle.Island) { link.style = DictationStyle.Island }
			}

			Title(R.string.dictation_screen)
			Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(16.dp), Alignment.CenterVertically) {
				Text(stringResource(R.string.dictation_screen_about), Modifier.weight(1f), color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 14.sp)
				Switch(link.pictures, {
					change { link.pictures = it }
					AssistantService.changed()
				})
			}

			Title(R.string.dictation_pause)
			FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
				for ((ms, words) in PAUSES) Chip(stringResource(words), link.pause == ms) { link.pause = ms }
			}

			Title(R.string.dictation_power)
			val chosen = AssistantService.isChosen(this@DictationSettings)
			Said(if (chosen) R.string.dictation_power_on else R.string.dictation_power_off)
			OutlinedButton({ open(Intent(Settings.ACTION_VOICE_INPUT_SETTINGS), Intent(Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS), Intent(Settings.ACTION_SETTINGS)) }) {
				Text(stringResource(if (chosen) R.string.dictation_change else R.string.dictation_power_choose))
			}
		}
	}

	@Composable
	private fun Model(model: SpeechModel, used: SpeechModel?) {
		val there = model.isThere(this)
		val now = Downloads.now[model]
		Column(Modifier.fillMaxWidth().then(if (there && model != used) Modifier.clickable { takes(model) } else Modifier).padding(vertical = 4.dp)) {
			Row(Modifier.fillMaxWidth().heightIn(min = 48.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
				Column(Modifier.weight(1f)) {
					Text(model.label, fontSize = 17.sp)
					Text(
						stringResource(model.about, model.bytes / 1_000_000), fontSize = 14.sp, lineHeight = 19.sp,
						color = MaterialTheme.colorScheme.onSurfaceVariant,
					)
				}
				when {
					now is Download.Runs && !there -> TextButton({ Downloads.stop(this@DictationSettings, model) }) { Text(stringResource(R.string.cancel)) }
					!there -> Button({ download(model) }) { Text(stringResource(R.string.dictation_download)) }
					model == used -> Text(stringResource(R.string.dictation_used), color = MaterialTheme.colorScheme.primary)
					else -> OutlinedButton({ takes(model) }) { Text(stringResource(R.string.dictation_use)) }
				}
			}
			if (now is Download.Runs && !there) LinearProgressIndicator({ now.part }, Modifier.fillMaxWidth().padding(top = 4.dp))
			if (now == Download.Failed) Said(R.string.dictation_download_failed)
			if (there) TextButton({
				if (removing != model) removing = model
				else change {
					removing = null
					Downloads.remove(this@DictationSettings, model)
				}
			}) { Text(stringResource(if (removing == model) R.string.dictation_remove_sure else R.string.dictation_remove)) }
		}
	}

	@Composable
	private fun Title(words: Int) {
		HorizontalDivider(Modifier.padding(top = 12.dp))
		Text(stringResource(words), Modifier.padding(top = 8.dp), fontSize = 20.sp)
	}

	@Composable
	private fun Said(words: Int) = Text(stringResource(words), fontSize = 14.sp, lineHeight = 19.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)

	@Composable
	private fun Chip(name: String, on: Boolean, press: () -> Unit) = FilterChip(on, { change(press) }, { Text(name) })

	/** The bot as it stands on the stage, two dp to a pixel. */
	@Composable
	private fun Face(bot: BotLook) {
		val shape = shapeOf(bot.piece)
		Canvas(Modifier.size((shape.columns * 6).dp, (shape.rows * 6).dp)) {
			val dp = density
			drawIntoCanvas {
				it.nativeCanvas.withSave {
					scale(dp, dp)
					translate(shape.columns * 3f, shape.rows * 6f)
					Brush(this).bot(bot, Phase.Writing, 0f, 1000f, { 0f }, Stagecraft(0f, 0f, null, still = true, pictured = false, alone = true))
				}
			}
		}
	}
}

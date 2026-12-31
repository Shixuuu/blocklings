// The speech models: what there is to download, the download, and the loaded one. They run on the phone alone; no sound
// ever leaves it. Files come from Hugging Face at a fixed revision and are used only once their checksums are right.

package dev.pipocket

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.ComponentCallbacks2
import android.content.Context
import android.content.pm.ServiceInfo
import android.content.res.Configuration
import android.os.Process
import android.os.SystemClock
import android.util.Log
import androidx.compose.runtime.mutableStateMapOf
import androidx.core.app.NotificationCompat
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.ForegroundInfo
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import com.k2fsa.sherpa.onnx.OfflineCohereTranscribeModelConfig
import com.k2fsa.sherpa.onnx.OfflineModelConfig
import com.k2fsa.sherpa.onnx.OfflineRecognizer
import com.k2fsa.sherpa.onnx.OfflineRecognizerConfig
import com.k2fsa.sherpa.onnx.OfflineTransducerModelConfig
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.asCoroutineDispatcher
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

class ModelFile(val name: String, val size: Long, val sha256: String)

enum class SpeechModel(
	val id: String,
	val label: String,
	val about: Int,
	val repo: String,
	val revision: String,
	/** The longest stretch it is given at once, in seconds. */
	val stretch: Int,
	val files: List<ModelFile>,
) {
	/** As right as the full one: 7.6 and 10.2 % of words wrong to its 8.0 and 10.4, on 223 recordings. */
	Tiny(
		"tiny-asr-en-int8", "TinyASR", R.string.dictation_tiny,
		"csukuangfj/sherpa-onnx-tiny-asr-zipformer-en-int8", "d079d620f5c1f6db93c3e68cff24e9fdc3a29553", 12,
		listOf(
			ModelFile("encoder.int8.onnx", 63_834_395, "b946b825b0f9d5df78d87ce4ffb67707638c268f7ab1934c7f5d8a56d57e6025"),
			ModelFile("decoder.int8.onnx", 2_132_870, "38e6f0c5732a846c1063dd127b2357603693d92200f2fc1bc5a94097ae793ef4"),
			ModelFile("joiner.int8.onnx", 2_693_519, "a06e5673e0348647afc8b6fdd3e892bdfa5522f6fc9e36f22dbb7c3b4ee56ce9"),
			ModelFile("tokens.txt", 43_879, "b3dccad9f3e6f492c76e189dd3d01086126e47ad5d41537ba2c12e6c73243630"),
		),
	),
	Full(
		"tiny-asr-en", "TinyASR, full precision", R.string.dictation_full,
		"csukuangfj/sherpa-onnx-tiny-asr-zipformer-en", "d773a5b7b43cf645b230593ac47e174bff6a9981", 12,
		listOf(
			ModelFile("encoder.onnx", 229_766_426, "55bc6e96fec92bd142f00ec49c558077d8f410d73d87503f7c8675560f218a5a"),
			ModelFile("decoder.onnx", 8_472_382, "af326e2afe9597c13b822bfcae73e9a99cdf456d717b77e330dc9f67645510b3"),
			ModelFile("joiner.onnx", 10_577_431, "d85162c798c6b5656b2d013f111fb1d633bd0db6049a0970c34d7a581d8aa960"),
			ModelFile("tokens.txt", 43_879, "b3dccad9f3e6f492c76e189dd3d01086126e47ad5d41537ba2c12e6c73243630"),
		),
	),
	Cohere(
		"cohere-2-nano", "Cohere Transcribe 2 Nano", R.string.dictation_cohere,
		"csukuangfj/sherpa-onnx-cohere-transcribe-2.0-nano-int8", "e8087fbfca7657daa7b26e19b91f4c4ce4f366ac", 12,
		listOf(
			ModelFile("cohere-encoder.int8.onnx", 754_558_826, "7625f9d004119645e2060e4838ac89eeece62b7908d69b210a4d33af56723104"),
			ModelFile("cohere-decoder.int8.onnx", 199_935_724, "2cf352c3c11f894d5bee528a5adbaa66751dd541655996085e3fb0d7a52ed706"),
			ModelFile("tokens.txt", 207_432, "21ab6cd6f8e45f78021764f2e904e66434ff3a82508463a7f0a218eada320899"),
		),
	);

	val bytes: Long get() = files.sumOf { it.size }

	fun folder(context: Context) = File(context.filesDir, "speech/$id")

	/** Each file is put in place only once it is whole and right. */
	fun isThere(context: Context) = files.all { File(folder(context), it.name).length() == it.size }

	fun config(context: Context, language: String): OfflineRecognizerConfig {
		fun at(name: String) = File(folder(context), name).path
		val threads = Runtime.getRuntime().availableProcessors().div(2).coerceIn(1, 4)
		val model = when (this) {
			Tiny, Full -> OfflineModelConfig(
				transducer = OfflineTransducerModelConfig(at(files[0].name), at(files[1].name), at(files[2].name)),
				modelType = "transducer", tokens = at("tokens.txt"), numThreads = threads,
			)
			Cohere -> OfflineModelConfig(
				cohereTranscribe = OfflineCohereTranscribeModelConfig(at("cohere-encoder.int8.onnx"), at("cohere-decoder.int8.onnx"), language),
				tokens = at("tokens.txt"), numThreads = threads,
			)
		}
		return OfflineRecognizerConfig(modelConfig = model)
	}

	companion object {
		fun of(id: String) = entries.firstOrNull { it.id == id }
	}
}

/**
 * The loaded model, on a thread of its own: loading and writing down take their time. It is loaded ahead of the first
 * word, and stays while Pi is the phone's assistant or on the screen, until Android runs short of memory.
 */
object Speech {
	val thread = Executors.newSingleThreadExecutor { work ->
		Thread({
			Process.setThreadPriority(Process.THREAD_PRIORITY_MORE_FAVORABLE)
			work.run()
		}, "dictation-speech")
	}.asCoroutineDispatcher()
	private const val KEPT_FOR = 10 * 60_000L
	/** So often it is loaded ahead without that ever having come to an end: one that brings the app down isn't tried at each start. */
	private const val TRIES = 3

	private val scope = CoroutineScope(SupervisorJob() + thread)
	@Volatile private var onScreen = false
	// The rest on `thread` alone.
	private var loaded: Pair<String, OfflineRecognizer>? = null
	private var letGo: Job? = null
	private var users = 0
	private var listens = false

	private fun nameOf(model: SpeechModel, language: String) = "${model.id}:$language"

	/** How long loading it took, ms; `0`: it was there. On `thread` alone. */
	private fun load(context: Context, model: SpeechModel, language: String): Long {
		letGo?.cancel()
		val name = nameOf(model, language)
		if (loaded?.first == name) return 0
		drop()
		if (!listens) {
			listens = true
			context.applicationContext.registerComponentCallbacks(Shortage)
		}
		val began = SystemClock.uptimeMillis()
		loaded = name to OfflineRecognizer(config = model.config(context, language))
		return (SystemClock.uptimeMillis() - began).coerceAtLeast(1)
	}

	/** Loaded while `what` runs, whatever else happens; it is told how long that took. On `thread` alone. */
	suspend fun <T> use(context: Context, model: SpeechModel, language: String, what: suspend (took: Long) -> T): T {
		users += 1
		try {
			val took = load(context, model, language)
			DictationLink(context).loads = 0
			return what(took)
		} finally {
			users -= 1
			restNow()
		}
	}

	/** Loads the chosen model before anyone speaks, or lets go of one that is chosen no more. */
	fun warm(context: Context) {
		val app = context.applicationContext
		scope.launch {
			val link = DictationLink(app)
			val model = link.model
			if (model == null) {
				if (users == 0) drop()
				return@launch
			}
			if (users > 0) return@launch
			val tries = link.loads
			if (loaded?.first != nameOf(model, link.language) && tries < TRIES) try {
				link.loads = tries + 1
				load(app, model, link.language)
				// The first pass takes longer than all others: this one is nobody's.
				write(FloatArray(RATE * 3 / 10))
				link.loads = 0
			} catch (error: Throwable) {
				Log.w("Pi", "the speech model wasn't loaded ahead", error)
			}
			restNow()
		}
	}

	/** Whether Pi is on the screen. */
	fun shown(context: Context, on: Boolean) {
		onScreen = on
		if (on) warm(context) else rest()
	}

	/** On `thread` alone. */
	fun write(samples: FloatArray): String {
		val with = loaded?.second ?: return ""
		val stream = with.createStream()
		return try {
			stream.acceptWaveform(samples, RATE)
			with.decode(stream)
			with.getResult(stream).text.trim()
		} finally {
			stream.release()
		}
	}

	/** Nobody needs it now: where nothing keeps it, it stays a while, for whoever dictates again soon. */
	fun rest() {
		scope.launch { restNow() }
	}

	private fun restNow() {
		letGo?.cancel()
		if (onScreen || AssistantService.isRunning) return
		letGo = scope.launch {
			delay(KEPT_FOR)
			if (users == 0) drop()
		}
	}

	private fun drop() {
		loaded?.second?.release()
		loaded = null
	}

	/** Android needs the memory: better this goes than the whole app. */
	private object Shortage : ComponentCallbacks2 {
		override fun onTrimMemory(level: Int) {
			if (level >= ComponentCallbacks2.TRIM_MEMORY_BACKGROUND) give()
		}

		@Deprecated("Android calls it all the same")
		override fun onLowMemory() = give()

		override fun onConfigurationChanged(newConfig: Configuration) = Unit

		private fun give() {
			scope.launch { if (users == 0) drop() }
		}
	}
}

sealed interface Download {
	/** `part`: how much of it is there, 0 to 1. */
	data class Runs(val part: Float) : Download
	data object Failed : Download
}

object Downloads {
	/** Those under way, or that failed. */
	val now = mutableStateMapOf<SpeechModel, Download>()

	fun start(context: Context, model: SpeechModel) {
		now[model] = Download.Runs(0f)
		val work = OneTimeWorkRequestBuilder<ModelWork>().setInputData(workDataOf("model" to model.id))
			.setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
			.setBackoffCriteria(BackoffPolicy.LINEAR, 15, TimeUnit.SECONDS).build()
		WorkManager.getInstance(context).enqueueUniqueWork(model.id, ExistingWorkPolicy.REPLACE, work)
	}

	fun stop(context: Context, model: SpeechModel) {
		WorkManager.getInstance(context).cancelUniqueWork(model.id)
		now.remove(model)
	}

	fun remove(context: Context, model: SpeechModel) {
		stop(context, model)
		model.folder(context).deleteRecursively()
		Speech.warm(context)
	}
}

private const val MODELS = "models"
private const val TRIES = 6

class ModelWork(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
	private val model = SpeechModel.of(params.inputData.getString("model").orEmpty())

	override suspend fun getForegroundInfo(): ForegroundInfo = shown(0f)

	override suspend fun doWork(): Result {
		val model = model ?: return Result.failure()
		// Refused where Android lets no work of its kind start now: then it goes on as plain work, in more than one go.
		runCatching { setForeground(shown(0f)) }
		return try {
			withContext(Dispatchers.IO) { fetch(model) }
			Downloads.now.remove(model)
			Speech.warm(applicationContext)
			Result.success()
		} catch (cancelled: CancellationException) {
			throw cancelled
		} catch (_: IOException) {
			if (runAttemptCount < TRIES) return Result.retry()
			Downloads.now[model] = Download.Failed
			Result.failure()
		}
	}

	private suspend fun fetch(model: SpeechModel) {
		val folder = model.folder(applicationContext).apply { mkdirs() }
		var before = 0L
		var told = 0L
		for (file in model.files) {
			val whole = File(folder, file.name)
			if (whole.length() != file.size) {
				val part = File(folder, "${file.name}.part")
				load("https://huggingface.co/${model.repo}/resolve/${model.revision}/${file.name}", part, file.size) { size ->
					val now = System.currentTimeMillis()
					if (now - told < 500) return@load
					told = now
					val share = (before + size).toFloat() / model.bytes
					Downloads.now[model] = Download.Runs(share)
					notifications().notify(noteOf(model), note(share))
				}
				if (part.length() != file.size || sha256(part) != file.sha256) {
					part.delete()
					throw IOException("${file.name} isn't what it should be")
				}
				if (!part.renameTo(whole)) throw IOException("no room for ${file.name}")
			}
			before += file.size
		}
	}

	/** Goes on where `part` ends. */
	private suspend fun load(url: String, part: File, size: Long, progress: (Long) -> Unit) {
		if (part.length() > size) part.delete()
		var at = part.length()
		if (at == size) return
		val connection = URL(url).openConnection() as HttpURLConnection
		try {
			connection.connectTimeout = 15_000
			connection.readTimeout = 30_000
			if (at > 0) connection.setRequestProperty("Range", "bytes=$at-")
			val status = connection.responseCode
			if (status != 200 && status != 206) throw IOException("answered $status")
			if (status == 200) at = 0
			FileOutputStream(part, at > 0).use { out ->
				connection.inputStream.use { from ->
					val buffer = ByteArray(128 * 1024)
					while (at < size) {
						currentCoroutineContext().ensureActive()
						val read = from.read(buffer)
						if (read < 0) break
						out.write(buffer, 0, read)
						at += read
						progress(at)
					}
				}
			}
		} finally {
			connection.disconnect()
		}
	}

	private suspend fun sha256(file: File): String {
		val digest = MessageDigest.getInstance("SHA-256")
		file.inputStream().use { from ->
			val buffer = ByteArray(256 * 1024)
			while (true) {
				currentCoroutineContext().ensureActive()
				val read = from.read(buffer)
				if (read < 0) break
				digest.update(buffer, 0, read)
			}
		}
		return digest.digest().joinToString("") { "%02x".format(it) }
	}

	private fun notifications() = applicationContext.getSystemService(NotificationManager::class.java)

	private fun noteOf(model: SpeechModel) = 7000 + model.ordinal

	private fun note(share: Float) = NotificationCompat.Builder(applicationContext, MODELS)
		.setSmallIcon(R.drawable.mark_small)
		.setContentTitle(applicationContext.getString(R.string.dictation_downloading, model?.label.orEmpty()))
		.setProgress(100, (share * 100).toInt(), share == 0f)
		.setOngoing(true).setOnlyAlertOnce(true).build()

	private fun shown(share: Float): ForegroundInfo {
		val name = applicationContext.getString(R.string.dictation_downloads)
		notifications().createNotificationChannel(NotificationChannel(MODELS, name, NotificationManager.IMPORTANCE_LOW))
		return ForegroundInfo(noteOf(model ?: SpeechModel.Tiny), note(share), ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
	}
}

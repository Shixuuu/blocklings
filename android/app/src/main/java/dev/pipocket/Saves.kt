// Files from Pi into the phone's Downloads: fetched at the single-use address Pi gives for one, or made by the page
// and handed over in pieces.

package dev.pipocket

import android.content.ContentValues
import android.content.Context
import android.os.Environment
import android.provider.MediaStore
import android.util.Base64
import android.webkit.MimeTypeMap
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

/** A name as a file may have it: no path, nothing hidden, never empty. */
fun fileName(asked: String): String {
	val name = asked.map { if (it.code < 32 || it in "/\\:*?\"<>|") '_' else it }.joinToString("").trim().trimStart('.')
	return name.take(120).ifEmpty { "file" }
}

class Saves(private val context: Context, private val done: (name: String?) -> Unit) {
	private val work = Executors.newSingleThreadExecutor()
	private val folder = File(context.cacheDir, "saves")

	init {
		// What a save left when the app ended in its middle.
		work.execute { folder.deleteRecursively() }
	}

	fun fetch(url: String, asked: String) = run {
		val connection = URL(url).openConnection() as HttpURLConnection
		connection.connectTimeout = 15_000
		connection.readTimeout = 60_000
		// A file's address leads to the file: one leading on would leave this Pi.
		connection.instanceFollowRedirects = false
		try {
			if (connection.responseCode != 200) throw IOException("answered ${connection.responseCode}")
			val name = fileName(asked.ifEmpty { URL(url).path.substringAfterLast('/') })
			connection.inputStream.use { put(name, connection.contentType.orEmpty(), it) }
			name
		} finally {
			connection.disconnect()
		}
	}

	/** One more piece of a file the page made; the last one puts it in Downloads. */
	fun piece(piece: JSONObject) {
		val last = piece.optBoolean("last")
		val put: () -> String? = {
			val file = File(folder.apply { mkdirs() }, piece.getInt("id").toString())
			file.appendBytes(Base64.decode(piece.getString("data"), Base64.DEFAULT))
			if (piece.optBoolean("failed")) {
				file.delete()
				throw IOException("the page couldn't read it")
			}
			if (!last) null
			else try {
				fileName(piece.optString("name")).also { name -> file.inputStream().use { put(name, piece.optString("type"), it) } }
			} finally {
				file.delete()
			}
		}
		run(tellsEnd = last, put)
	}

	private fun run(tellsEnd: Boolean = true, save: () -> String?) = work.execute {
		val name = runCatching(save).getOrNull()
		if (tellsEnd) done(name)
	}

	private fun put(name: String, type: String, from: InputStream) {
		val mime = type.substringBefore(';').trim().ifEmpty {
			MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substringAfterLast('.', "").lowercase())
				?: "application/octet-stream"
		}
		val into = context.contentResolver
		val row = ContentValues().apply {
			put(MediaStore.MediaColumns.DISPLAY_NAME, name)
			put(MediaStore.MediaColumns.MIME_TYPE, mime)
			put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
			put(MediaStore.MediaColumns.IS_PENDING, 1)
		}
		val place = into.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, row) ?: throw IOException("no place for it")
		try {
			(into.openOutputStream(place) ?: throw IOException("no place for it")).use(from::copyTo)
			into.update(place, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
		} catch (error: IOException) {
			into.delete(place, null, null)
			throw error
		}
	}
}

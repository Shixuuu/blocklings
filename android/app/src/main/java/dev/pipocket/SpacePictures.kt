// A space as a widget shows it. A widget can hold no page, only a picture of one: the page is laid out for the widget's
// size in a web view nobody sees, once in light and once in dark, and drawn. It is sandboxed by its own policy, gets no
// bridge of the app's, and goes nowhere else.

package dev.pipocket

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.view.View
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.core.graphics.createBitmap
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.delay
import kotlinx.coroutines.withTimeoutOrNull
import java.io.File

private const val LOADS_WITHIN = 25_000L
/** What a page still draws once it has loaded: a font, a chart's first frame. */
private const val SETTLES = 700L

typealias Pictures = Pair<Bitmap, Bitmap>

class SpacePictures(private val context: Context) {
	/** On the main thread. Pictures of the page `width` by `height` dp, light and dark; `null`: it didn't load. */
	suspend fun take(page: (theme: String) -> String, headers: Map<String, String>, width: Int, height: Int): Pictures? {
		val light = one(page("light"), headers, width, height) ?: return null
		return light to (one(page("dark"), headers, width, height) ?: return null)
	}

	@SuppressLint("SetJavaScriptEnabled")
	private suspend fun one(url: String, headers: Map<String, String>, width: Int, height: Int): Bitmap? {
		val density = context.resources.displayMetrics.density
		val (across, down) = (width * density).toInt() to (height * density).toInt()
		// Runs without a window: `draw` paints it into the picture.
		val view = WebView(context.applicationContext)
		try {
			val loaded = CompletableDeferred<Boolean>()
			with(view.settings) {
				javaScriptEnabled = true
				allowFileAccess = false
				allowContentAccess = false
			}
			view.setLayerType(View.LAYER_TYPE_SOFTWARE, null)
			view.isVerticalScrollBarEnabled = false
			view.isHorizontalScrollBarEnabled = false
			view.webViewClient = object : WebViewClient() {
				override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true

				override fun onPageFinished(view: WebView, url: String) {
					loaded.complete(true)
				}

				override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
					if (request.isForMainFrame) loaded.complete(false)
				}

				override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, response: WebResourceResponse) {
					if (request.isForMainFrame) loaded.complete(false)
				}
			}
			view.measure(
				View.MeasureSpec.makeMeasureSpec(across, View.MeasureSpec.EXACTLY),
				View.MeasureSpec.makeMeasureSpec(down, View.MeasureSpec.EXACTLY),
			)
			view.layout(0, 0, across, down)
			view.loadUrl(url, headers)
			if (withTimeoutOrNull(LOADS_WITHIN) { loaded.await() } != true) return null
			delay(SETTLES)
			return createBitmap(across, down).also { view.draw(Canvas(it)) }
		} finally {
			view.destroy()
		}
	}
}

private fun fileOf(context: Context, id: Int, theme: String) = File(context.filesDir, "space-$id-$theme.png")

fun keepPictures(context: Context, id: Int, pictures: Pictures) {
	for ((theme, picture) in listOf("light" to pictures.first, "dark" to pictures.second))
		fileOf(context, id, theme).outputStream().use { picture.compress(Bitmap.CompressFormat.PNG, 100, it) }
}

fun picturesOf(context: Context, id: Int): Pictures? {
	val (light, dark) = listOf("light", "dark").map { BitmapFactory.decodeFile(fileOf(context, id, it).path) }
	return if (light == null || dark == null) null else light to dark
}

fun dropPictures(context: Context, id: Int) {
	for (theme in listOf("light", "dark")) fileOf(context, id, theme).delete()
}

// Pi's page in a web view of the app's own: one origin, spoken to over the host bridge. Links to elsewhere open in the
// phone's browser; the page gets the microphone only when the person allows it, and never the phone's files.

package dev.pipocket

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.net.Uri
import android.net.http.SslError
import android.os.Message
import android.view.HapticFeedbackConstants
import android.view.View
import android.webkit.PermissionRequest
import android.webkit.RenderProcessGoneDetail
import android.webkit.SslErrorHandler
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject

interface PageHost {
	fun ready()
	fun signedOut()
	fun failed(why: Why)
	fun prefers(appearance: Appearance)
	fun route(key: String)
	fun historyMoved()
	fun gone()
	fun outside(uri: Uri)
	fun files(params: WebChromeClient.FileChooserParams, done: ValueCallback<Array<Uri>>)
	fun microphone(done: (Boolean) -> Unit)
	fun edges(): Edges

	/** Where the phone is folded, in the page's words; `null`: it lies open, or doesn't fold. */
	fun fold(): String?
	/** Has the phone take notifications signed by `key`; `done` gets its address, or why there is none. */
	fun alertsOn(key: String, done: (JSONObject) -> Unit)
	fun alertsOff()
	fun alertsSeen(at: String)

	/** The key this phone's widgets ask Pi with; `""`: none yet. */
	fun widgetsKey(): String
	fun widgetsKeep(key: String)
	fun widgetsPin(kind: String, space: String)
	/** What the page asks of the phone's connectors (`PhoneDesk`). */
	fun phone(what: String, given: JSONObject, done: (JSONObject) -> Unit)
	/** A download at an address of this Pi's. */
	fun fetch(url: String, name: String)
	/** A file the page made itself, piece by piece. */
	fun save(piece: JSONObject)
}

/** How long a page that finished loading may take to say it is Pi's. */
private const val SPEAKS_WITHIN = 10_000L

@SuppressLint("SetJavaScriptEnabled")
class PiPage(context: Activity, val origin: String, private val host: PageHost) {
	private val bridge = Bridge()
	private var speaks = false
	private var failed = false
	val view = WebView(context)

	private val tooQuiet = Runnable { if (!speaks && !failed) host.failed(Why.NotPi) }

	init {
		with(view.settings) {
			javaScriptEnabled = true
			domStorageEnabled = true
			allowFileAccess = false
			allowContentAccess = false
			mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
			mediaPlaybackRequiresUserGesture = true
			setSupportMultipleWindows(true)
			setSupportZoom(false)
		}
		view.overScrollMode = View.OVER_SCROLL_NEVER
		view.isVerticalScrollBarEnabled = false
		view.isHorizontalScrollBarEnabled = false
		WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
		WebViewCompat.addWebMessageListener(view, "piPocket", setOf(origin)) { _, message, _, isMainFrame, _ ->
			val text = message.data
			if (isMainFrame && text != null) runCatching { JSONObject(text) }.getOrNull()?.let(::heard)
		}
		val shell = context.assets.open("shell.js").bufferedReader().use { it.readText() }
		WebViewCompat.addDocumentStartJavaScript(view, shell, setOf(origin))
		view.webViewClient = Client()
		view.webChromeClient = Chrome()
	}

	fun load(url: String) {
		speaks = false
		failed = false
		view.removeCallbacks(tooQuiet)
		view.loadUrl(url)
	}

	/** Tells the page what the bars and corners take, now that it changed. */
	fun edgesChanged() {
		if (speaks) say(bridge.changed(host.edges()))
	}

	/** Tells the page where the phone is folded. */
	fun folded() {
		if (speaks) tell("pi-fold", host.fold() ?: "null")
	}

	/** Something of the phone's connectors may have changed. */
	fun phoneChanged() {
		if (speaks) tell("pi-phone-changed", "null")
	}

	fun close() {
		view.removeCallbacks(tooQuiet)
		view.destroy()
	}

	/** Moves the page to a place of its own, without loading it anew. */
	fun go(path: String) = tell("pi-alerts-open", JSONObject.quote(path))

	private fun say(message: JSONObject) = tell("pi-host", message)

	private fun tell(event: String, detail: Any) {
		view.evaluateJavascript("dispatchEvent(new CustomEvent('$event', { detail: $detail }))", null)
	}

	private fun heard(message: JSONObject) {
		message.optJSONObject("bridge")?.let(Bridge::read)?.let(::follow)
		message.optJSONObject("fetch")?.let {
			val url = it.optString("url")
			if (isOf(origin, url)) host.fetch(url, it.optString("name")) else host.outside(Uri.parse(url))
		}
		message.optJSONObject("alerts")?.let {
			it.optString("on").takeIf(String::isNotEmpty)?.let { key ->
				host.alertsOn(key) { address -> tell("pi-alerts", address) }
			}
			it.optString("shows").takeIf(String::isNotEmpty)?.let(host::alertsSeen)
			if (it.optBoolean("off")) host.alertsOff()
		}
		message.optJSONObject("widgets")?.let {
			if (it.optBoolean("ask")) tell("pi-widgets", JSONObject.quote(host.widgetsKey()))
			it.optString("keep").takeIf(String::isNotEmpty)?.let(host::widgetsKeep)
			it.optJSONObject("pin")?.let { pin -> host.widgetsPin(pin.optString("kind"), pin.optString("space")) }
		}
		message.optJSONObject("phone")?.let {
			val id = it.optInt("id")
			host.phone(it.optString("what"), it.optJSONObject("given") ?: JSONObject()) { said ->
				tell("pi-phone", JSONObject().put("id", id).put("said", said))
			}
		}
		message.optJSONObject("save")?.let(host::save)
		when (message.optString("feel")) {
			"tick" -> view.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
			"hold" -> view.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS)
		}
	}

	private fun follow(said: PageSays) {
		when (said) {
			is PageSays.Hello -> {
				speaks = true
				host.prefers(said.appearance)
				say(bridge.hello(host.edges()))
				folded()
			}
			is PageSays.Ready -> if (bridge.isReady(said.sequence)) host.ready()
			is PageSays.NoSignIn -> if (bridge.isSignedOut(said.sequence)) host.signedOut()
			is PageSays.Prefers -> host.prefers(said.appearance)
			is PageSays.Route -> host.route(said.key)
			PageSays.Bye -> Unit
		}
	}

	private fun fail(why: Why) {
		if (failed) return
		failed = true
		host.failed(why)
	}

	private inner class Client : WebViewClient() {
		override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
			if (!request.isForMainFrame || isOf(origin, request.url.toString())) return false
			host.outside(request.url)
			return true
		}

		override fun onPageFinished(view: WebView, url: String) {
			view.removeCallbacks(tooQuiet)
			if (!speaks && !failed) view.postDelayed(tooQuiet, SPEAKS_WITHIN)
		}

		override fun doUpdateVisitedHistory(view: WebView, url: String, isReload: Boolean) = host.historyMoved()

		override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
			if (request.isForMainFrame) fail(Why.NoAnswer)
		}

		// A proxy in front of a Pi that is off answers for it.
		override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, response: WebResourceResponse) {
			if (request.isForMainFrame && response.statusCode >= 400) fail(Why.NoAnswer)
		}

		override fun onReceivedSslError(view: WebView, handler: SslErrorHandler, error: SslError) {
			handler.cancel()
			fail(Why.Unsafe)
		}

		// The page's process ended, for memory as a rule: a new one takes its place.
		override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
			host.gone()
			return true
		}
	}

	private inner class Chrome : WebChromeClient() {
		override fun onCreateWindow(view: WebView, isDialog: Boolean, isUserGesture: Boolean, result: Message): Boolean {
			if (!isUserGesture) return false
			// Where the new window goes is told only to a window: this one hands its address on and is never shown.
			val window = WebView(view.context)
			window.webViewClient = object : WebViewClient() {
				override fun shouldOverrideUrlLoading(from: WebView, request: WebResourceRequest): Boolean {
					val url = request.url
					if (isOf(origin, url.toString())) view.loadUrl(url.toString()) else host.outside(url)
					from.post { from.destroy() }
					return true
				}
			}
			(result.obj as WebView.WebViewTransport).webView = window
			result.sendToTarget()
			return true
		}

		override fun onShowFileChooser(view: WebView, done: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
			host.files(params, done)
			return true
		}

		override fun onPermissionRequest(request: PermissionRequest) {
			val audio = PermissionRequest.RESOURCE_AUDIO_CAPTURE
			val ours = isOf(origin, request.origin.toString().trimEnd('/'))
			if (!ours || audio !in request.resources) return request.deny()
			host.microphone { allowed -> if (allowed) request.grant(arrayOf(audio)) else request.deny() }
		}
	}

	companion object {
		/** Whether this phone's web view can be spoken to as the app needs. */
		fun works(context: Context): Boolean = WebViewCompat.getCurrentWebViewPackage(context) != null &&
			WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER) &&
			WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)
	}
}

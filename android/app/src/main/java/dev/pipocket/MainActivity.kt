// The app's one window: Pi's page, and over it the native cover that shows every stage but the page's own. The page
// fills the window; the bars, the keyboard, Back and the phone's own dialogs are the app's to join it with.

package dev.pipocket

import android.Manifest.permission.CAMERA
import android.Manifest.permission.POST_NOTIFICATIONS
import android.Manifest.permission.RECORD_AUDIO
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager.PERMISSION_GRANTED
import android.content.res.Configuration
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.view.View
import android.view.animation.PathInterpolator
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.widget.FrameLayout
import android.widget.Toast
import androidx.activity.BackEventCompat
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts.RequestPermission
import androidx.activity.result.contract.ActivityResultContracts.StartActivityForResult
import androidx.browser.customtabs.CustomTabsIntent
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.ComposeView
import androidx.core.content.edit
import androidx.core.net.toUri
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsAnimationCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.isVisible
import androidx.core.view.updateLayoutParams
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.repeatOnLifecycle
import androidx.window.layout.WindowInfoTracker
import kotlinx.coroutines.launch
import org.json.JSONObject

private const val TAILSCALE = "com.tailscale.ipn"
private const val SLOW_AFTER = 7_000L
/** For how long the app opens again where it was left. */
private const val PLACE_LASTS = 60 * 60_000L
/** Material's emphasized curve, for what the person's eye follows. */
private val EMPHASIZED = PathInterpolator(0.2f, 0f, 0f, 1f)

class MainActivity : ComponentActivity(), PageHost {
	private var stage by mutableStateOf<Stage>(Stage.Welcome)
	private var preference by mutableStateOf(Appearance.System)
	private val kept by lazy { getSharedPreferences("pi", MODE_PRIVATE) }
	private val network by lazy { getSystemService(ConnectivityManager::class.java) }
	private val saves by lazy { Saves(this) { name -> runOnUiThread { told(name) } } }

	private lateinit var holder: FrameLayout
	private var scale = 0
	private lateinit var cover: ComposeView
	private var page: PiPage? = null
	/** What is opened when it is tried again: a sign-in link that wasn't used yet keeps its secret, in memory only. */
	private var opening = ""
	private var place = "/"
	private var fresh = false
	private var insets: WindowInsetsCompat? = null
	private var keyboardMoves = false
	private var fold by mutableStateOf<Fold?>(null)

	private var filesDone: ValueCallback<Array<Uri>>? = null
	private val pickFiles = registerForActivityResult(StartActivityForResult()) { result ->
		val many = result.data?.clipData?.let { clip -> Array(clip.itemCount) { clip.getItemAt(it).uri } }
		filesDone?.onReceiveValue(many ?: WebChromeClient.FileChooserParams.parseResult(result.resultCode, result.data))
		filesDone = null
	}
	private var microphoneDone: ((Boolean) -> Unit)? = null
	private val askMicrophone = registerForActivityResult(RequestPermission()) { allowed ->
		microphoneDone?.invoke(allowed)
		microphoneDone = null
	}
	private var alertsDone: ((Boolean) -> Unit)? = null
	private val askAlerts = registerForActivityResult(RequestPermission()) { allowed ->
		alertsDone?.invoke(allowed)
		alertsDone = null
	}
	private val alerts by lazy { Alerts(this) }
	private val widgets by lazy { Widgets(this) }
	private val phone = PhoneDesk(this) { page?.phoneChanged() }
	private var cameraRefused by mutableStateOf(false)
	private val askCamera = registerForActivityResult(RequestPermission()) { allowed ->
		cameraRefused = !allowed
		if (allowed) happens(Event.Scan)
	}

	/** Pi's page opens from the phone's own copy and waits for its Pi quietly: only the time taken tells. */
	private val slow = Runnable { happens(if (isOnline()) Event.Slow else Event.Failed(hostOf(), Why.Offline)) }

	private val back = object : OnBackPressedCallback(false) {
		private var side = 1f

		override fun handleOnBackStarted(backEvent: BackEventCompat) {
			side = if (backEvent.swipeEdge == BackEventCompat.EDGE_LEFT) 1f else -1f
			if (stage == Stage.Showing) holder.animate().cancel()
		}

		// The page gives way under the finger, as the phone's own screens do.
		override fun handleOnBackProgressed(backEvent: BackEventCompat) {
			if (stage != Stage.Showing || !animates()) return
			val progress = EMPHASIZED.getInterpolation(backEvent.progress)
			holder.translationX = side * progress * 24 * resources.displayMetrics.density
			holder.scaleX = 1 - 0.05f * progress
			holder.scaleY = 1 - 0.05f * progress
		}

		override fun handleOnBackCancelled() = settle()

		override fun handleOnBackPressed() {
			if (stage is Stage.Scanning) return happens(Event.Back)
			page?.view?.goBack()
			settle()
		}

		private fun settle() {
			holder.animate().translationX(0f).scaleX(1f).scaleY(1f).setDuration(if (animates()) 260 else 0)
				.setInterpolator(EMPHASIZED).start()
		}
	}

	override fun onCreate(savedInstanceState: Bundle?) {
		val splash = installSplashScreen()
		super.onCreate(savedInstanceState)
		enableEdgeToEdge()
		window.isNavigationBarContrastEnforced = false
		preference = Appearance.entries.getOrElse(kept.getInt("appearance", 0)) { Appearance.System }

		holder = FrameLayout(this)
		scale = resources.configuration.densityDpi
		cover = ComposeView(this).apply { setContent { Cover(stage, fold, isDark(), cameraRefused, tailscaleHere(), ::act, ::hidden) } }
		setContentView(FrameLayout(this).apply { addView(holder); addView(cover) })
		paint()
		followInsets()
		followFold()
		onBackPressedDispatcher.addCallback(this, back)
		splash.setOnExitAnimationListener { shown ->
			// The logo goes on in the cover, where the splash had it.
			shown.view.animate().alpha(0f).setDuration(180).withEndAction(shown::remove).start()
		}
		network.registerDefaultNetworkCallback(returns)

		val origin = kept.getString("origin", null)
		when {
			!PiPage.works(this) -> stage = Stage.Away("", Why.OldWebView)
			origin == null -> Unit
			else -> {
				val lately = System.currentTimeMillis() - kept.getLong("left", 0) < PLACE_LASTS
				val pressed = if (savedInstanceState == null) placeIn(intent) else null
				val at = pressed ?: if (savedInstanceState != null || lately) kept.getString("place", "/") else "/"
				open(Address(origin, origin + at))
			}
		}
	}

	/** A notification was pressed while the app was there. */
	override fun onNewIntent(intent: Intent) {
		super.onNewIntent(intent)
		val path = placeIn(intent) ?: return
		val here = page ?: return
		if (stage == Stage.Showing) here.go(path) else open(Address(here.origin, here.origin + path))
	}

	private fun placeIn(intent: Intent): String? = intent.getStringExtra(PATH)?.takeIf(::isPlace)

	override fun onResume() {
		super.onResume()
		phone.opened()
	}

	override fun onPause() {
		phone.left()
		super.onPause()
	}

	override fun onStop() {
		super.onStop()
		kept.edit { putString("place", place).putLong("left", System.currentTimeMillis()) }
		// What was answered or changed here shows on the Home Screen the person goes back to.
		if (stage == Stage.Showing) widgets.refreshAll()
	}

	override fun onDestroy() {
		network.unregisterNetworkCallback(returns)
		cover.removeCallbacks(slow)
		page?.close()
		super.onDestroy()
	}

	override fun onConfigurationChanged(newConfig: Configuration) {
		super.onConfigurationChanged(newConfig)
		paint()
		// Another screen of the phone's may have another scale: what the page was told is in its own pixels.
		page?.edgesChanged()
		page?.folded()
		if (newConfig.densityDpi != scale) page?.view?.let(::remeasure)
		scale = newConfig.densityDpi
	}

	/** A WebView measures its page again only when its own size changes, which a new scale alone doesn't do. */
	private fun remeasure(view: View) {
		view.updateLayoutParams<FrameLayout.LayoutParams> { bottomMargin = 1 }
		view.postDelayed({ view.updateLayoutParams<FrameLayout.LayoutParams> { bottomMargin = 0 } }, 100)
	}

	/** The one way the stage changes. */
	private fun happens(event: Event) {
		val was = stage
		stage = next(was, event)
		if (stage == was) return
		cover.removeCallbacks(slow)
		if (stage is Stage.Opening) cover.postDelayed(slow, SLOW_AFTER)
		if (stage != Stage.Showing) cover.isVisible = true
		if (stage == Stage.Showing) arrive()
		backMoved()
	}

	/** Pi's page comes up from under the cover as it leaves. */
	private fun arrive() {
		if (!animates()) return
		holder.scaleX = 0.96f
		holder.scaleY = 0.96f
		holder.alpha = 0f
		holder.animate().scaleX(1f).scaleY(1f).alpha(1f).setDuration(380).setInterpolator(EMPHASIZED).start()
	}

	/** The cover has left: nothing of it takes touches or is drawn. */
	private fun hidden() {
		if (stage == Stage.Showing) cover.isVisible = false
	}

	private fun act(act: Act) {
		when (act) {
			Act.Scan -> if (checkSelfPermission(CAMERA) == PERMISSION_GRANTED) happens(Event.Scan) else askCamera.launch(CAMERA)
			Act.Back -> happens(Event.Back)
			is Act.Open -> open(act.address)
			Act.Retry -> retry()
			Act.Forget -> {
				kept.edit { remove("origin").remove("place") }
				alerts.off()
				widgets.forget()
				phone.forget()
				drop()
				happens(Event.Forget)
			}
			Act.Tailscale -> openTailscale()
		}
	}

	private fun open(address: Address) {
		if (page?.origin != address.origin) {
			drop()
			page = PiPage(this, address.origin, this).also { holder.addView(it.view) }
		}
		opening = address.url
		fresh = true
		happens(Event.Open(address.host))
		page?.load(address.url)
	}

	private fun retry() {
		val here = page ?: return
		open(Address(here.origin, opening))
	}

	private fun drop() {
		page?.let {
			holder.removeView(it.view)
			it.close()
		}
		page = null
	}

	// What the page says.

	override fun ready() {
		val here = page ?: return
		kept.edit { putString("origin", here.origin) }
		// Used now: only the Pi's address is opened again.
		if ("/_pi-roam/" in opening) opening = here.origin + "/"
		if (fresh) here.view.clearHistory()
		fresh = false
		happens(Event.Ready)
	}

	override fun signedOut() = happens(Event.NoSignIn(hostOf()))

	override fun failed(why: Why) = happens(Event.Failed(hostOf(), if (why == Why.NoAnswer && !isOnline()) Why.Offline else why))

	override fun prefers(appearance: Appearance) {
		if (appearance == preference) return
		preference = appearance
		kept.edit { putInt("appearance", appearance.ordinal) }
		paint()
	}

	override fun route(key: String) {
		place = key
		opening = (page?.origin ?: return) + key
	}

	override fun alertsOn(key: String, done: (JSONObject) -> Unit) {
		val refused = JSONObject().put("refused", true)
		if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || checkSelfPermission(POST_NOTIFICATIONS) == PERMISSION_GRANTED)
			return alerts.on(key, done)
		val mayAsk = shouldShowRequestPermissionRationale(POST_NOTIFICATIONS)
		alertsDone = { allowed ->
			if (allowed) alerts.on(key, done)
			else {
				done(refused)
				// Refused for good some time ago: the phone asks no more, only its settings change that.
				if (!mayAsk && kept.getBoolean("alertsRefused", false))
					startActivity(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, packageName))
				kept.edit { putBoolean("alertsRefused", true) }
			}
		}
		askAlerts.launch(POST_NOTIFICATIONS)
	}

	override fun alertsOff() = alerts.off()

	override fun alertsSeen(at: String) = alerts.shows(at)

	override fun widgetsKey() = page?.let { widgets.keyFor(it.origin) }.orEmpty()

	override fun widgetsKeep(key: String) {
		page?.let { widgets.keep(it.origin, key) }
	}

	override fun widgetsPin(kind: String, space: String) = when (kind) {
		"inbox" -> widgets.pin(WidgetKind.Inbox, "")
		"usage" -> widgets.pin(WidgetKind.Usage, "")
		"space" -> widgets.pin(WidgetKind.Space, space)
		else -> Unit
	}

	override fun phone(what: String, given: JSONObject, done: (JSONObject) -> Unit) {
		page?.let { phone.ask(it.origin, what, given, done) }
	}

	override fun historyMoved() = backMoved()

	override fun gone() {
		val origin = page?.origin ?: return
		drop()
		open(Address(origin, origin + place))
	}

	override fun edges(): Edges {
		val density = resources.displayMetrics.density.toDouble()
		val bars = insets?.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
		val bottom = if (keyboard() > 0) 0 else bars?.bottom ?: 0
		return Edges(
			(bars?.top ?: 0) / density,
			(bars?.right ?: 0) / density,
			bottom / density,
			(bars?.left ?: 0) / density,
			holder.width / density,
		)
	}

	override fun fold(): String? = fold?.told(resources.displayMetrics.density)

	private fun followFold() {
		lifecycleScope.launch {
			repeatOnLifecycle(Lifecycle.State.STARTED) {
				WindowInfoTracker.getOrCreate(this@MainActivity).windowLayoutInfo(this@MainActivity).collect { info ->
					fold = foldIn(info.displayFeatures)
					page?.folded()
				}
			}
		}
	}

	override fun outside(uri: Uri) {
		try {
			when (uri.scheme?.lowercase()) {
				"http", "https" -> CustomTabsIntent.Builder().setShowTitle(true).build().launchUrl(this, uri)
				"mailto", "tel" -> startActivity(Intent(Intent.ACTION_VIEW, uri))
				// Another scheme could start any app with whatever a page wrote: none is.
				else -> Unit
			}
		} catch (_: ActivityNotFoundException) {
			// No app for it on this phone.
		}
	}

	override fun files(params: WebChromeClient.FileChooserParams, done: ValueCallback<Array<Uri>>) {
		filesDone?.onReceiveValue(null)
		filesDone = done
		val many = params.mode == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE
		try {
			pickFiles.launch(params.createIntent().putExtra(Intent.EXTRA_ALLOW_MULTIPLE, many))
		} catch (_: ActivityNotFoundException) {
			filesDone = null
			done.onReceiveValue(null)
		}
	}

	override fun microphone(done: (Boolean) -> Unit) {
		if (checkSelfPermission(RECORD_AUDIO) == PERMISSION_GRANTED) return done(true)
		microphoneDone?.invoke(false)
		microphoneDone = done
		askMicrophone.launch(RECORD_AUDIO)
	}

	override fun fetch(url: String, name: String) {
		Toast.makeText(this, getString(R.string.saving, fileName(name)), Toast.LENGTH_SHORT).show()
		saves.fetch(url, name)
	}

	override fun save(piece: JSONObject) = saves.piece(piece)

	private fun told(name: String?) {
		val words = if (name == null) getString(R.string.not_saved) else getString(R.string.saved, name)
		Toast.makeText(this, words, Toast.LENGTH_LONG).show()
	}

	// The phone around the page.

	private fun hostOf() = page?.origin?.toUri()?.host.orEmpty()

	private fun backMoved() {
		back.isEnabled = stage is Stage.Scanning || (stage == Stage.Showing && page?.view?.canGoBack() == true)
	}

	private fun keyboard() = insets?.getInsets(WindowInsetsCompat.Type.ime())?.bottom ?: 0

	/** The page ends above the keyboard, moving with it; the bars are told to the page, which keeps its content clear. */
	private fun followInsets() {
		fun lay(bottom: Int) {
			if (holder.paddingBottom != bottom) holder.setPadding(0, 0, 0, bottom)
		}
		ViewCompat.setOnApplyWindowInsetsListener(holder) { _, now ->
			insets = now
			if (!keyboardMoves) lay(keyboard())
			page?.edgesChanged()
			WindowInsetsCompat.CONSUMED
		}
		val moves = object : WindowInsetsAnimationCompat.Callback(DISPATCH_MODE_STOP) {
			override fun onPrepare(animation: WindowInsetsAnimationCompat) {
				if (animation.typeMask and WindowInsetsCompat.Type.ime() != 0) keyboardMoves = true
			}

			override fun onProgress(now: WindowInsetsCompat, running: MutableList<WindowInsetsAnimationCompat>): WindowInsetsCompat {
				if (keyboardMoves) lay(now.getInsets(WindowInsetsCompat.Type.ime()).bottom)
				return now
			}

			override fun onEnd(animation: WindowInsetsAnimationCompat) {
				if (animation.typeMask and WindowInsetsCompat.Type.ime() == 0) return
				keyboardMoves = false
				lay(keyboard())
			}
		}
		ViewCompat.setWindowInsetsAnimationCallback(holder, moves)
		holder.addOnLayoutChangeListener { _, left, _, right, _, wasLeft, _, wasRight, _ ->
			if (right - left != wasRight - wasLeft) page?.edgesChanged()
		}
	}

	private fun isDark(): Boolean = when (preference) {
		Appearance.Light -> false
		Appearance.Dark -> true
		Appearance.System -> resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES
	}

	/** The window behind the page, and the bars' icons, in Pi's light or dark. */
	private fun paint() {
		val dark = isDark()
		window.decorView.setBackgroundColor(canvasOf(dark))
		WindowCompat.getInsetsController(window, window.decorView).apply {
			isAppearanceLightStatusBars = !dark
			isAppearanceLightNavigationBars = !dark
		}
	}

	private fun animates() = android.animation.ValueAnimator.areAnimatorsEnabled()

	private fun isOnline(): Boolean = network.getNetworkCapabilities(network.activeNetwork)
		?.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) == true

	/** A network came back, or Tailscale was turned on: what couldn't be reached is tried again by itself. */
	private val returns = object : ConnectivityManager.NetworkCallback() {
		override fun onAvailable(network: Network) {
			runOnUiThread {
				val away = stage as? Stage.Away
				if (away?.why == Why.Offline || away?.why == Why.NoAnswer) retry()
			}
		}
	}

	private fun tailscaleHere() = packageManager.getLaunchIntentForPackage(TAILSCALE) != null

	private fun openTailscale() {
		val here = packageManager.getLaunchIntentForPackage(TAILSCALE)
		try {
			startActivity(here ?: Intent(Intent.ACTION_VIEW, "market://details?id=$TAILSCALE".toUri()))
		} catch (_: ActivityNotFoundException) {
			outside("https://tailscale.com/download/android".toUri())
		}
	}
}

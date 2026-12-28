// What a person scans, pastes or types, read as a Pi's address: https anywhere (a tailnet's, a relay's), http only on
// this device itself. A sign-in link keeps its secret, which is used once and never stored.

package dev.pipocket

import java.net.URI

data class Address(
	/** What the app keeps. */
	val origin: String,
	/** What it opens now. */
	val url: String,
) {
	val host: String get() = URI(origin).host
}

private val LOOPBACK = setOf("localhost", "127.0.0.1")
private const val SIGN_IN = "/_pi-roam/sign-in/"

fun addressOf(text: String): Address? {
	val typed = text.trim()
	if (typed.isEmpty() || typed.length > 4096 || typed.any { it.isWhitespace() }) return null
	val whole = when {
		"://" in typed -> typed
		LOOPBACK.any { typed == it || typed.startsWith("$it:") || typed.startsWith("$it/") } -> "http://$typed"
		else -> "https://$typed"
	}
	val uri = runCatching { URI(whole) }.getOrNull() ?: return null
	val host = uri.host?.lowercase() ?: return null
	val scheme = uri.scheme.lowercase()
	if (uri.rawUserInfo != null) return null
	if (scheme != "https" && !(scheme == "http" && host in LOOPBACK)) return null
	// A bare word is no address: only what a name on a network looks like.
	if (host !in LOOPBACK && '.' !in host) return null
	val port = if (uri.port == -1 || (scheme == "https" && uri.port == 443)) "" else ":${uri.port}"
	val origin = "$scheme://$host$port"
	val path = uri.rawPath ?: ""
	val link = path.startsWith(SIGN_IN) && uri.rawFragment != null
	return Address(origin, if (link) "$origin$path#${uri.rawFragment}" else "$origin/")
}

/** Whether `url` is a page of the Pi at `origin`. */
fun isOf(origin: String, url: String): Boolean = url == origin || url.startsWith("$origin/")

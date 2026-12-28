// The app's side of Pi Roam's host bridge (its `host-bridge/spec`): the page says when it is there, painted, or without
// a sign-in; the app says what its bars and the phone's corners take.

package dev.pipocket

import org.json.JSONArray
import org.json.JSONObject

/** What the page keeps clear of, in its own pixels. */
data class Edges(val top: Double, val right: Double, val bottom: Double, val left: Double, val width: Double)

enum class Appearance { System, Light, Dark }

sealed interface PageSays {
	data class Hello(val appearance: Appearance) : PageSays
	data class Ready(val sequence: Long) : PageSays
	data class Prefers(val appearance: Appearance) : PageSays
	data class NoSignIn(val sequence: Long) : PageSays
	data class Route(val key: String) : PageSays
	data object Bye : PageSays
}

class Bridge {
	private var sequence = 0L
	/** The latest `hello`'s number: the page may be seen once it has painted that one. */
	private var asked = 0L
	/** The latest `hello` a page without a sign-in answered: it paints and says `ready` too, with nothing to show. */
	private var empty = 0L

	fun hello(edges: Edges): JSONObject {
		sequence += 1
		asked = sequence
		return message("hello").put("sequence", sequence).put("values", values(edges))
			.put("capabilities", JSONArray(listOf("route", "signIn")))
	}

	fun changed(edges: Edges): JSONObject {
		sequence += 1
		return message("values").put("sequence", sequence).put("values", values(edges))
	}

	/** Whether `ready` with this number uncovers the page. */
	fun isReady(answer: Long): Boolean = isAnswered(answer) && empty != asked

	/** Whether `signedOut` with this number is about the page that is there. */
	fun isSignedOut(answer: Long): Boolean = isAnswered(answer).also { if (it) empty = asked }

	private fun isAnswered(answer: Long) = asked > 0 && answer >= asked

	private fun message(kind: String) = JSONObject().put("kind", kind).put("version", VERSION)

	private fun values(edges: Edges) = JSONObject()
		.put(
			"insets",
			JSONObject().put("top", edges.top).put("right", edges.right).put("bottom", edges.bottom).put("left", edges.left),
		)
		.put(
			"titlebarArea",
			JSONObject().put("x", edges.left).put("y", edges.top)
				.put("width", maxOf(0.0, edges.width - edges.left - edges.right)).put("height", 0),
		)
		.put("regions", JSONArray())

	companion object {
		const val VERSION = 1

		/** The page's message, if it is one this app follows. The page is another program: nothing in it is trusted. */
		fun read(said: JSONObject): PageSays? {
			if (said.optInt("version") != VERSION) return null
			return when (said.optString("kind")) {
				"hello" -> PageSays.Hello(appearanceOf(said.optString("appearance")))
				"ready" -> PageSays.Ready(said.optLong("sequence"))
				"appearance" -> PageSays.Prefers(appearanceOf(said.optString("preference")))
				"signedOut" -> PageSays.NoSignIn(said.optLong("sequence"))
				"route" -> said.optString("key").takeIf { it.startsWith("/") && !it.startsWith("//") }?.let(PageSays::Route)
				"bye" -> PageSays.Bye
				else -> null
			}
		}

		private fun appearanceOf(text: String) = when (text) {
			"light" -> Appearance.Light
			"dark" -> Appearance.Dark
			else -> Appearance.System
		}
	}
}

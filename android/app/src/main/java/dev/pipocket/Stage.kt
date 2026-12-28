// Where the app stands: one stage at a time, changed only by an event through `next`. Everything drawn natively follows
// the stage, so each change between two of them is one transition.

package dev.pipocket

enum class Why { Offline, NoAnswer, NotPi, Unsafe, OldWebView }

sealed interface Stage {
	/** No Pi chosen yet. */
	data object Welcome : Stage

	/** The camera looks for a code; `from`: where Back goes. */
	data class Scanning(val from: Stage) : Stage

	/** The page loads, covered until it has painted. */
	data class Opening(val host: String, val slow: Boolean = false) : Stage

	/** Pi itself. */
	data object Showing : Stage

	/** Pi answered and doesn't know this phone. */
	data class SignedOut(val host: String) : Stage

	data class Away(val host: String, val why: Why) : Stage
}

sealed interface Event {
	data object Scan : Event
	data object Back : Event
	data class Open(val host: String) : Event
	data object Slow : Event
	/** The page is painted and may be seen. */
	data object Ready : Event
	data class NoSignIn(val host: String) : Event
	data class Failed(val host: String, val why: Why) : Event
	data object Forget : Event
}

/** The stage after `event`; one that means nothing at `stage` changes nothing. */
fun next(stage: Stage, event: Event): Stage = when (event) {
	Event.Scan -> if (stage is Stage.Welcome || stage is Stage.SignedOut || stage is Stage.Away) Stage.Scanning(stage) else stage
	Event.Back -> if (stage is Stage.Scanning) stage.from else stage
	is Event.Open -> Stage.Opening(event.host)
	Event.Slow -> if (stage is Stage.Opening) stage.copy(slow = true) else stage
	Event.Ready -> if (stage is Stage.Opening || stage is Stage.SignedOut || stage is Stage.Away) Stage.Showing else stage
	// Also from the page itself: a sign-in ended elsewhere.
	is Event.NoSignIn -> if (stage is Stage.Opening || stage is Stage.Showing) Stage.SignedOut(event.host) else stage
	// A page that is up shows its own lost connection and gets it back; it isn't covered.
	is Event.Failed -> if (stage is Stage.Opening) Stage.Away(event.host, event.why) else stage
	Event.Forget -> Stage.Welcome
}

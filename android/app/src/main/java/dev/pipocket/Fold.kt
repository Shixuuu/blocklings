// The crease of a phone that folds, while it is held half open or has a hinge between two screens. Pi's page can't read
// it by itself in an app, so it is told.

package dev.pipocket

import androidx.window.layout.DisplayFeature
import androidx.window.layout.FoldingFeature

/** `upright`: the crease runs down the window, as a book's; else across it, the phone standing by itself. In pixels. */
data class Fold(val upright: Boolean, val start: Int, val end: Int) {
	/** The page's words for it (`fold/fold.ts`), in the page's own pixels. */
	fun told(density: Float): String =
		"{\"way\":\"${if (upright) "book" else "table"}\",\"start\":${start / density},\"end\":${end / density}}"
}

/** What parts the window now; a phone that lies open is one screen. */
fun foldIn(features: List<DisplayFeature>): Fold? {
	val crease = features.filterIsInstance<FoldingFeature>().firstOrNull { it.isSeparating } ?: return null
	val upright = crease.orientation == FoldingFeature.Orientation.VERTICAL
	return if (upright) Fold(true, crease.bounds.left, crease.bounds.right) else Fold(false, crease.bounds.top, crease.bounds.bottom)
}

/** Where the cover's logo and what to do under it stand, in a window of `width` by `height`. */
enum class Stand { Under, Beside }

/** Beside each other where the window is too low for one under the other. */
fun standOf(width: Int, height: Int, density: Float, fold: Fold?): Stand = when {
	fold != null -> if (fold.upright) Stand.Beside else Stand.Under
	width > height && height / density < 560 -> Stand.Beside
	else -> Stand.Under
}

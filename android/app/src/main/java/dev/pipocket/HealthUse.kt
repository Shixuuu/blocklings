// What Pi does with health data, in plain words: Android opens this from its own question and from Health Connect.

package dev.pipocket

import android.os.Bundle
import android.widget.ScrollView
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

class HealthUse : ComponentActivity() {
	override fun onCreate(savedInstanceState: Bundle?) {
		super.onCreate(savedInstanceState)
		enableEdgeToEdge()
		val side = (24 * resources.displayMetrics.density).toInt()
		val words = TextView(this).apply {
			setText(R.string.health_use)
			textSize = 17f
			setLineSpacing(0f, 1.25f)
		}
		val page = ScrollView(this).apply { addView(words) }
		ViewCompat.setOnApplyWindowInsetsListener(page) { view, insets ->
			val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
			view.setPadding(bars.left + side, bars.top + side, bars.right + side, bars.bottom + side)
			insets
		}
		setContentView(page)
	}
}

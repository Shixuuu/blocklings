// When the phone sends while Pi is closed: every quarter of an hour, which is as often as Android lets an app, a minute
// after a watch or a workout had news, and once there is a network again for what didn't get through.

package dev.pipocket

import android.content.Context
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import java.util.concurrent.TimeUnit

private const val ROUND = "phone-round"
private const val AGAIN = "phone-again"
private const val SOON = "phone-soon"
/** A workout's notification changes every second: one of them in this time is enough. */
private const val SOON_EVERY = 5 * 60_000L

/** Whether something that last happened at `last` may happen again at `now`. The clock may have been set back. */
fun isDue(last: Long, now: Long, every: Long): Boolean = now - last >= every || now < last

class PhoneWork(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
	override suspend fun doWork(): Result {
		val sent = PhoneLink(applicationContext).flush()
		val synced = Health.sync(applicationContext)
		return if (sent && synced) Result.success() else Result.retry()
	}

	companion object {
		private val ONLINE = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()
		@Volatile private var soonAt = 0L

		/** Starts or ends the rounds, as something is connected or nothing is. */
		fun follow(context: Context) {
			val link = PhoneLink(context)
			val works = WorkManager.getInstance(context)
			if (Part.entries.none(link::isOn)) {
				for (name in listOf(ROUND, AGAIN, SOON)) works.cancelUniqueWork(name)
				return
			}
			val round = PeriodicWorkRequestBuilder<PhoneWork>(15, TimeUnit.MINUTES).setConstraints(ONLINE).build()
			works.enqueueUniquePeriodicWork(ROUND, ExistingPeriodicWorkPolicy.KEEP, round)
		}

		/** Some of it didn't get through: tried again, less and less often. */
		fun sendLater(context: Context) {
			val again = OneTimeWorkRequestBuilder<PhoneWork>().setConstraints(ONLINE)
				.setInitialDelay(30, TimeUnit.SECONDS).setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS).build()
			WorkManager.getInstance(context).enqueueUniqueWork(AGAIN, ExistingWorkPolicy.KEEP, again)
		}

		/** A watch or a workout has news: Health Connect has it a little later. */
		fun healthSoon(context: Context) {
			val now = System.currentTimeMillis()
			if (!isDue(soonAt, now, SOON_EVERY) || !PhoneLink(context).isOn(Part.Health)) return
			soonAt = now
			val soon = OneTimeWorkRequestBuilder<PhoneWork>().setConstraints(ONLINE).setInitialDelay(1, TimeUnit.MINUTES).build()
			WorkManager.getInstance(context).enqueueUniqueWork(SOON, ExistingWorkPolicy.KEEP, soon)
		}
	}
}

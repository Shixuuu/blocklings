// Health Connect, read as Google's guide says to stay in step with it: a token for changes is taken first, then what is
// there already is read, then only what changed. What Pi has is remembered after Pi said so, and every record goes by
// Health Connect's own id, so a round cut short is done again without harm.

package dev.pipocket

import android.content.Context
import android.os.RemoteException
import androidx.core.content.edit
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.HealthConnectFeatures
import androidx.health.connect.client.changes.DeletionChange
import androidx.health.connect.client.changes.UpsertionChange
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.ActiveCaloriesBurnedRecord
import androidx.health.connect.client.records.DistanceRecord
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.HeartRateRecord
import androidx.health.connect.client.records.HeartRateVariabilityRmssdRecord
import androidx.health.connect.client.records.OxygenSaturationRecord
import androidx.health.connect.client.records.Record
import androidx.health.connect.client.records.RespiratoryRateRecord
import androidx.health.connect.client.records.RestingHeartRateRecord
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.records.TotalCaloriesBurnedRecord
import androidx.health.connect.client.records.Vo2MaxRecord
import androidx.health.connect.client.records.WeightRecord
import androidx.health.connect.client.request.AggregateGroupByPeriodRequest
import androidx.health.connect.client.request.ChangesTokenRequest
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.time.Duration
import java.time.Instant
import java.time.LocalDateTime
import java.time.Period
import java.time.ZoneId
import kotlin.math.roundToLong
import kotlin.reflect.KClass

private const val HOUR = 3_600_000L
private const val DAY = 24 * HOUR
/** How far back Health Connect lets an app read that was just allowed to. */
private const val REACHES = 30 * DAY

/** Sent one by one, by Pi's names for them (`METRICS` in the plugin's `phone/contract.ts`). */
private val RECORDS: Map<String, KClass<out Record>> = mapOf(
	"sleep" to SleepSessionRecord::class,
	"exercise" to ExerciseSessionRecord::class,
	"heart_rate" to HeartRateRecord::class,
	"resting_heart_rate" to RestingHeartRateRecord::class,
	"heart_rate_variability" to HeartRateVariabilityRmssdRecord::class,
	"blood_oxygen" to OxygenSaturationRecord::class,
	"breathing_rate" to RespiratoryRateRecord::class,
	"vo2_max" to Vo2MaxRecord::class,
	"weight" to WeightRecord::class,
)

/** Sent as each day's total alone, which Health Connect adds up without counting a phone and a watch twice. */
private val TOTALS: Map<String, KClass<out Record>> = mapOf(
	"steps" to StepsRecord::class,
	"distance_m" to DistanceRecord::class,
	"active_kcal" to ActiveCaloriesBurnedRecord::class,
	"total_kcal" to TotalCaloriesBurnedRecord::class,
)

enum class There { Ready, Old, None }

object Health {
	/** What the person is asked to allow. */
	val READS: Set<String> = (RECORDS.values + TOTALS.values).map { HealthPermission.getReadPermission(it) }.toSet()
	const val CLOSED = HealthPermission.PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND

	/** Whether Pi is on the screen: without `CLOSED` it may read only then. */
	@Volatile var isOpen = false

	private val syncing = Mutex()

	private fun keptIn(context: Context) = context.getSharedPreferences("health", Context.MODE_PRIVATE)

	fun forget(context: Context) = keptIn(context).edit { clear() }

	fun syncedAt(context: Context): Long = keptIn(context).getLong("syncedAt", 0)

	fun there(context: Context): There = when (HealthConnectClient.getSdkStatus(context)) {
		HealthConnectClient.SDK_AVAILABLE -> There.Ready
		HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED -> There.Old
		else -> There.None
	}

	/** Whether this phone can let an app read while it is closed. */
	fun canWhileClosed(context: Context): Boolean = there(context) == There.Ready &&
		HealthConnectClient.getOrCreate(context).features
			.getFeatureStatus(HealthConnectFeatures.FEATURE_READ_HEALTH_DATA_IN_BACKGROUND) == HealthConnectFeatures.FEATURE_STATUS_AVAILABLE

	suspend fun granted(context: Context): Set<String> = if (there(context) != There.Ready) emptySet() else
		runCatching { HealthConnectClient.getOrCreate(context).permissionController.getGrantedPermissions() }.getOrDefault(emptySet())

	/** Brings Pi up to date; `false`: something is left for another try. */
	suspend fun sync(context: Context): Boolean = syncing.withLock {
		val link = PhoneLink(context)
		if (!link.isOn(Part.Health) || there(context) != There.Ready) return true
		val granted = granted(context)
		if (!isOpen && CLOSED !in granted) return true
		fun allowed(all: Map<String, KClass<out Record>>) = all.filterValues { HealthPermission.getReadPermission(it) in granted }
		val round = Round(HealthConnectClient.getOrCreate(context), link, keptIn(context), allowed(RECORDS), allowed(TOTALS))
		try {
			when (round.run()) {
				Sent.Done -> {
					keptIn(context).edit { putLong("syncedAt", System.currentTimeMillis()) }
					true
				}
				Sent.Later -> false
				Sent.Refused -> {
					// The same words would be refused again: it stands there for the person, and the next round tries anew.
					link.trouble(Part.Health, context.getString(R.string.phone_not_synced))
					true
				}
				Sent.Stopped -> true
			}
		} catch (cancelled: CancellationException) {
			throw cancelled
		} catch (_: SecurityException) {
			// Pi was left in the middle of it, or Android took its OK back: the next round sees what is allowed then.
			true
		} catch (_: IOException) {
			false
		} catch (_: RemoteException) {
			false
		} catch (_: IllegalStateException) {
			// Health Connect is busy, or was asked too often.
			false
		}
	}
}

/** One round of bringing Pi up to date. */
private class Round(
	private val client: HealthConnectClient,
	private val link: PhoneLink,
	private val kept: android.content.SharedPreferences,
	private val records: Map<String, KClass<out Record>>,
	private val totals: Map<String, KClass<out Record>>,
) {
	private val names = records.entries.associate { (name, type) -> type to name }

	/** The start of the first day whose totals Pi doesn't have right; `0`: none. */
	private var stale: Long
		get() = kept.getLong("stale", 0)
		set(at) = kept.edit { putLong("stale", at) }

	suspend fun run(): Sent {
		if (records.isEmpty() && totals.isEmpty()) return Sent.Done
		// Twice at most: a token that ran out is taken anew, and all read again.
		repeat(2) {
			begin()
			var sent = fill(once = true)
			if (sent == Sent.Done) sent = sendTotals()
			if (sent == Sent.Done) sent = fill(once = false)
			if (sent != Sent.Done) return sent
			sent = follow() ?: return@repeat
			return if (sent == Sent.Done) sendTotals() else sent
		}
		return Sent.Later
	}

	/** Takes a token before anything is read: what is written from now on comes as a change. */
	private suspend fun begin() {
		val types = (records.keys + totals.keys).sorted().joinToString(",")
		if (kept.contains("token") && kept.getString("types", null) == types) return
		val token = client.getChangesToken(ChangesTokenRequest((records.values + totals.values).toSet()))
		val now = System.currentTimeMillis()
		kept.edit {
			putString("token", token).putString("types", types)
			putLong("filled", now).putLong("from", now - REACHES).putLong("stale", now - REACHES)
		}
	}

	/** Reads what was there before the token, the newest first: two days at once, then five by five. */
	private suspend fun fill(once: Boolean): Sent {
		val from = kept.getLong("from", 0)
		var to = kept.getLong("filled", 0)
		if (once && to - from < REACHES) return Sent.Done
		while (to > from) {
			val start = maxOf(from, to - if (to - from >= REACHES) 2 * DAY else 5 * DAY)
			val rows = records.flatMap { (name, type) -> read(type, start, to).mapNotNull { rowOf(name, it) } }
			val anew = JSONObject().put("from", start).put("to", to).put("metrics", JSONArray(records.keys))
			val sent = sendRows(rows, anew)
			if (sent != Sent.Done) return sent
			kept.edit { putLong("filled", start) }
			to = start
			if (once) break
		}
		return Sent.Done
	}

	/** Every record of `type` that begins from `from` until `to`. A broken one fails all it is read with: it is passed over. */
	private suspend fun <T : Record> read(type: KClass<T>, from: Long, to: Long): List<T> = try {
		buildList {
			var page: String? = null
			do {
				val range = TimeRangeFilter.between(Instant.ofEpochMilli(from), Instant.ofEpochMilli(to))
				val answer = client.readRecords(ReadRecordsRequest(type, range, pageSize = 1000, pageToken = page))
				addAll(answer.records)
				page = answer.pageToken?.takeIf(String::isNotEmpty)
			} while (page != null)
		}
	} catch (_: IllegalArgumentException) {
		val middle = (from + to) / 2
		if (to - from <= HOUR) emptyList() else read(type, from, middle) + read(type, middle, to)
	}

	/** Sends what changed since the token; `null`: the token is no good any more, and all begins anew. */
	private suspend fun follow(): Sent? {
		while (true) {
			val page = try {
				client.getChanges(kept.getString("token", null)!!)
			} catch (_: IllegalArgumentException) {
				kept.edit { remove("token") }
				return null
			}
			if (page.changesTokenExpired) {
				kept.edit { remove("token") }
				return null
			}
			// Only how a record ended up counts: it may have been changed and deleted in turn.
			val last = LinkedHashMap<String, Record?>()
			for (change in page.changes) when (change) {
				is UpsertionChange -> last[change.record.metadata.id] = change.record
				is DeletionChange -> last[change.recordId] = null
			}
			val now = System.currentTimeMillis()
			// A deleted record doesn't say what day it was of.
			val since = last.values.minOfOrNull { if (it == null) now - REACHES else if (it::class in names) now else beganAt(it) }
			if (since != null && totals.isNotEmpty() && since < now) {
				val from = maxOf(since, now - REACHES)
				stale = if (stale == 0L) from else minOf(stale, from)
			}
			val gone = last.filterValues { it == null }.keys.toList()
			for (ids in gone.chunked(ROWS_AT_ONCE)) {
				val sent = link.send(Part.Health, bodyOf().put("gone", JSONArray(ids)))
				if (sent == Sent.Later || sent == Sent.Stopped) return sent
			}
			val sent = sendRows(last.values.filterNotNull().mapNotNull { record -> names[record::class]?.let { rowOf(it, record) } })
			if (sent != Sent.Done) return sent
			kept.edit { putString("token", page.nextChangesToken) }
			if (!page.hasMore) return Sent.Done
		}
	}

	/** `anew`: the stretch these are all there is of; what Pi has of it goes with the first of them. */
	private suspend fun sendRows(rows: List<JSONObject>, anew: JSONObject? = null): Sent {
		if (anew != null) {
			val sent = link.send(Part.Health, bodyOf().put("anew", anew))
			if (sent != Sent.Done) return sent
		}
		return sendAll(rows, { it.toString().toByteArray().size }) { link.send(Part.Health, bodyOf().put("records", JSONArray(it))) }
	}

	/** Sends the totals of the days since `stale`. */
	private suspend fun sendTotals(): Sent {
		if (totals.isEmpty() || stale == 0L) return Sent.Done
		val was = stale
		val first = Instant.ofEpochMilli(was).atZone(ZoneId.systemDefault()).toLocalDate()
		val now = LocalDateTime.now()
		val metrics = buildSet {
			if ("steps" in totals) add(StepsRecord.COUNT_TOTAL)
			if ("distance_m" in totals) add(DistanceRecord.DISTANCE_TOTAL)
			if ("active_kcal" in totals) add(ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL)
			if ("total_kcal" in totals) add(TotalCaloriesBurnedRecord.ENERGY_TOTAL)
		}
		val range = TimeRangeFilter.between(first.atStartOfDay(), now)
		val byDay = client.aggregateGroupByPeriod(AggregateGroupByPeriodRequest(metrics, range, Period.ofDays(1)))
			.associateBy { it.startTime.toLocalDate() }
		val rows = generateSequence(first) { it.plusDays(1) }.takeWhile { !it.isAfter(now.toLocalDate()) }.flatMap { day ->
			val sum = byDay[day]?.result
			totals.keys.map { name ->
				val value = when (name) {
					"steps" -> sum?.get(StepsRecord.COUNT_TOTAL)?.toDouble()
					"distance_m" -> sum?.get(DistanceRecord.DISTANCE_TOTAL)?.inMeters
					"active_kcal" -> sum?.get(ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL)?.inKilocalories
					else -> sum?.get(TotalCaloriesBurnedRecord.ENERGY_TOTAL)?.inKilocalories
				}
				// None: Pi drops what it had of that day.
				JSONObject().put("day", "$day").put("metric", name).put("value", rounded(value ?: 0.0))
			}
		}.toList()
		val sent = link.send(Part.Health, bodyOf().put("days", JSONArray(rows)))
		if (sent == Sent.Done && stale == was) stale = 0
		return sent
	}
}

private fun bodyOf() = JSONObject().put("records", JSONArray()).put("gone", JSONArray()).put("days", JSONArray())

fun rounded(value: Double): Double = (value * 100).roundToLong() / 100.0

/** When a record of what only totals are sent of began. */
private fun beganAt(record: Record): Long = when (record) {
	is StepsRecord -> record.startTime
	is DistanceRecord -> record.startTime
	is ActiveCaloriesBurnedRecord -> record.startTime
	is TotalCaloriesBurnedRecord -> record.startTime
	else -> Instant.now()
}.toEpochMilli()

/** A record as Pi keeps it; `null`: there is nothing in it. */
fun rowOf(metric: String, record: Record): JSONObject? {
	fun row(start: Instant, end: Instant, values: Map<String, Double>, title: String = "") = JSONObject()
		.put("id", record.metadata.id).put("metric", metric)
		.put("start", start.toEpochMilli()).put("end", end.toEpochMilli())
		.put("source", record.metadata.dataOrigin.packageName.take(200)).put("title", title.take(500))
		.put("values", JSONObject(values.mapValues { rounded(it.value) }))
	return when (record) {
		is SleepSessionRecord -> {
			val stages = record.stages.groupBy { stageOf(it.stage) }
				.mapValues { (_, all) -> all.sumOf { minutes(it.startTime, it.endTime) } }
			row(record.startTime, record.endTime, mapOf("minutes" to minutes(record.startTime, record.endTime)) + stages, record.title.orEmpty())
		}
		is ExerciseSessionRecord -> row(
			record.startTime, record.endTime, mapOf("minutes" to minutes(record.startTime, record.endTime)),
			listOf(exerciseOf(record.exerciseType), record.title.orEmpty()).filter(String::isNotBlank).joinToString(": "),
		)
		is HeartRateRecord -> {
			val beats = record.samples.map { it.beatsPerMinute.toDouble() }
			if (beats.isEmpty()) null else row(
				record.startTime, record.endTime,
				mapOf("bpm" to beats.average(), "bpm_least" to beats.min(), "bpm_most" to beats.max(), "samples" to beats.size.toDouble()),
			)
		}
		is RestingHeartRateRecord -> row(record.time, record.time, mapOf("bpm" to record.beatsPerMinute.toDouble()))
		is HeartRateVariabilityRmssdRecord -> row(record.time, record.time, mapOf("rmssd_ms" to record.heartRateVariabilityMillis))
		is OxygenSaturationRecord -> row(record.time, record.time, mapOf("percent" to record.percentage.value))
		is RespiratoryRateRecord -> row(record.time, record.time, mapOf("per_minute" to record.rate))
		is Vo2MaxRecord -> row(record.time, record.time, mapOf("ml_per_kg_min" to record.vo2MillilitersPerMinuteKilogram))
		is WeightRecord -> row(record.time, record.time, mapOf("kg" to record.weight.inKilograms))
		else -> null
	}
}

private fun minutes(from: Instant, to: Instant): Double = Duration.between(from, to).toMillis() / 60_000.0

private fun stageOf(stage: Int): String = when (stage) {
	SleepSessionRecord.STAGE_TYPE_DEEP -> "deep_minutes"
	SleepSessionRecord.STAGE_TYPE_LIGHT -> "light_minutes"
	SleepSessionRecord.STAGE_TYPE_REM -> "rem_minutes"
	SleepSessionRecord.STAGE_TYPE_AWAKE, SleepSessionRecord.STAGE_TYPE_AWAKE_IN_BED, SleepSessionRecord.STAGE_TYPE_OUT_OF_BED -> "awake_minutes"
	else -> "asleep_minutes"
}

private fun exerciseOf(type: Int): String = when (type) {
	ExerciseSessionRecord.EXERCISE_TYPE_WALKING -> "Walking"
	ExerciseSessionRecord.EXERCISE_TYPE_RUNNING -> "Running"
	ExerciseSessionRecord.EXERCISE_TYPE_RUNNING_TREADMILL -> "Treadmill"
	ExerciseSessionRecord.EXERCISE_TYPE_BIKING -> "Cycling"
	ExerciseSessionRecord.EXERCISE_TYPE_BIKING_STATIONARY -> "Indoor cycling"
	ExerciseSessionRecord.EXERCISE_TYPE_HIKING -> "Hiking"
	ExerciseSessionRecord.EXERCISE_TYPE_SWIMMING_POOL, ExerciseSessionRecord.EXERCISE_TYPE_SWIMMING_OPEN_WATER -> "Swimming"
	ExerciseSessionRecord.EXERCISE_TYPE_STRENGTH_TRAINING, ExerciseSessionRecord.EXERCISE_TYPE_WEIGHTLIFTING -> "Strength"
	ExerciseSessionRecord.EXERCISE_TYPE_HIGH_INTENSITY_INTERVAL_TRAINING -> "Intervals"
	ExerciseSessionRecord.EXERCISE_TYPE_CALISTHENICS -> "Calisthenics"
	ExerciseSessionRecord.EXERCISE_TYPE_YOGA -> "Yoga"
	ExerciseSessionRecord.EXERCISE_TYPE_PILATES -> "Pilates"
	ExerciseSessionRecord.EXERCISE_TYPE_ELLIPTICAL -> "Elliptical"
	ExerciseSessionRecord.EXERCISE_TYPE_ROWING, ExerciseSessionRecord.EXERCISE_TYPE_ROWING_MACHINE -> "Rowing"
	ExerciseSessionRecord.EXERCISE_TYPE_BADMINTON -> "Badminton"
	ExerciseSessionRecord.EXERCISE_TYPE_BASKETBALL -> "Basketball"
	ExerciseSessionRecord.EXERCISE_TYPE_SOCCER -> "Football"
	ExerciseSessionRecord.EXERCISE_TYPE_TENNIS -> "Tennis"
	ExerciseSessionRecord.EXERCISE_TYPE_DANCING -> "Dancing"
	ExerciseSessionRecord.EXERCISE_TYPE_STAIR_CLIMBING -> "Stairs"
	else -> "Workout"
}

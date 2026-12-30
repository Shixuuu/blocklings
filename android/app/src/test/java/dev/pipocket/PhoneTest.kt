package dev.pipocket

import androidx.health.connect.client.records.HeartRateRecord
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.records.WeightRecord
import androidx.health.connect.client.records.metadata.Metadata
import androidx.health.connect.client.units.Mass
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import java.time.ZoneOffset

class PhoneTest {
	private val chat = Notice("com.whatsapp", "Mei", "See you at seven")

	@Test fun `sends only the apps that were picked, or all but those`() {
		assertFalse("none at first", isPicked("com.whatsapp", all = false, picked = emptySet()))
		assertTrue(isPicked("com.whatsapp", all = false, picked = setOf("com.whatsapp")))
		assertTrue(isPicked("com.whatsapp", all = true, picked = emptySet()))
		assertFalse(isPicked("com.whatsapp", all = true, picked = setOf("com.whatsapp")))
	}

	@Test fun `drops what passes, sums up or says nothing`() {
		assertTrue(isWorth(chat))
		assertFalse(isWorth(chat.copy(goesOn = true)))
		assertFalse(isWorth(chat.copy(sumsUp = true)))
		assertFalse(isWorth(chat.copy(category = "progress")))
		assertFalse(isWorth(chat.copy(title = " ", text = "")))
		assertFalse(isWorth(chat.copy(title = "DBS", text = "Your OTP is 482913")))
	}

	@Test fun `knows a one-time code in the words banks and apps use`() {
		for (text in listOf(
			"Your OTP is 482913. Do not share it.", "<#> 4821 is your Grab verification code", "G-482913 is your Google code",
			"Use 482-913 to sign in", "WhatsApp code 482 913", "Your login code: 48291", "验证码 482913，5分钟内有效",
			"Singpass: enter 482913 to verify", "Your one-time password is AB12CD", "Security code\n0042",
		)) assertTrue(text, holdsCode(text))
	}

	@Test fun `lets what only looks a little like one through`() {
		for (text in listOf(
			"See you at seven", "You spent $1250.40 at FairPrice", "Lunch at 1230?", "Your parcel 48291377 arrives today",
			"Can you review my code later?", "Password changed", "Bus 1234 is late",
		)) assertFalse(text, holdsCode(text))
	}

	@Test fun `asks for health after a watch's or a workout's notification alone`() {
		assertTrue(isFitness("com.fitbit.FitbitMobile", null))
		assertTrue(isFitness("com.other.runner", "workout"))
		assertFalse(isFitness("com.whatsapp", "msg"))
	}

	@Test fun `does so once in a while, also when the clock was set back`() {
		assertTrue(isDue(0, 1_000_000, 300_000))
		assertFalse(isDue(1_000_000, 1_100_000, 300_000))
		assertTrue(isDue(1_000_000, 1_300_000, 300_000))
		assertTrue(isDue(1_000_000, 500_000, 300_000))
	}

	@Test fun `gives the same notification the same id, and other words another`() {
		assertEquals(idOf("k", 1, "a"), idOf("k", 1, "a"))
		assertNotEquals(idOf("k", 1, "a"), idOf("k", 1, "b"))
		assertNotEquals(idOf("k", 1, "a"), idOf("k", 2, "a"))
	}

	@Test fun `sends no more at once than Pi takes`() {
		assertEquals(emptyList<List<Int>>(), batchesOf(emptyList<Int>()) { it })
		assertEquals(listOf(200, 200, 50), batchesOf(List(450) { 1 }) { it }.map { it.size })
		assertEquals(listOf(listOf(60, 30), listOf(50), listOf(500), listOf(1)), batchesOf(listOf(60, 30, 50, 500, 1), bytes = 100) { it })
	}

	@Test fun `tries again only what is worth it`() {
		assertEquals(Sent.Done, sentOf(200))
		for (status in listOf(401, 409)) assertEquals(Sent.Stopped, sentOf(status))
		for (status in listOf(408, 429, 500, 502, 503)) assertEquals(Sent.Later, sentOf(status))
		for (status in listOf(400, 404, 413)) assertEquals(Sent.Refused, sentOf(status))
	}

	@Test fun `passes over the one row Pi won't have, and stops where Pi can't be reached`() = runBlocking {
		val got = mutableListOf<Int>()
		val sent = sendAll((1..9).toList(), { 1 }) { rows ->
			if (5 in rows) Sent.Refused else Sent.Done.also { got += rows }
		}
		assertEquals(Sent.Done, sent)
		assertEquals(listOf(1, 2, 3, 4, 6, 7, 8, 9), got)
		assertEquals(Sent.Later, sendAll(listOf(1, 2), { 1 }) { Sent.Later })
	}

	private val night = Instant.parse("2026-12-29T15:00:00Z")
	private fun later(minutes: Long) = night.plusSeconds(minutes * 60)

	@Test fun `says a night in minutes of each stage`() {
		val stages = listOf(
			SleepSessionRecord.Stage(night, later(60), SleepSessionRecord.STAGE_TYPE_LIGHT),
			SleepSessionRecord.Stage(later(60), later(90), SleepSessionRecord.STAGE_TYPE_DEEP),
			SleepSessionRecord.Stage(later(90), later(120), SleepSessionRecord.STAGE_TYPE_LIGHT),
		)
		val sleep = SleepSessionRecord(night, ZoneOffset.UTC, later(120), ZoneOffset.UTC, Metadata.manualEntryWithId("s1"), "Night", null, stages)
		val row = rowOf("sleep", sleep)!!
		assertEquals("s1", row.getString("id"))
		assertEquals(night.toEpochMilli(), row.getLong("start"))
		assertEquals("Night", row.getString("title"))
		val values = row.getJSONObject("values")
		assertEquals(listOf(120.0, 90.0, 30.0), listOf("minutes", "light_minutes", "deep_minutes").map(values::getDouble))
	}

	@Test fun `says a heart rate by its least, mean and most, and nothing without a beat`() {
		fun beats(vararg bpm: Long) = HeartRateRecord(
			night, ZoneOffset.UTC, later(5), ZoneOffset.UTC,
			bpm.mapIndexed { at, one -> HeartRateRecord.Sample(later(at.toLong()), one) }, Metadata.manualEntryWithId("h1"),
		)
		val values = rowOf("heart_rate", beats(60, 70, 81))!!.getJSONObject("values")
		assertEquals(listOf(70.33, 60.0, 81.0, 3.0), listOf("bpm", "bpm_least", "bpm_most", "samples").map(values::getDouble))
		assertNull(rowOf("heart_rate", beats()))
		val weight = WeightRecord(night, ZoneOffset.UTC, Mass.kilograms(64.256), Metadata.manualEntryWithId("w1"))
		assertEquals(64.26, rowOf("weight", weight)!!.getJSONObject("values").getDouble("kg"), 0.0)
	}
}

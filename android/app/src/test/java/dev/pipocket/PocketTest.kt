package dev.pipocket

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PocketTest {
	@Test fun `reads what a person scans or types`() {
		val link = "https://pi.tail12.ts.net/_pi-roam/sign-in/link/#person.secret"
		assertEquals(Address("https://pi.tail12.ts.net", link), addressOf(" $link\n"))
		assertEquals("https://pi.tail12.ts.net/", addressOf("pi.tail12.ts.net")?.url)
		assertEquals("https://pi.tail12.ts.net/", addressOf("https://pi.tail12.ts.net/w/1?x=2#y")?.url)
		assertEquals("https://pi.tail12.ts.net", addressOf("HTTPS://Pi.Tail12.ts.net:443/")?.origin)
		assertEquals("https://pi.tail12.ts.net:8443", addressOf("https://pi.tail12.ts.net:8443")?.origin)
		assertEquals("http://127.0.0.1:8799", addressOf("127.0.0.1:8799")?.origin)
	}

	@Test fun `refuses what isn't a safe address`() {
		for (text in listOf("", "hello", "http://pi.tail12.ts.net", "javascript:alert(1)", "file:///etc/passwd",
			"https://a@evil.com", "intent://x", "two words.com", "http://127.0.0.1.evil.com"))
			assertNull(text, addressOf(text))
	}

	@Test fun `knows its Pi's pages from others`() {
		assertTrue(isOf("https://pi.ts.net", "https://pi.ts.net/w/1"))
		assertFalse(isOf("https://pi.ts.net", "https://pi.ts.net.evil.com/"))
		assertFalse(isOf("https://pi.ts.net", "https://pi.ts.net@evil.com/"))
	}

	@Test fun `follows a notification only into Pi`() {
		for (path in listOf("/", "/-/bot/1?app=shixu.blocklings.bots", "/at/w/2")) assertTrue(path, isPlace(path))
		for (path in listOf(null, "", "//evil.com", "/\\evil.com", "https://evil.com", "/_pi-roam/sign-in/link/", "x"))
			assertFalse("$path", isPlace(path))
		assertTrue(isAt("/-/bot/1/memory?app=x", "/-/bot/1?app=x"))
		assertFalse(isAt("/-/bot/12", "/-/bot/1"))
		assertFalse("the start is about nothing told", isAt("/", "/"))
	}

	@Test fun `goes from stage to stage`() {
		val opening = next(Stage.Scanning(Stage.Welcome), Event.Open("pi"))
		assertEquals(Stage.Opening("pi"), opening)
		assertEquals(Stage.Showing, next(opening, Event.Ready))
		assertEquals(Stage.Away("pi", Why.NoAnswer), next(opening, Event.Failed("pi", Why.NoAnswer)))
		assertEquals("a page that is up isn't covered", Stage.Showing, next(Stage.Showing, Event.Failed("pi", Why.Offline)))
		assertEquals(Stage.SignedOut("pi"), next(Stage.Showing, Event.NoSignIn("pi")))
		assertEquals("a late slow word changes nothing", Stage.Showing, next(Stage.Showing, Event.Slow))
		val scanning = next(Stage.SignedOut("pi"), Event.Scan)
		assertEquals(Stage.SignedOut("pi"), next(scanning, Event.Back))
	}

	@Test fun `uncovers the page only for the latest hello`() {
		val bridge = Bridge()
		val edges = Edges(24.0, 0.0, 16.0, 0.0, 400.0)
		assertFalse(bridge.isReady(0))
		val first = bridge.hello(edges).getLong("sequence")
		val second = bridge.hello(edges)
		assertFalse(bridge.isReady(first))
		assertTrue(bridge.isReady(second.getLong("sequence")))
		bridge.changed(edges)
		assertTrue("a change of the edges covers nothing", bridge.isReady(second.getLong("sequence")))
		val area = second.getJSONObject("values").getJSONObject("titlebarArea")
		assertEquals(24.0, area.getDouble("y"), 0.0)
	}

	@Test fun `keeps a page without a sign-in covered, though it says it is ready`() {
		val bridge = Bridge()
		val first = bridge.hello(Edges(0.0, 0.0, 0.0, 0.0, 400.0)).getLong("sequence")
		assertTrue(bridge.isSignedOut(first))
		assertFalse(bridge.isReady(first))
		val signedIn = bridge.hello(Edges(0.0, 0.0, 0.0, 0.0, 400.0)).getLong("sequence")
		assertTrue(bridge.isReady(signedIn))
	}

	@Test fun `follows only the page's messages it knows`() {
		assertEquals(PageSays.Ready(3), Bridge.read(JSONObject("""{"kind":"ready","version":1,"sequence":3}""")))
		assertNull(Bridge.read(JSONObject("""{"kind":"ready","version":2,"sequence":3}""")))
		assertNull(Bridge.read(JSONObject("""{"kind":"route","version":1,"key":"//evil.com"}""")))
		assertNull(Bridge.read(JSONObject("{}")))
	}

	@Test fun `says where the phone is folded in the page's own pixels`() {
		val told = JSONObject(Fold(upright = false, start = 1200, end = 1230).told(3f))
		assertEquals("table", told.getString("way"))
		assertEquals(400.0, told.getDouble("start"), 0.0)
		assertEquals(410.0, told.getDouble("end"), 0.0)
		assertEquals("book", JSONObject(Fold(upright = true, start = 1000, end = 1000).told(2.75f)).getString("way"))
	}

	@Test fun `puts what to do beside the logo where a window is low or folded like a book`() {
		val book = Fold(upright = true, start = 1000, end = 1000)
		assertEquals(Stand.Under, standOf(1080, 2400, 3f, null))
		assertEquals(Stand.Beside, standOf(2400, 1080, 3f, null))
		assertEquals("an opened phone is high enough", Stand.Under, standOf(2208, 1840, 2.6f, null))
		assertEquals(Stand.Beside, standOf(2000, 2100, 2.6f, book))
		assertEquals(Stand.Under, standOf(2100, 2000, 2.6f, book.copy(upright = false)))
	}
}

class WidgetTest {
	private fun provider(name: String, vararg left: Int) = JSONObject().put("name", name).put(
		"limits",
		org.json.JSONArray(left.mapIndexed { at, it -> JSONObject().put("who", name).put("window", "$at").put("left", it).put("resetsAt", JSONObject.NULL) }),
	)

	@Test fun `shows every limit where there is room, else each provider's tightest first`() {
		val told = org.json.JSONArray(listOf(provider("Claude", 80, 20), provider("Google", 90, 95, 50), provider("Grok")))
		assertEquals(5, limitsFor(told, 5).size)
		assertEquals(listOf("Claude 1", "Google 2"), limitsFor(told, 2).map { "${it.who} ${it.window}" })
		assertEquals(listOf("Claude 0", "Claude 1", "Google 2"), limitsFor(told, 3).map { "${it.who} ${it.window}" })
		assertEquals(emptyList<Limit>(), limitsFor(org.json.JSONArray(), 3))
	}
}

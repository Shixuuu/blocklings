// The worker a browser or an iPhone wakes when Pi sends something. It shows it, and opens Pi where it leads. It also
// keeps the Home Screen app's first page, so that starts without a connection as the rest of Pi does.

const AT = "/x/shixu.blocklings/";
const PAGE = `${AT}phone`;
const CACHE = "blocklings-phone";
const PATIENCE = 2000;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

const badge = async () => {
	const { length } = await self.registration.getNotifications();
	await (length === 0 ? navigator.clearAppBadge?.() : navigator.setAppBadge?.(length));
};

const show = async (message) => {
	// Every message shows: a phone stops bringing them to one that keeps some to itself.
	const { title = "Pi", body = "", tag = "pi", path = "/", face, urgent = false } = message ?? {};
	await self.registration.showNotification(title, {
		body,
		tag,
		renotify: true,
		requireInteraction: urgent,
		icon: face ? `${AT}face/${face.name}.png` : "/icons/icon-192.png",
		data: { path },
	});
	await badge();
};

self.addEventListener("push", (event) => {
	let message;
	try {
		message = event.data?.json();
	} catch {
		// Shown without its words.
	}
	event.waitUntil(show(message));
});

const open = async (path) => {
	const pages = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
	const page = pages.find(({ visibilityState }) => visibilityState === "visible") ?? pages[0];
	if (page !== undefined) {
		try {
			await page.focus();
			page.postMessage({ blocklings: { open: path } });
			return;
		} catch {
			// Not one that may come to the front: a new one does.
		}
	}
	await self.clients.openWindow(path);
};

self.addEventListener("notificationclick", (event) => {
	event.notification.close();
	event.waitUntil(Promise.all([open(event.notification.data?.path ?? "/"), badge()]));
});
self.addEventListener("notificationclose", (event) => event.waitUntil(badge()));

const page = async (request) => {
	const cache = await caches.open(CACHE);
	const kept = async () => (await cache.match(PAGE)) ?? Response.error();
	const fresh = fetch(request).then(async (answer) => {
		if (answer.ok) await cache.put(PAGE, answer.clone());
		return answer;
	});
	const slow = new Promise((resolve) => setTimeout(resolve, PATIENCE));
	try {
		const first = await Promise.race([fresh, slow]);
		return first ?? (await cache.match(PAGE)) ?? (await fresh);
	} catch {
		return kept();
	}
};

self.addEventListener("fetch", (event) => {
	const { request } = event;
	const { origin, pathname } = new URL(request.url);
	if (origin !== location.origin) return;
	if (request.mode === "navigate" && pathname === PAGE) event.respondWith(page(request));
	else if (request.method === "GET" && pathname === `${PAGE}.css`)
		event.respondWith(
			fetch(request)
				.then(async (answer) => {
					if (answer.ok) await (await caches.open(CACHE)).put(request, answer.clone());
					return answer;
				})
				.catch(async () => (await caches.match(request)) ?? Response.error()),
		);
});

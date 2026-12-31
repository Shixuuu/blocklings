// An iPhone's notifications without an iPhone: what goes to it on the wire, and what its worker does with it.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import { runInNewContext } from "node:vm";
import { PHONE_PAGE } from "../alerts/paths.ts";
import { wire } from "../alerts/webpush.ts";

const shown = {
	title: "Ann",
	body: "Kyoto.",
	tag: "room:1",
	path: "/-/room/1?app=shixu.blocklings.bots",
	face: { name: "O-blue" },
};

it("sends an iPhone the declarative form, and other devices a message as it is", () => {
	assert.deepEqual(wire(shown, "iphone"), {
		web_push: 8030,
		mutable: true,
		notification: {
			title: "Ann",
			body: "Kyoto.",
			navigate: shown.path,
			tag: "room:1",
			renotify: true,
			requireInteraction: false,
			icon: "/x/shixu.blocklings/face/O-blue.png",
			data: { path: shown.path, tag: "room:1" },
		},
	});
	for (const kind of ["android", "browser"])
		assert.equal(wire(shown, kind), shown, "only an iPhone takes the declarative form");
	assert.deepEqual(wire({ seen: "room:1" }, "iphone"), { seen: "room:1" }, "what is taken away has no notification");
});

type One = {
	title: string;
	options: Record<string, unknown>;
	data?: Record<string, unknown>;
	body?: string;
	close(): void;
};

/** The worker of `assets/alerts.js` in a small imitation of a phone: its notifications, badge, cache and events. */
function phone() {
	const kept: One[] = [];
	const listeners = new Map<string, (event: Record<string, unknown>) => void>();
	const cached: string[] = [];
	let badge: number | undefined;
	const self = {
		skipWaiting: async () => undefined,
		registration: {
			getNotifications: async () => kept,
			showNotification: async (title: string, options: Record<string, unknown>) => {
				const one: One = {
					title,
					options,
					body: options.body as string,
					data: options.data as Record<string, unknown>,
					close: () => void kept.splice(kept.indexOf(one), 1),
				};
				kept.push(one);
			},
		},
		clients: { claim: async () => undefined },
		addEventListener: (name: string, fn: (event: Record<string, unknown>) => void) => listeners.set(name, fn),
	};
	const sandbox = {
		self,
		navigator: {
			setAppBadge: async (n: number) => {
				badge = n;
			},
			clearAppBadge: async () => {
				badge = 0;
			},
		},
		caches: { open: async () => ({ put: async (key: string) => void cached.push(key) }) },
		fetch: async (path: string) => ({ ok: true, clone: () => path }),
		location: { origin: "https://pi.example" },
		URL,
		Response: { error: () => ({}) },
		Promise,
		Set,
	};
	runInNewContext(readFileSync(new URL("../assets/alerts.js", import.meta.url), "utf8"), sandbox);
	const fire = async (name: string, event: Record<string, unknown>) => {
		const promises: Promise<unknown>[] = [];
		listeners.get(name)!({
			...event,
			waitUntil: (p: Promise<unknown>) => void promises.push(p),
			respondWith: () => undefined,
		});
		await Promise.all(promises);
	};
	return { kept, fire, badge: () => badge, cached };
}

it("keeps the first page from the start, without notifications on", async () => {
	const p = phone();
	await p.fire("install", {});
	assert.deepEqual(p.cached, [PHONE_PAGE]);
});

it("keeps one notification for each tag, and the badge counts what waits", async () => {
	const p = phone();
	// Two from the same chat: an iPhone ignores `tag`, so both stand until the worker takes the older away.
	await p.fire("push", { data: { json: () => shown } });
	await p.fire("push", { data: { json: () => ({ ...shown, body: "Osaka." }) } });
	assert.equal(p.kept.length, 1);
	assert.equal(p.kept[0]!.body, "Osaka.");
	assert.equal(p.badge(), 1, "one chat waits");
	await p.fire("push", { data: { json: () => ({ ...shown, tag: "ask:2", title: "Boss" }) } });
	assert.equal(p.kept.length, 2);
	assert.equal(p.badge(), 2);
	// What the person saw elsewhere: taken away, nothing new shown, and only the other chat still waits.
	await p.fire("push", { data: { json: () => ({ seen: "ask:2" }) } });
	assert.deepEqual(
		p.kept.map((one) => one.data?.tag),
		["room:1"],
	);
	assert.equal(p.badge(), 1);
});

it("shows a declarative message with mutable as its own, with its icon", async () => {
	const p = phone();
	const ready = {
		title: "Ann",
		body: "Kyoto.",
		tag: "room:1",
		icon: "/x/shixu.blocklings/face/O-blue.png",
		data: { path: shown.path, tag: "room:1" },
	};
	await p.fire("push", { notification: ready });
	assert.equal(p.kept.length, 1);
	assert.equal(p.kept[0]!.options.icon, ready.icon);
	assert.equal(p.kept[0]!.data?.path, shown.path);
});

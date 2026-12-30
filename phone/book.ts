// What the phone sent, as Pi keeps it: three tables, each row written whole by its id, so what is sent twice is there
// once. Server only, and no caller is checked here: `serve.ts` checks the phone, `profile.ts` the bot.

import {
	and,
	arr,
	EpochMs,
	epochNow,
	eq,
	type FacetHost,
	gte,
	int,
	json,
	lt,
	map,
	method,
	num,
	obj,
	type PiRoamPrincipal,
	query,
	type Static,
	str,
	type Tx,
} from "@earendil-works/pi-roam/v1";
import { blocklingsPlugin } from "../plugin.ts";
import {
	DAY_METRICS,
	HealthAsked,
	type HealthDay,
	HealthIn,
	HealthRecord,
	HealthTold,
	METRICS,
	NOTHING_KEPT,
	Notification,
	NotificationsAsked,
	NotificationsIn,
	NotificationsTold,
	PhoneKept,
	PhonePart,
	StatusTold,
	SummaryAsked,
	SummaryTold,
	WakeApp,
	Wakes,
} from "./contract.ts";

/** A phone's key, by whom and under which sign-in it was made. */
const PhoneKey = obj({ person: str(), signIn: str(), at: EpochMs });
export type PhoneKey = Static<typeof PhoneKey>;

const Kept = blocklingsPlugin.document("phone-kept", {
	version: 1,
	schema: obj({
		/** By the key's hash: the key itself is the phone's alone. */
		keys: map(PhoneKey),
		/** By part: when a phone last sent any, and for how many days it is kept where a person changed that. */
		heard: map(EpochMs),
		days: map(int({ min: 1 })),
	}),
	initial: () => ({ keys: {}, heard: {}, days: {} }),
	persist: true,
	checkpointWhen: () => true,
});

/** Which apps wake a bot, and which bots. Settings alone: what an app sent is in its table. */
const WakesKept = blocklingsPlugin.document("phone-wakes", {
	version: 1,
	schema: Wakes,
	initial: () => ({ apps: [], bots: null }),
	persist: true,
	checkpointWhen: () => true,
});

const NotificationRows = blocklingsPlugin.table("phone-notifications", {
	version: 1,
	columns: { id: str(), at: EpochMs, data: json(Notification, { version: 1 }) },
	key: ["id"],
	indexes: { by_at: ["at"] },
});
const RecordRows = blocklingsPlugin.table("phone-health", {
	version: 1,
	columns: { id: str(), metric: str(), start: EpochMs, data: json(HealthRecord, { version: 1 }) },
	key: ["id"],
	indexes: { by_start: ["start"], by_metric: ["metric", "start"] },
});
const DayRows = blocklingsPlugin.table("phone-days", {
	version: 1,
	columns: { day: str(), metric: str(), value: num() },
	key: ["day", "metric"],
});

export const PhoneBook = blocklingsPlugin.local("phone-book", {
	version: 1,
	params: {},
	members: {
		keys: map(PhoneKey),
		addKey: method(obj({ hash: str(), key: PhoneKey, was: str() })),
		dropKey: method(obj({ hash: str() })),
		parts: obj({ notifications: PhoneKept, health: PhoneKept }),
		/** For how many days a part is kept from now on; what is older goes at once. */
		keep: method(obj({ part: PhonePart, days: int({ min: 1 }) })),
		/** Deletes all there is of a part. */
		forget: method(obj({ part: PhonePart })),
		wakes: Wakes,
		setWake: method(WakeApp),
		setWakeBots: method(obj({ bots: arr(str()) })),
		/** All of it is kept, or none. `fresh`: the ids of those that weren't there yet. */
		takeNotifications: method(NotificationsIn, obj({ fresh: arr(str()) })),
		takeHealth: method(HealthIn),
		notifications: method(NotificationsAsked, NotificationsTold),
		/** Those of `ids` that are still kept, oldest first. */
		notificationsOf: method(obj({ ids: arr(str()) }), arr(Notification)),
		health: method(HealthAsked, HealthTold),
		summary: method(SummaryAsked, SummaryTold),
		status: method(obj({ parts: arr(PhonePart) }), StatusTold),
	},
});

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** More than a person has phones. */
const MOST_KEYS = 20;
/** More apps than a phone has: no more are listed. */
const MOST_APPS = 1000;
/** How often what is too old is looked for, as new rows come. */
const SWEEP_EVERY = HOUR;
const FIRST_NOTIFICATIONS = 50;
const FIRST_RECORDS = 100;

/** A day as this Pi's own calendar has it. */
export function dayOf(at: number): string {
	const date = new Date(at);
	const two = (part: number) => String(part).padStart(2, "0");
	return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

export function servePhoneBook(host: FacetHost<PiRoamPrincipal>): void {
	host.serve<typeof PhoneBook>(PhoneBook, (_params, self) => {
		const kept = self.document(Kept);
		const wakes = self.document(WakesKept);
		const notifications = self.table(NotificationRows);
		const records = self.table(RecordRows);
		const days = self.table(DayRows);
		const swept: Record<PhonePart, number> = { notifications: 0, health: 0 };

		const lasts = (part: PhonePart) => kept.value.days[part] ?? NOTHING_KEPT[part].days;
		const partNow = (
			part: PhonePart,
			{ heard, days: set }: Pick<typeof kept.value, "heard" | "days">,
		): PhoneKept => ({
			at: heard[part] ?? null,
			days: set[part] ?? NOTHING_KEPT[part].days,
		});
		/** Deletes what is older than `part` is kept for. */
		const sweep = (tx: Tx, part: PhonePart, keeps: number) => {
			const before = (epochNow() - keeps * DAY) as EpochMs;
			if (part === "notifications") tx.deleteWhere(notifications, (r) => lt(r.at, before));
			else {
				tx.deleteWhere(records, (r) => lt(r.start, before));
				tx.deleteWhere(days, (r) => lt(r.day, dayOf(before)));
			}
			swept[part] = Date.now();
		};
		const heard = async (tx: Tx, part: PhonePart) => {
			(await tx.draft(kept)).heard[part] = epochNow();
			if (Date.now() - swept[part] > SWEEP_EVERY) sweep(tx, part, lasts(part));
		};
		const daysSince = (at: number) => query(DayRows).where((r) => gte(r.day, dayOf(at)));

		return {
			keys: self.derive([kept], ([{ keys }]) => keys),
			parts: self.derive([kept], ([now]) => ({
				notifications: partNow("notifications", now),
				health: partNow("health", now),
			})),
			wakes: self.derive([wakes], ([now]) => now),
			addKey: async ({ hash, key, was }, ctx) => {
				await kept.change((draft) => {
					if (draft.keys[was]?.person === key.person) delete draft.keys[was];
					// Without the app's data a phone comes with no old key: the oldest go.
					const mine = Object.entries(draft.keys).filter(([, { person }]) => person === key.person);
					for (const [old] of mine.toSorted(([, a], [, b]) => b.at - a.at).slice(MOST_KEYS - 1))
						delete draft.keys[old];
					draft.keys[hash] = key;
				}, ctx);
				return null;
			},
			dropKey: async ({ hash }, ctx) => {
				await kept.change((draft) => {
					delete draft.keys[hash];
				}, ctx);
				return null;
			},
			keep: ({ part, days: keeps }, ctx) =>
				self.tx(async (tx) => {
					(await tx.draft(kept)).days[part] = keeps;
					sweep(tx, part, keeps);
					return null;
				}, ctx),
			setWake: async (app, ctx) => {
				await wakes.change(({ apps }) => {
					const at = apps.findIndex(({ id }) => id === app.id);
					if (at >= 0) apps[at] = app;
					else if (apps.length < MOST_APPS) apps.push(app);
				}, ctx);
				return null;
			},
			setWakeBots: async ({ bots }, ctx) => {
				await wakes.change((draft) => {
					draft.bots = bots;
				}, ctx);
				return null;
			},
			forget: ({ part }, ctx) =>
				self.tx(async (tx) => {
					delete (await tx.draft(kept)).heard[part];
					const all = 0 as EpochMs;
					if (part === "notifications") {
						tx.deleteWhere(notifications, (r) => gte(r.at, all));
						Object.assign(await tx.draft(wakes), { apps: [], bots: null });
					} else {
						tx.deleteWhere(records, (r) => gte(r.start, all));
						tx.deleteWhere(days, (r) => gte(r.day, ""));
					}
					return null;
				}, ctx),

			takeNotifications: ({ rows }, ctx) =>
				self.tx(async (tx) => {
					const fresh = new Set<string>();
					for (const row of rows) {
						if ((await tx.get(notifications, { id: row.id })) === undefined) fresh.add(row.id);
						tx.put(notifications, { id: row.id, at: row.at, data: row });
					}
					const known = new Set(wakes.value.apps.map(({ id }) => id));
					const unknown = new Map(rows.filter(({ app }) => !known.has(app)).map(({ app, name }) => [app, name]));
					if (unknown.size > 0) {
						const { apps } = await tx.draft(wakes);
						for (const [id, name] of unknown)
							if (apps.length < MOST_APPS && !apps.some((app) => app.id === id))
								apps.push({ id, name, on: false, words: "" });
					}
					await heard(tx, "notifications");
					return { fresh: [...fresh] };
				}, ctx),
			takeHealth: ({ anew, records: rows, gone, days: totals }, ctx) =>
				self.tx(async (tx) => {
					for (const metric of anew?.metrics ?? [])
						tx.deleteWhere(records, (r) =>
							and(eq(r.metric, metric), gte(r.start, anew!.from), lt(r.start, anew!.to)),
						);
					for (const id of gone) tx.delete(records, { id });
					for (const row of rows) tx.put(records, { id: row.id, metric: row.metric, start: row.start, data: row });
					// None of it is left of a day.
					for (const total of totals)
						if (total.value > 0) tx.put(days, total);
						else tx.delete(days, { day: total.day, metric: total.metric });
					await heard(tx, "health");
					return null;
				}, ctx),

			notifications: async ({ hours = 24, app = "", search = "", limit = FIRST_NOTIFICATIONS }, ctx) => {
				const since = (Date.now() - hours * HOUR) as EpochMs;
				const has = (text: string, words: string) => text.toLowerCase().includes(words.trim().toLowerCase());
				const found: Notification[] = [];
				let more = 0;
				const newest = query(NotificationRows)
					.where((r) => gte(r.at, since))
					.orderBy((r) => r.at, "desc");
				for await (const { data } of notifications.rows(newest, ctx)) {
					if (!has(`${data.name}\n${data.app}`, app) || !has(`${data.title}\n${data.text}`, search)) continue;
					if (found.length < limit) found.push(data);
					else more++;
				}
				return { rows: found, more };
			},
			notificationsOf: ({ ids }, ctx) =>
				self.tx(async (tx) => {
					const found: Notification[] = [];
					for (const id of new Set(ids)) {
						const row = await tx.get(notifications, { id });
						if (row !== undefined) found.push(row.data);
					}
					return found.toSorted((a, b) => a.at - b.at);
				}, ctx),
			health: async ({ metric, hours = 168, limit = FIRST_RECORDS }, ctx) => {
				const since = (Date.now() - hours * HOUR) as EpochMs;
				const oneDay = DAY_METRICS.find((one) => one === metric);
				const totals: HealthDay[] = [];
				if (metric === undefined || oneDay !== undefined)
					for await (const row of days.rows(daysSince(since), ctx))
						if (oneDay === undefined || row.metric === oneDay) totals.push(row as HealthDay);
				if (oneDay !== undefined) return { records: [], days: totals, more: 0 };
				const recent = query(RecordRows).where((r) => gte(r.start, since));
				const asked = metric === undefined ? recent : recent.where((r) => eq(r.metric, metric));
				const { items } = await records.page(
					asked.orderBy((r) => r.start, "desc"),
					limit,
					ctx,
				);
				const more = (await records.count(asked, ctx)) - items.length;
				return { records: items.map(({ data }) => data), days: totals, more };
			},
			summary: async ({ days: back = 7 }, ctx) => {
				const since = (Date.now() - back * DAY) as EpochMs;
				const totals: HealthDay[] = [];
				for await (const row of days.rows(daysSince(since), ctx)) totals.push(row as HealthDay);
				const spreads = new Map<string, Summing>();
				const oldest = query(RecordRows)
					.where((r) => gte(r.start, since))
					.orderBy((r) => r.start, "asc");
				for await (const { data } of records.rows(oldest, ctx)) {
					const sum = spreads.get(data.metric) ?? { count: 0, values: new Map(), newest: data };
					sum.count++;
					sum.newest = data;
					for (const [name, value] of Object.entries(data.values)) {
						const one = sum.values.get(name) ?? { least: value, most: value, sum: 0, count: 0 };
						sum.values.set(name, {
							least: Math.min(one.least, value),
							most: Math.max(one.most, value),
							sum: one.sum + value,
							count: one.count + 1,
						});
					}
					spreads.set(data.metric, sum);
				}
				return {
					days: totals,
					records: [...spreads.values()].map(({ count, values, newest }) => ({
						metric: newest.metric,
						count,
						newest,
						values: Object.fromEntries(
							[...values].map(([name, { least, most, sum, count: n }]) => [
								name,
								{ least, mean: Math.round((sum / n) * 10) / 10, most },
							]),
						),
					})),
				};
			},
			status: async ({ parts }, ctx) => {
				const reads = (part: PhonePart) => parts.includes(part);
				const apps = new Map<string, number>();
				const lately = (Date.now() - DAY) as EpochMs;
				if (reads("notifications"))
					for await (const { data } of notifications.rows(
						query(NotificationRows).where((r) => gte(r.at, lately)),
						ctx,
					))
						apps.set(data.name || data.app, (apps.get(data.name || data.app) ?? 0) + 1);
				const metrics: StatusTold["metrics"] = [];
				if (reads("health"))
					for (const metric of METRICS) {
						const of = query(RecordRows).where((r) => eq(r.metric, metric));
						const { items } = await records.page(
							of.orderBy((r) => r.start, "desc"),
							1,
							ctx,
						);
						if (items[0] !== undefined)
							metrics.push({ metric, count: await records.count(of, ctx), newest: items[0].start });
					}
				const counts = {
					notifications: () => notifications.count(query(NotificationRows), ctx),
					health: () => records.count(query(RecordRows), ctx),
				};
				return {
					parts: await Promise.all(
						parts.map(async (part) => ({ part, ...partNow(part, kept.value), count: await counts[part]() })),
					),
					apps: [...apps].map(([app, count]) => ({ app, count })).toSorted((a, b) => b.count - a.count),
					metrics,
				};
			},
		};
	});
}

type Summing = {
	count: number;
	newest: HealthRecord;
	readonly values: Map<
		string,
		{ readonly least: number; readonly most: number; readonly sum: number; readonly count: number }
	>;
};

// What the Android app sends of the phone it is on: its notifications and Health Connect. Each is a connector of the
// catalogue (`catalog.ts`). The app sends with a key of its own (`Phone.pair`), which opens the few addresses of
// `serve.ts` and nothing else, and which the widgets' key can't stand in for.

import {
	arr,
	bool,
	EpochMs,
	int,
	map,
	method,
	nul,
	num,
	obj,
	oneOf,
	opt,
	Server,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { blocklingsPlugin } from "../plugin.ts";

export const PHONE_PARTS = ["notifications", "health"] as const;
export const PhonePart = oneOf(...PHONE_PARTS);
export type PhonePart = Static<typeof PhonePart>;

/** Each part's connector, by the catalogue's id. */
export const PHONE_APPS: Readonly<Record<PhonePart, string>> = {
	notifications: "phone-notifications",
	health: "health-connect",
};
export const partOf = (app: string): PhonePart | undefined => PHONE_PARTS.find((part) => PHONE_APPS[part] === app);

/** Where the phone sends to. */
export const PHONE_PATH = `/x/${blocklingsPlugin.name}/phone`;
/** The header its key comes in. */
export const PHONE_KEY = "x-pi-phone";

export const Phone = blocklingsPlugin.remote("phone-link", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		/** A new key for the phone this page is on, good for as long as its sign-in. `was`: the key it had, which ends. */
		pair: method(obj({ was: str({ max: 200 }) }), obj({ key: str() })),
	},
});

/** How a part stands: when the phone was last heard of it, and for how many days it is kept. */
const KEPT = { at: union([EpochMs, nul()]), days: int({ min: 1 }) };
export const PhoneKept = obj(KEPT);
export type PhoneKept = Static<typeof PhoneKept>;
export const NOTHING_KEPT: Readonly<Record<PhonePart, PhoneKept>> = {
	notifications: { at: null, days: 30 },
	health: { at: null, days: 365 },
};
/** An app whose notifications can wake a bot at once: one that sent some, or that a person switched on. */
export const WakeApp = obj({
	/** Its package, and its name on the phone. */
	id: str({ min: 1, max: 200 }),
	name: str({ max: 200 }),
	on: bool(),
	/** Only a notification with one of these in it, between commas; `""`: each one. */
	words: str({ max: 200 }),
});
export type WakeApp = Static<typeof WakeApp>;
export const Wakes = obj({
	apps: arr(WakeApp),
	/** The bots woken; `null`: nobody chose yet. */
	bots: union([arr(str()), nul()]),
});
export type Wakes = Static<typeof Wakes>;

/**
 * The bots that are woken, of `readers`, who may read the notifications: no other ever is. Until a person chose, it is
 * their Chief, or else the first of them.
 */
export function wokenOf(
	{ bots }: Pick<Wakes, "bots">,
	readers: readonly string[],
	chiefs: readonly string[],
): string[] {
	if (bots !== null) return readers.filter((bot) => bots.includes(bot));
	const first = readers.find((bot) => chiefs.includes(bot)) ?? readers[0];
	return first === undefined ? [] : [first];
}

/** For how many days a person may have it kept. */
export const KEEPS = [7, 30, 90, 365, 1825] as const;

/** The most rows of one sort in one request, and the largest request. */
export const ROWS_MAX = 500;
export const BODY_MAX = 512 * 1024;

const Id = str({ min: 1, max: 200 });

export const Notification = obj({
	id: Id,
	/** The app's package, and its name on the phone. */
	app: str({ min: 1, max: 200 }),
	name: str({ max: 200 }),
	title: str({ max: 1000 }),
	text: str({ max: 8000 }),
	/** When it was shown. */
	at: EpochMs,
});
export type Notification = Static<typeof Notification>;

/** What Health Connect keeps a record of, one by one. */
export const METRICS = [
	"sleep",
	"exercise",
	"heart_rate",
	"resting_heart_rate",
	"heart_rate_variability",
	"blood_oxygen",
	"breathing_rate",
	"vo2_max",
	"weight",
] as const;
export const Metric = oneOf(...METRICS);
/**
 * What only a day's total is kept of: Health Connect adds these up itself, since a phone and a watch both count the
 * same steps.
 */
export const DAY_METRICS = ["steps", "distance_m", "active_kcal", "total_kcal"] as const;
export const DayMetric = oneOf(...DAY_METRICS);

export const HealthRecord = obj({
	/** Health Connect's own: an edited record comes under the same one. */
	id: Id,
	metric: Metric,
	start: EpochMs,
	end: EpochMs,
	/** The app that wrote it. */
	source: str({ max: 200 }),
	/** What kind of exercise, or the name a person gave it. */
	title: str({ max: 500 }),
	/** Its numbers, each named with its unit. */
	values: map(num()),
});
export type HealthRecord = Static<typeof HealthRecord>;

export const HealthDay = obj({
	day: str({ pattern: "^\\d{4}-\\d{2}-\\d{2}$" }),
	metric: DayMetric,
	value: num({ min: 0 }),
});
export type HealthDay = Static<typeof HealthDay>;

export const NotificationsIn = obj({ rows: arr(Notification, { max: ROWS_MAX }) });
export const HealthIn = obj({
	/** A stretch that is sent anew: what is kept of these metrics in it goes first. */
	anew: opt(obj({ from: EpochMs, to: EpochMs, metrics: arr(Metric) })),
	records: arr(HealthRecord, { max: ROWS_MAX }),
	/** The ids of deleted records. */
	gone: arr(Id, { max: ROWS_MAX }),
	days: arr(HealthDay, { max: ROWS_MAX }),
});
export type HealthIn = Static<typeof HealthIn>;

// What a bot asks for and is told.

export const NotificationsAsked = obj({
	hours: opt(int({ min: 1, max: 24 * 365 })),
	app: opt(str({ max: 200 })),
	search: opt(str({ max: 200 })),
	limit: opt(int({ min: 1, max: 200 })),
});
export const HealthAsked = obj({
	metric: opt(oneOf(...METRICS, ...DAY_METRICS)),
	hours: opt(int({ min: 1, max: 24 * 1825 })),
	limit: opt(int({ min: 1, max: 200 })),
});
export const SummaryAsked = obj({ days: opt(int({ min: 1, max: 365 })) });

export const NotificationsTold = obj({ rows: arr(Notification), more: int({ min: 0 }) });
export const HealthTold = obj({ records: arr(HealthRecord), days: arr(HealthDay), more: int({ min: 0 }) });
const Spread = obj({
	metric: Metric,
	count: int(),
	/** Each of its numbers over the days asked for. */
	values: map(obj({ least: num(), mean: num(), most: num() })),
	newest: HealthRecord,
});
export const SummaryTold = obj({ days: arr(HealthDay), records: arr(Spread) });
export type SummaryTold = Static<typeof SummaryTold>;
export const StatusTold = obj({
	/** Only the parts the bot may read. */
	parts: arr(obj({ part: PhonePart, ...KEPT, count: int({ min: 0 }) })),
	/** By app, over the last day. */
	apps: arr(obj({ app: str(), count: int() })),
	metrics: arr(obj({ metric: str(), count: int(), newest: EpochMs })),
});
export type StatusTold = Static<typeof StatusTold>;

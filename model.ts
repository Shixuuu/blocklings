// The plugin's data shapes, shared by every facet: what a bot, a routine, a room and the settings are. Data only.

import {
	arr,
	bool,
	EpochMs,
	int,
	lit,
	nul,
	obj,
	oneOf,
	opt,
	type Schema,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { ModelChoice } from "@earendil-works/pi-roam/v1/harness";

/** A change of a stored row: every field of `fields` optional, those left out kept. */
function patchOf<F extends Record<string, Schema>>(fields: F): Schema<{ [K in keyof F]?: Static<F[K]> }> {
	const optional = Object.fromEntries(Object.entries(fields).map(([name, schema]) => [name, opt(schema)]));
	// `obj` types optional fields one by one; over a record of them it can't, so the type is said here once.
	return obj(optional) as Schema<{ [K in keyof F]?: Static<F[K]> }>;
}

/** The seven falling blocks. A bot keeps its piece for life. */
export const PIECES = ["I", "O", "T", "S", "Z", "J", "L"] as const;
export const Piece = oneOf(...PIECES);
export type Piece = Static<typeof Piece>;

/** The colours a bot can wear. Each is drawn from the theme (`bots.module.css`), so light and dark both read. */
export const TINTS = ["blue", "yellow", "violet", "green", "coral", "cyan", "orange"] as const;
export const Tint = oneOf(...TINTS);
export type Tint = Static<typeof Tint>;

/** Minutes since midnight. */
const DayMinute = int({ min: 0, max: 24 * 60 - 1 });
const ModelOrNull = union([ModelChoice, nul()]);
const CondenseAt = int({ min: 32_000, max: 2_000_000 });
const SleepAfter = int({ min: 5, max: 24 * 60 });
/** Before a bot sends, posts, shares or deletes in a connected app: ask the person, or go ahead. */
export const Approvals = oneOf("ask", "allow");
export type Approvals = Static<typeof Approvals>;

/** The settings with a value for every bot, each of which a bot may set for itself (`BotOverrides`). */
const SETTINGS_FIELDS = {
	/** Context size, in tokens, at which the chat condenses. */
	condenseAt: CondenseAt,
	/** What the bot thinks with; `null`: Pi's own default. */
	model: ModelOrNull,
	/** What its helpers think with; `null`: the bot's. */
	helperModel: ModelOrNull,
	/** Minutes without use after which its computer sleeps. */
	sleepAfter: SleepAfter,
	/** Whether it may write first, about goals it was given. */
	speaksFirst: bool(),
	/** No message that isn't urgent between these; equal: no quiet hours. */
	quietFrom: DayMinute,
	quietTo: DayMinute,
	/** What happens before it sends, posts, shares or deletes in a connected app. Paying always asks. */
	approvals: Approvals,
};
export const BotSettings = obj(SETTINGS_FIELDS);
export type BotSettings = Static<typeof BotSettings>;

/** A bot's own settings: only what differs from `BotSettings`. */
export const BotOverrides = patchOf(SETTINGS_FIELDS);
export type BotOverrides = Static<typeof BotOverrides>;

/** The settings a Chief may change of another bot: not whether it asks first, which is the person's to say. */
const { approvals: _asks, ...MANAGED_FIELDS } = SETTINGS_FIELDS;
export const ManagedSettings = patchOf(MANAGED_FIELDS);

/** What is one setting for the whole Pi. */
export const SharedSettings = obj({
	defaults: BotSettings,
	/** Computers awake at the same time; more wait for one to sleep. */
	maxAwake: int({ min: 1, max: 8 }),
	/** The block animations people see on interaction (reduced motion always wins). */
	playful: bool(),
});
export type SharedSettings = Static<typeof SharedSettings>;

export const DEFAULT_SETTINGS: SharedSettings = {
	defaults: {
		condenseAt: 256_000,
		model: null,
		helperModel: null,
		sleepAfter: 30,
		speaksFirst: true,
		quietFrom: 22 * 60,
		quietTo: 8 * 60,
		approvals: "ask",
	},
	maxAwake: 2,
	playful: true,
};

export const BotName = str({ min: 1, max: 40, pattern: "^\\S(.*\\S)?$" });
export const Purpose = str({ max: 2000 });

/** A time, or none yet. */
export const TimeOrNull = union([EpochMs, nul()]);

/** The newest line of a room, for its row in the list. */
const LastLine = obj({ at: EpochMs, text: str() });

/** The line under a chat in the list: its newest answer, by session. */
export const Line = obj({ id: str(), bot: str(), text: str({ max: 200 }) });
export type Line = Static<typeof Line>;

/** A bot: its look, its place and sessions in Pi, and its own settings. */
const BOT_FIELDS = {
	id: str(),
	name: BotName,
	/** Its folder below `bots/`: made once from its first name, kept through renames. */
	slug: str(),
	piece: Piece,
	tint: Tint,
	purpose: Purpose,
	/** Its workspace. */
	place: str(),
	/** The main session. */
	session: str(),
	/** The background session its routines run in; `""` until the first. */
	background: str(),
	/** Its computer, a machine thing; `""` until first needed. */
	computer: str(),
	own: BotOverrides,
	createdAt: EpochMs,
};
export const Bot = obj(BOT_FIELDS);
export const BotPatch = patchOf(BOT_FIELDS);
export type Bot = Static<typeof Bot>;

/** A bot's settings in effect: its own over everyone's. */
export function settingsOf(own: BotOverrides, shared: SharedSettings): BotSettings {
	return { ...shared.defaults, ...own };
}

/** An MCP server that is a program on this machine, spoken to over its input and output. */
export const Program = obj({
	command: str({ min: 1, max: 4096 }),
	args: arr(str({ max: 4096 }), { max: 64 }),
	/** Where it runs; the home folder without one. */
	folder: opt(str({ min: 1, max: 4096 })),
});
export type Program = Static<typeof Program>;

/** What starts a routine. */
export const Trigger = union([
	/** Five cron fields in the Pi's local time. */
	obj({ kind: lit("cron"), cron: str({ min: 9, max: 100 }) }),
	obj({ kind: lit("once"), at: EpochMs }),
	/** Another service calls `/x/shixu.blocklings/hook/<token>`. */
	obj({ kind: lit("webhook"), token: str() }),
	/** Another bot finished a routine. */
	obj({ kind: lit("bot"), bot: str() }),
	/** Something changed in a connected app: checked every `every` minutes against a watermark. */
	obj({ kind: lit("app"), app: str(), watch: str({ min: 1, max: 1000 }), every: int({ min: 5, max: 1440 }) }),
]);
export type Trigger = Static<typeof Trigger>;

const ROUTINE_FIELDS = {
	id: str(),
	bot: str(),
	title: str({ min: 1, max: 120 }),
	/** What the bot does when it runs. */
	task: str({ min: 1, max: 8000 }),
	trigger: Trigger,
	on: bool(),
	createdAt: EpochMs,
	/** When a clock trigger is due next; `null`: not on a clock. */
	nextAt: TimeOrNull,
	lastAt: TimeOrNull,
	/** Failures in a row: the second is told once, then none until it works again. */
	failures: int({ min: 0 }),
};
export const Routine = obj(ROUTINE_FIELDS);
export const RoutinePatch = patchOf(ROUTINE_FIELDS);
export type Routine = Static<typeof Routine>;

/** `telling`: done, with news that waits for quiet hours to end. The last three are ends. */
export const RUN_STATES = ["queued", "running", "telling", "quiet", "told", "failed"] as const;

/** The `Run.routine` of the daily filing of memory, which is no routine a person sees. */
export const DISTIL = "distil";
/** That of a look at notifications that can't wait (`phone/wake.ts`). */
export const WAKE = "wake";
/** That of a look at the goals a bot looks after (`tasks/follow.ts`). */
export const GOALS = "goals";

/** One run of a routine: never shown in the chat unless the bot had something to tell. */
const RUN_FIELDS = {
	id: str(),
	routine: str(),
	bot: str(),
	title: str(),
	at: EpochMs,
	endedAt: TimeOrNull,
	state: oneOf(...RUN_STATES),
	/** What it did, in a line or two. */
	outcome: str({ max: 4000 }),
	/** What came with the trigger (a webhook's body, the bot that finished). */
	cause: str({ max: 20_000 }),
	/** What the bot said the person should hear; `""`: nothing. */
	news: str({ max: 8000 }),
	/** When it was handed to the bot; `null` while queued. */
	startedAt: TimeOrNull,
	/** How many bots finishing set each other off before this one. */
	hops: int({ min: 0 }),
	/** Whether a person asked for it just now: they are there, so its news doesn't wait for quiet hours to end. */
	asked: bool(),
	/** Whether what follows from its work was done: failures counted, waiting bots set off. */
	followed: bool(),
};
export const Run = obj(RUN_FIELDS);
export const RunPatch = patchOf(RUN_FIELDS);
export type Run = Static<typeof Run>;

export const RoomMember = obj({
	bot: str(),
	/** Whether what the bot's chat is on now, or was last, came from this room (`turns.ts`). */
	turn: bool(),
	/** The newest message it was told of. */
	seen: int({ min: 0 }),
});
export type RoomMember = Static<typeof RoomMember>;

const ROOM_FIELDS = {
	id: str(),
	name: str({ min: 1, max: 60 }),
	members: arr(RoomMember),
	/** Who answers when nobody is named. */
	lead: str(),
	createdAt: EpochMs,
	/** The newest message's number. */
	seq: int({ min: 0 }),
	/** The newest message a bot wrote for the person: what bots say to each other is no news. */
	told: int({ min: 0 }),
	last: LastLine,
	/** Sessions an earlier version gave the members for this room, until they are archived. */
	seats: arr(str()),
};
export const Room = obj(ROOM_FIELDS);
export const RoomPatch = patchOf(ROOM_FIELDS);
export type Room = Static<typeof Room>;

export const RoomMessage = obj({
	id: str(),
	room: str(),
	seq: int(),
	/** A bot's id, or `""` for the person. */
	from: str(),
	name: str(),
	/** The bots it was sent to; none: said to the person. */
	to: arr(str()),
	/** A bot asked this from its own chat with the person: what it makes of the reply stays there. */
	own: bool(),
	text: str(),
	at: EpochMs,
});
export type RoomMessage = Static<typeof RoomMessage>;

/** The most bots in one room. */
export const ROOM_MAX = 6;

/** How a side chat stands: `summing` and `filing` are the two steps of settling it. */
export const SideState = oneOf("open", "summing", "filing", "settled");

/** A side chat: a session of a bot's beside its main one, for one matter, until it is settled (`sides.ts`). */
const SIDE_FIELDS = {
	id: str(),
	bot: str(),
	session: str(),
	/** Its session's name when it was settled last; an open one's is its session's own. */
	title: str({ max: 200 }),
	state: SideState,
	/** The session the step under way runs in; `""`: not made yet, or none under way. */
	helper: str(),
	/** What it was summed up as, until that is filed. */
	summary: str({ max: 20_000 }),
	/** Why it wasn't settled the last time it was tried; `""`: it wasn't, or it is under way again. */
	trouble: str({ max: 1000 }),
	/** What the bot said it kept of it. */
	outcome: str({ max: 1000 }),
	createdAt: EpochMs,
	/** When the step under way began. */
	startedAt: TimeOrNull,
	settledAt: TimeOrNull,
};
export const Side = obj(SIDE_FIELDS);
export const SidePatch = patchOf(SIDE_FIELDS);
export type Side = Static<typeof Side>;

/** A connected app: an entry of the catalogue (`catalog.ts`) a person connected. */
const APP_FIELDS = {
	id: str(),
	/** The catalogue's id, or `custom`. */
	app: str(),
	name: str(),
	/** The native MCP server thing it is; `""` for an app installed on each bot's computer. */
	server: str(),
	/** The bots that may use it. */
	bots: arr(str()),
	createdAt: EpochMs,
};
export const App = obj(APP_FIELDS);
export const AppPatch = patchOf(APP_FIELDS);
export type App = Static<typeof App>;

/** The catalogue's apps that this machine may be signed in to already (`machine.ts`). */
export const MACHINE_APPS = ["github", "hugging-face", "agent-reach"] as const;
export const MachineAppId = oneOf(...MACHINE_APPS);
export type MachineAppId = Static<typeof MachineAppId>;

/** How such an app stands on this machine: ready to use, its program there but signed out, or nothing of it there. */
export const MachineState = oneOf("found", "signedOut", "missing");
export type MachineState = Static<typeof MachineState>;

/** How an account of the person's at Composio stands; `waiting`: they never finished signing in to it. */
export const ComposioStatus = oneOf("active", "waiting", "expired", "failed", "off");
export type ComposioStatus = Static<typeof ComposioStatus>;

/** An app a person connected at Composio, as the page shows it: nothing that names or opens the account. */
export const ComposioApp = obj({
	slug: str(),
	name: str(),
	/** Its logo as a `data:` address; `""`: none. */
	icon: str(),
	/** Its best account's. */
	status: ComposioStatus,
	/** Its other accounts'. */
	others: arr(ComposioStatus),
});
export type ComposioApp = Static<typeof ComposioApp>;

/** How a secret is named, as programs read it: MY_API_KEY. */
export const SecretName = str({ min: 3, max: 64, pattern: "^[A-Z][A-Z0-9_]*$" });

/** A key or token bots may use without seeing it: all but its value. */
export const Secret = obj({
	id: str(),
	name: SecretName,
	/** The sites its value is sent to, and to no other. */
	sites: arr(str()),
	/** The bots that may use it. */
	bots: arr(str()),
	createdAt: EpochMs,
});
export type Secret = Static<typeof Secret>;

/** What a person set for one bot in one connector, over the bot's own `approvals`. */
export const ConnectorApproval = obj({ id: str(), bot: str(), app: str(), approvals: Approvals });
export type ConnectorApproval = Static<typeof ConnectorApproval>;

/** An action a person allowed for good, for one bot. */
export const Allowed = obj({ id: str(), bot: str(), tool: str(), at: EpochMs });
export type Allowed = Static<typeof Allowed>;

/** The plans whose models run in their maker's own program on this machine (`plan-program.ts`). */
export const PLANS = ["claude", "antigravity"] as const;
export const PlanId = oneOf(...PLANS);
export type PlanId = Static<typeof PlanId>;

/** The plans Pi signs in to by itself, by pi-ai's name for each maker. */
export const LOGINS = { "openai-codex": "ChatGPT", xai: "Grok" } as const;
export const LoginId = oneOf("openai-codex", "xai");
export type LoginId = Static<typeof LoginId>;

/** How hard a plan's model can be told to think, least first. */
export const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
export const Effort = oneOf(...EFFORTS);
export type Effort = Static<typeof Effort>;

/** A model a plan offers, as its program names it; without `efforts` it can't be told how hard to think. */
export const PlanModel = obj({ id: str(), name: str(), efforts: arr(Effort), window: int(), most: int() });
export type PlanModel = Static<typeof PlanModel>;

/** How a plan stands on this machine. */
export const PlanState = obj({
	/** Whether bots may think with it. */
	on: bool(),
	/** Its program: not looked at yet, not installed, there but signed out, or ready. */
	program: oneOf("unknown", "missing", "signedOut", "ready"),
	doing: oneOf("nothing", "installing", "signingIn", "finishing"),
	/** Where the person signs in, once the program said so. */
	link: str(),
	/** The plan it is signed in with, in words. */
	detail: str(),
	/** What went wrong last; `""`: nothing. */
	problem: str(),
});
export type PlanState = Static<typeof PlanState>;

/** What brings a space's data up to date, by itself and when a person presses Refresh. */
export const SpaceSource = union([
	obj({ kind: lit("none") }),
	/** A bash script run on this machine every so many minutes; what it prints, one JSON value, is the data. */
	obj({ kind: lit("script"), script: str({ min: 1, max: 20_000 }), every: int({ min: 1, max: 1440 }) }),
	/** A routine of a bot's, which writes the data itself. */
	obj({ kind: lit("routine"), routine: str() }),
]);
export type SpaceSource = Static<typeof SpaceSource>;

/** A page a bot made for the person: all of it but the page and its data (`SpaceBody`). */
const SPACE_FIELDS = {
	id: str(),
	name: str({ min: 1, max: 60 }),
	/** Its picture: an emoji. */
	emoji: str({ min: 1, max: 16 }),
	/** What it shows, in a line. */
	line: str({ max: 160 }),
	/** The bot that made it. */
	bot: str(),
	source: SpaceSource,
	createdAt: EpochMs,
	/** Counts the changes of its page: a frame showing an older one loads anew. */
	version: int({ min: 1 }),
	/** When its data was last brought up to date. */
	freshAt: EpochMs,
	/** When that was last tried. */
	triedAt: EpochMs,
	/** Why the last try failed; `""`: it didn't. */
	problem: str({ max: 500 }),
	/** What went wrong in its page where it was open; `""`: nothing. */
	trouble: str({ max: 1000 }),
};
export const Space = obj(SPACE_FIELDS);
export const SpacePatch = patchOf(SPACE_FIELDS);
export type Space = Static<typeof Space>;

export const PAGE_MAX = 500_000;
export const DATA_MAX = 500_000;
/** A space's page, the data it draws and what the person's own presses in it kept, both as JSON. */
export const SpaceBody = obj({ id: str(), html: str(), data: str(), saved: str() });
export type SpaceBody = Static<typeof SpaceBody>;

/** What a bot shows in its chat can be. A page is HTML of the bot's. */
export const VisualKind = oneOf("image", "video", "sound", "page");
export type VisualKind = Static<typeof VisualKind>;

/** What a visual's page or file told where it was open. */
const VISUAL_TOLD = {
	/** Its size as drawn, in CSS pixels; `0`: not known yet. A page tells its height alone. */
	width: int({ min: 0, max: 100_000 }),
	height: int({ min: 0, max: 100_000 }),
	/** What went wrong in it; `""`: nothing. */
	trouble: str({ max: 1000 }),
};
export const VisualTold = patchOf(VISUAL_TOLD);
export type VisualTold = Static<typeof VisualTold>;

/** Something a bot showed in its chat: a file, kept as it was then. */
export const Visual = obj({
	id: str(),
	/** The bot that showed it. */
	bot: str(),
	kind: VisualKind,
	title: str({ min: 1, max: 120 }),
	/** Its file's name. */
	name: str(),
	mime: str(),
	/** How high a page asked to be; `0`: as high as what is in it. */
	asked: int({ min: 0, max: 2000 }),
	createdAt: EpochMs,
	/** Whether anyone had it open yet. */
	seen: bool(),
	...VISUAL_TOLD,
});
export type Visual = Static<typeof Visual>;

/** One limit of a provider's: how much of it is left, in percent, and when it is whole again. */
export const UsageLimit = obj({
	/** Which of its models it is for, where it has several limits side by side; `""`: all. */
	whose: str(),
	/** The window it is counted over: "5 hours", "Week". */
	name: str(),
	left: int({ min: 0, max: 100 }),
	resetsAt: TimeOrNull,
});
export type UsageLimit = Static<typeof UsageLimit>;

/** What a connected provider says of its limits. */
export const ProviderUsage = obj({
	id: str(),
	name: str(),
	/** The plan it is signed in with; `""`: not told. */
	plan: str(),
	limits: arr(UsageLimit),
	/** `silent`: it has no way to tell; `failed`: it didn't this time (`limits`: what it said last). */
	state: oneOf("told", "silent", "failed"),
	/** Why it failed. */
	problem: str(),
	/** When `limits` were told. */
	at: TimeOrNull,
});
export type ProviderUsage = Static<typeof ProviderUsage>;

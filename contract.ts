// What the plugin's facets share: its app, its two workspace kinds, a bot's profile, the hub the page works through and
// the requests a person answers. Data only.
//
// - `Home` ("Blocklings"): one in Pi, holding every bot and every connected app.
// - `BotPlace`: a bot. It is quiet: nothing from above reaches it but what `bots.ts` shows it.
// - `ProfileKind`: a bot's one fixed thing. Its sessions hold it, and get the bot's prompt, memory and routine tools
//   from it (`worker.ts`).
// - `Hub`: the page's whole view of the bots, for the Pi's owners.

import {
	arr,
	bool,
	bytes,
	EpochMs,
	type IdOf,
	int,
	listOf,
	lit,
	map,
	method,
	nul,
	obj,
	oneOf,
	opt,
	participant,
	Server,
	Session,
	SessionId,
	type Static,
	str,
	union,
	viewer,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { AttemptId } from "@earendil-works/pi-roam/v1/auth";
import { Machine } from "@earendil-works/pi-roam/v1/environments";
import { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { ModelProvider } from "@earendil-works/pi-roam/v1/providers";
import { messages } from "./messages.ts";
import {
	Allowed,
	App,
	Approvals,
	Bot,
	BotName,
	BotOverrides,
	BotSettings,
	ComposioApp,
	ConnectorApproval,
	Line,
	LoginId,
	MachineState,
	ManagedSettings,
	Piece,
	PlanId,
	PlanState,
	Program,
	ProviderUsage,
	Purpose,
	ROOM_MAX,
	Room,
	RoomMessage,
	Routine,
	Run,
	Secret,
	SecretName,
	SharedSettings,
	Side,
	Space,
	SpaceSource,
	TimeOrNull,
	Tint,
	Trigger,
	Visual,
	VisualKind,
	VisualTold,
} from "./model.ts";
import {
	HealthAsked,
	HealthTold,
	NotificationsAsked,
	NotificationsTold,
	PhoneKept,
	PhonePart,
	StatusTold,
	SummaryAsked,
	SummaryTold,
	WakeApp,
	Wakes,
} from "./phone/contract.ts";
import { blocklingsPlugin } from "./plugin.ts";
import type { RunStreak } from "./run-lines.ts";
import { Boards, Goal, GoalChange, GoalLog, Scene, Task, TaskChange, TaskEnd, TaskInput } from "./tasks/model.ts";
import { Began } from "./turns.ts";

/** The bots' section, with its tile on Home. */
export const BotsApp = blocklingsPlugin.app("bots");

/** The one place holding the bots and the connected apps. */
export const Home = blocklingsPlugin.workspace("home", { leaf: false, input: obj({}), showsThings: true });

/** A bot. Only the plugin makes one (`Hub.makeBot`). */
export const BotPlace = blocklingsPlugin.workspace("bot", {
	leaf: false,
	input: obj({ bot: str() }),
	showsThings: false,
});

/**
 * What a session is to its bot. `scribe` and `filer` are the two steps of settling a side chat (`sides.ts`): the first
 * sums it up and may use nothing, the second is the bot with its memory alone.
 */
export const Role = oneOf("main", "side", "background", "scribe", "filer", "none");
export type Role = Static<typeof Role>;

/** What a bot's session needs of it: who it is and its settings in effect. */
export const Profile = obj({
	bot: str(),
	name: str(),
	settings: BotSettings,
	/** Actions a person allowed for good, by tool name. */
	allowed: arr(str()),
	/** The connectors it has where the person set whether it asks first, by their MCP server. */
	connectors: arr(obj({ server: str(), approvals: Approvals })),
	/** Whether a person controls the computer now, so nothing of the bot's may touch it. */
	held: bool(),
	computer: str(),
	/** What the holding session is to the bot. */
	role: Role,
	/** The other bots of its group chats, each by its chat: whom it may write to. */
	peers: arr(obj({ room: str(), name: str(), session: str() })),
	/** Every session of those bots: what its agent to agent tools may name. */
	reach: arr(str()),
	/** Whether the person made it a Chief. */
	chief: bool(),
	/** What it may read of the person's phone (`phone/`). */
	phone: arr(PhonePart),
	/** For a Chief every other bot, for the others the Chiefs: whom it may write to without a group chat. */
	direct: arr(obj({ id: str(), name: str(), purpose: str(), session: str(), chief: bool() })),
});
export type Profile = Static<typeof Profile>;

/**
 * A bot's computer: a machine of its own beside This device, for what needs a screen. Only the plugin makes one, when
 * the bot first needs it, and only that bot's sessions have it.
 */
export const ComputerKind = blocklingsPlugin.thing("computer", {
	implements: Machine,
	version: 1,
	state: {},
	methods: {},
	ticks: {},
	input: obj({ bot: str() }),
});
export type ComputerId = IdOf<typeof ComputerKind>;

/** A worker's way to its bot's computer: how to start Pi's daemon there, which has the computer on first. */
export const ComputerTarget = blocklingsPlugin.remote("computer-target", {
	version: 1,
	params: { workspace: WorkspaceId, machine: str<ComputerId>() },
	hostAddress: () => Server(),
	admission: obj({}),
	methods: { command: method(obj({}), arr(str())) },
});

/**
 * A person's own plan at a maker, its models run by the maker's own program on this machine (`plan-runs.ts`): a model
 * provider as any other to Pi. Only the plugin makes one, once the person is signed in there.
 */
const planKind = (plan: PlanId) =>
	blocklingsPlugin.thing(plan, { implements: ModelProvider, version: 1, ticks: {}, input: obj({}) });
export const PLAN_KINDS = { claude: planKind("claude"), antigravity: planKind("antigravity") };

const At = int({ min: 0, max: 4000 });
/** A step on a computer's screen. Positions are pixels from the top left. */
export const ComputerStep = obj({
	do: oneOf("look", "open", "click", "move", "drag", "scroll", "type", "key", "wait"),
	x: opt(At),
	y: opt(At),
	/** Where a drag ends. */
	toX: opt(At),
	toY: opt(At),
	button: opt(oneOf("left", "middle", "right")),
	/** Clicks: 2 for a double click. */
	times: opt(int({ min: 1, max: 3 })),
	/** Turns of the wheel, down; up when negative. */
	turns: opt(int({ min: -30, max: 30 })),
	text: opt(str({ max: 20_000 })),
	/** Keys as X names them, joined with +: "ctrl+l", "Return". */
	keys: opt(str({ max: 80, pattern: "^[A-Za-z0-9_+ ]+$" })),
	url: opt(str({ max: 4000, pattern: "^https?://" })),
	seconds: opt(int({ min: 1, max: 30 })),
});
export type ComputerStep = Static<typeof ComputerStep>;

const Path = str({ min: 1, max: 500 });
const Text = str({ max: 100_000 });
const Hit = obj({ path: str(), line: int(), text: str() });

/** What the bot always starts a context with. */
export const Opening = obj({
	catalog: str(),
	soul: str(),
	user: str(),
	memory: str(),
	/** The other bots, by name and purpose. */
	others: arr(obj({ name: str(), purpose: str() })),
	/**
	 * The connected apps it may use; `use`: how, for one that is a program, else `""`; `here`: it is on the person's
	 * machine, not on the bot's computer.
	 */
	apps: arr(obj({ name: str(), use: str(), here: bool() })),
	/** The secrets it may use, by name, with the sites each is for. */
	secrets: arr(obj({ name: str(), sites: arr(str()) })),
});
export type Opening = Static<typeof Opening>;

export const RoutineInput = obj({
	title: str({ min: 1, max: 120 }),
	task: str({ min: 1, max: 8000 }),
	trigger: Trigger,
	/** The task on the person's board it serves. */
	forTask: opt(str()),
});

export const RoutineChange = obj({
	id: str(),
	title: opt(str({ min: 1, max: 120 })),
	task: opt(str({ min: 1, max: 8000 })),
	trigger: opt(Trigger),
	on: opt(bool()),
});

/** A bot as a Chief sees it. */
export const BotCard = obj({
	id: str(),
	session: str(),
	name: str(),
	purpose: str(),
	/** It is the one who asks. */
	you: bool(),
	chief: bool(),
	state: oneOf("working", "waiting", "stuck", "idle"),
	/** What its chat thinks with. */
	model: union([ModelChoice, nul()]),
	settings: BotSettings,
	routines: arr(obj({ id: str(), title: str(), on: bool(), nextAt: TimeOrNull, trigger: str() })),
	groups: arr(str()),
	connectors: arr(str()),
	sideChats: int(),
});
export type BotCard = Static<typeof BotCard>;

/** What a Chief changes of another bot, named by its id or name. */
export const BotChange = obj({
	bot: str(),
	name: opt(BotName),
	purpose: opt(Purpose),
	settings: opt(ManagedSettings),
});
const GroupName = str({ min: 1, max: 60 });
const GroupBots = arr(str(), { min: 2, max: ROOM_MAX });
export const GroupInput = obj({ name: GroupName, bots: GroupBots, lead: str() });
export const GroupChange = obj({
	group: str(),
	name: opt(GroupName),
	bots: opt(GroupBots),
	lead: opt(str()),
});

/** What a bot says of a space it makes or changes; `data` as JSON text. */
const SPACE_INPUT = {
	name: str({ min: 1, max: 60 }),
	emoji: str({ min: 1, max: 16 }),
	line: str({ max: 160 }),
	html: str({ min: 1, max: 500_000 }),
	data: str({ max: 500_000 }),
	source: SpaceSource,
};
export const SpaceInput = obj(SPACE_INPUT);
export const SpaceChange = obj({
	id: str(),
	name: opt(SPACE_INPUT.name),
	emoji: opt(SPACE_INPUT.emoji),
	line: opt(SPACE_INPUT.line),
	html: opt(SPACE_INPUT.html),
	/** Exact replacements in the page as it is, in order. */
	edits: opt(arr(obj({ old: str({ min: 1 }), new: str() }), { min: 1, max: 50 })),
	data: opt(SPACE_INPUT.data),
	source: opt(SpaceSource),
});
export const SpaceWhole = obj({ space: Space, html: str(), data: str(), saved: str() });

/** What a bot shows in its chat: a file on this machine, or a page of its own making. */
export const ShowInput = obj({
	title: str({ min: 1, max: 120 }),
	path: opt(str({ min: 1, max: 4000 })),
	html: opt(str({ min: 1, max: 500_000 })),
	height: opt(int({ min: 80, max: 2000 })),
});

export const ProfileKind = blocklingsPlugin.thing("profile", {
	version: 1,
	state: {
		profile: Profile,
		/** Its tasks as far as its hooks need them: whether it has one active, and those the person took off the board. */
		board: obj({ active: bool(), taken: arr(obj({ id: str(), title: str(), done: bool(), at: EpochMs })) }),
	},
	methods: {
		opening: method(obj({}), Opening),
		listMemory: method(obj({}), arr(obj({ path: str(), title: str() }))),
		readMemory: method(obj({ path: Path }), str()),
		searchMemory: method(obj({ query: str({ min: 1, max: 200 }) }), arr(Hit)),
		/** The notes and how they link, for `mapText`. */
		mapMemory: method(obj({}), arr(obj({ path: str(), title: str(), to: arr(str()), from: arr(str()) }))),
		remember: method(obj({ claim: str({ min: 1, max: 2000 }), source: str({ min: 1, max: 200 }) }), str()),
		writeMemory: method(obj({ path: Path, text: Text })),
		checkMemory: method(obj({}), arr(str())),
		/** Writes `soul.md`. The worker calls it only once a person approved the text (`SoulApproval`). */
		writeSoul: method(obj({ text: Text })),
		routines: method(obj({}), arr(Routine)),
		makeRoutine: method(RoutineInput, Routine),
		removeRoutine: method(obj({ id: str() })),
		/** The person's spaces, whichever bot made them. */
		spaces: method(obj({}), arr(Space)),
		readSpace: method(obj({ id: str() }), SpaceWhole),
		/** Makes one, its script run once; the space as it is then, with what went wrong. */
		makeSpace: method(SpaceInput, Space),
		changeSpace: method(SpaceChange, Space),
		removeSpace: method(obj({ id: str() })),
		/** Its open tasks on the person's board, all bots' for a Chief, and the person's goals. */
		boards: method(obj({}), Boards),
		addTask: method(TaskInput, Task),
		changeTask: method(TaskChange, Task),
		closeTask: method(TaskEnd, Task),
		setGoal: method(GoalChange, Goal),
		logGoal: method(GoalLog, Goal),
		/** What it uses now, for its figure on the board. */
		does: method(obj({ scene: Scene })),
		/** Shows a file or a page in the chat. */
		show: method(ShowInput, obj({ id: str(), kind: VisualKind })),
		/** What became of something it showed, where the person has it open. */
		shown: method(obj({ id: str() }), Visual),
		/** Ends the routine run this background session is on. */
		finish: method(obj({ outcome: str({ min: 1, max: 4000 }), tell: union([str({ min: 1, max: 8000 }), nul()]) })),
		/** Has the computer on, made first when there is none. */
		wakeComputer: method(obj({})),
		/** Runs a shell command on the bot's own computer. */
		runThere: method(
			obj({ command: str({ min: 1, max: 100_000 }), seconds: int({ min: 1, max: 600 }) }),
			obj({ code: int(), output: str() }),
		),
		/** One step on the computer's screen, and what it shows then, a JPEG. */
		act: method(obj({ step: ComputerStep }), obj({ image: bytes() })),
		/** Asks the person to take over the computer. */
		askTakeOver: method(obj({ why: str({ min: 1, max: 300 }) })),
		/** Has the plugin ask the bot to condense this chat: it is full, or an answer came in place of a fresh start. */
		askToCondense: method(obj({ why: oneOf("full", "fresh"), after: str() })),
		/** Keeps "always allow" for a tool, once a person answered so (`ActionApproval`). */
		allowAlways: method(obj({ tool: str() })),
		/** This chat's run is on what `began` it now, by which the group chat it is for shows it at work. */
		turn: method(obj({ began: arr(Began) })),
		/**
		 * Shows in the group chat what this session is about to send another bot's; `key`: once for each. Answers what that
		 * bot missed of the group chat, for the top of the message.
		 */
		sending: method(obj({ to: str(), text: str(), key: str(), began: arr(Began) }), str()),
		/** Whether what `sending` showed arrived; else it is taken back. */
		sent: method(obj({ to: str(), key: str(), arrived: bool() })),
		/** Shows what this chat answered in the group chat it is for, if any. */
		answered: method(obj({ text: str(), key: str(), began: arr(Began) })),
		/** Keeps what this chat answered as its line in the list. */
		spoke: method(obj({ text: str({ max: 200 }) })),
		/** Makes a bot, in the group chat too when asked for there; `room`: that chat's name, else `""`. */
		makeBot: method(
			obj({ name: BotName, purpose: Purpose }),
			obj({ name: BotName, room: str(), id: str(), session: str() }),
		),
		/** Removes another bot, by its name. */
		removeBot: method(obj({ name: BotName })),
		/** What the person's phone sent, each only for a bot that was given its connector. */
		phoneStatus: method(obj({}), StatusTold),
		phoneNotifications: method(NotificationsAsked, NotificationsTold),
		phoneHealth: method(HealthAsked, HealthTold),
		phoneHealthSummary: method(SummaryAsked, SummaryTold),
		// A Chief's alone, from here on.
		bots: method(obj({}), arr(BotCard)),
		/** A file of another bot's memory, or the list of them. */
		readOther: method(obj({ bot: str(), path: opt(Path) }), str()),
		changeOther: method(BotChange),
		makeOthersRoutine: method(obj({ bot: str(), routine: RoutineInput }), Routine),
		changeOthersRoutine: method(RoutineChange),
		/** `bot` and `title` have to be the routine's: they are what the person agreed to. */
		removeOthersRoutine: method(obj({ id: str(), bot: str(), title: str() })),
		makeGroup: method(GroupInput, Room),
		changeGroup: method(GroupChange),
		/** Gives a bot a connector, once a person agreed, or takes it away. */
		setConnector: method(obj({ connector: str(), bot: str(), on: bool() })),
		/** As `writeSoul`, another bot's: only once a person approved the text. */
		writeOthersSoul: method(obj({ bot: str(), text: Text })),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["profile", "board"], atLeast: viewer },
		use: {
			label: messages.message("tickUse"),
			for: "agents",
			gives: [
				"read",
				"opening",
				"listMemory",
				"readMemory",
				"searchMemory",
				"mapMemory",
				"remember",
				"writeMemory",
				"checkMemory",
				"writeSoul",
				"routines",
				"makeRoutine",
				"removeRoutine",
				"spaces",
				"readSpace",
				"makeSpace",
				"changeSpace",
				"removeSpace",
				"boards",
				"addTask",
				"changeTask",
				"closeTask",
				"setGoal",
				"logGoal",
				"does",
				"show",
				"shown",
				"finish",
				"wakeComputer",
				"runThere",
				"act",
				"askTakeOver",
				"askToCondense",
				"allowAlways",
				"turn",
				"sending",
				"sent",
				"answered",
				"spoke",
				"makeBot",
				"removeBot",
				"phoneStatus",
				"phoneNotifications",
				"phoneHealth",
				"phoneHealthSummary",
				"bots",
				"readOther",
				"changeOther",
				"makeOthersRoutine",
				"changeOthersRoutine",
				"removeOthersRoutine",
				"makeGroup",
				"changeGroup",
				"setConnector",
				"writeOthersSoul",
			],
			atLeast: participant,
		},
	},
	input: obj({ bot: str() }),
});
export type ProfileId = IdOf<typeof ProfileKind>;

/** Do this in a connected app, or not? Asked from the call it holds up. */
export const ActionApproval = blocklingsPlugin.request("action", {
	version: 1,
	input: obj({ bot: str(), app: str(), tool: str(), action: str(), details: str({ max: 20_000 }), always: bool() }),
	answer: obj({ allow: oneOf("once", "always", "no") }),
	answeredBy: { atLeast: participant },
	raisedBy: "agents",
	workerRaise: true,
	notice: false,
	title: messages.message("approveAction"),
	describe: ({ bot, app, action }) => `${bot} wants to use ${app}: ${action}`,
	waiting: "Waiting for your OK",
});

/** Change who the bot is, or not? */
export const SoulApproval = blocklingsPlugin.request("soul", {
	/** 2: `by` came. Pi takes no changed form under an old number (`test/forms.test.ts`). */
	version: 2,
	/** `by`: the Chief that proposes it, for another bot than itself. */
	input: obj({ bot: str(), before: Text, after: Text, by: opt(str()) }),
	answer: obj({ allow: bool() }),
	answeredBy: { atLeast: participant },
	raisedBy: "agents",
	workerRaise: true,
	notice: false,
	title: messages.message("approveSoul"),
	describe: ({ bot, by }) =>
		by === undefined ? `${bot} wants to change its soul.md` : `${by} wants to change ${bot}’s soul.md`,
	waiting: "Waiting for your OK",
	migrate: {
		input: (old) => old as { bot: string; before: string; after: string },
		answer: (old) => old as { allow: boolean },
	},
});

/** Asks the person for a secret (API key/token) via a masked card that seals it directly into BotSecrets. */
export const SecretRequest = blocklingsPlugin.request("secret", {
	version: 1,
	input: obj({ botId: str(), bot: str(), name: str(), sites: arr(str()), reason: str() }),
	answer: obj({ saved: bool() }),
	answeredBy: { atLeast: participant },
	raisedBy: "agents",
	workerRaise: true,
	notice: false,
	title: messages.message("approveSecret"),
	describe: ({ bot, name, sites }) =>
		sites.length > 0 ? `${bot} asked for ${name} (${sites.join(", ")})` : `${bot} asked for ${name}`,
	waiting: "Waiting for you to save it securely",
});

/** What a bot's computer is doing. */
export const ComputerState = obj({
	bot: str(),
	state: oneOf("none", "installing", "creating", "asleep", "queued", "starting", "awake", "held", "failed"),
	/** What is going on or went wrong, in words; `""`: nothing to add. */
	detail: str(),
	/** What the bot asks a person to take over for; `""`: nothing. */
	asks: str(),
});
export type ComputerState = Static<typeof ComputerState>;

const One = obj({ id: str() });

/** A way to a bot's screen, good for one use, and where its mouse is: the screen tells only once it moves. */
export const OpenedScreen = obj({ path: str(), mouse: opt(obj({ x: int(), y: int() })) });

/** Everything the page shows and does. */
export const Hub = blocklingsPlugin.remote("hub", {
	version: 11,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {
		/** The Blocklings place; `""` until `open` made it. */
		home: str(),
		bots: listOf(Bot),
		routines: listOf(Routine),
		runs: listOf(Run),
		rooms: listOf(Room),
		/** The bots that are Chiefs, by id. */
		chiefs: arr(str()),
		/** The side chats, newest first; the settled ones say what was kept of them. */
		sides: listOf(Side),
		/** The line under each chat in the list. */
		lines: listOf(Line),
		apps: listOf(App),
		allowed: listOf(Allowed),
		/** Where a person set for one connector whether a bot asks first. */
		connectorApprovals: listOf(ConnectorApproval),
		settings: SharedSettings,
		computers: map(ComputerState),
		/** The services a person made their own app at (`own-apps.ts`). */
		ownApps: obj({ github: bool(), google: bool() }),
		/** The connected apps signed in to through one of those, by id. */
		signedIn: arr(str()),
		/** The connected apps that came by themselves, by id: signed in as this machine is, or a server of this Pi's. */
		imported: map(oneOf("machine", "pi")),
		/** The apps used on this machine rather than on the bots' computers, by id. */
		onMachine: arr(str()),
		/** How the apps this machine may be signed in to stand, by the catalogue's id. */
		machine: map(MachineState),
		/** What the person connected at Composio (`composio.ts`), working or not. */
		composio: arr(ComposioApp),
		/** How what the person's phone sends stands. */
		phone: obj({ notifications: PhoneKept, health: PhoneKept }),
		/** Which apps' notifications wake a bot at once, and which bots. */
		wakes: Wakes,
		/** The secrets bots may use, without their values. */
		secrets: arr(Secret),
		/** Claude and Google on the person's own plan, by plan. */
		plans: map(PlanState),
		/** The pages bots made for the person, and those being brought up to date now. */
		spaces: listOf(Space),
		spacesBusy: arr(str()),
		/** What the connected providers say of their limits, and whether they are being asked now. */
		usage: arr(ProviderUsage),
		usageBusy: bool(),
		/** Whether this machine can run bot computers, and if not, why. */
		computerSupport: obj({ ok: bool(), why: str() }),
	},
	methods: {
		/** Makes what the section needs and isn't there yet. Safe to call at every opening. */
		open: method(obj({})),
		/**
		 * Makes a bot, with settings of its `own` if any. `model`: what it thinks with while neither those, the section nor
		 * Pi names one.
		 */
		makeBot: method(
			obj({
				name: BotName,
				piece: Piece,
				tint: Tint,
				purpose: Purpose,
				own: opt(BotOverrides),
				model: opt(union([ModelChoice, nul()])),
			}),
			Bot,
		),
		/** Has a bot just made write first; once, however often it is asked. */
		greet: method(One),
		/** Changes a bot; its settings (`own`) are replaced whole. */
		changeBot: method(
			obj({
				id: str(),
				name: opt(BotName),
				piece: opt(Piece),
				tint: opt(Tint),
				purpose: opt(Purpose),
				own: opt(BotOverrides),
			}),
		),
		/** Makes a bot a Chief, which may write to every bot and manage them, or no longer one. The person's act alone. */
		setChief: method(obj({ id: str(), on: bool() })),
		/** Removes a bot, its chat and its computer; its memory goes to `_archive/`. */
		removeBot: method(One),
		setSettings: method(SharedSettings),
		/** Has the bot save what matters and start with an empty context, its chat kept. */
		startFresh: method(One),

		/** Opens a side chat with a bot. */
		makeSide: method(obj({ bot: str() }), Side),
		/** Has a side chat summed up, what matters of it kept in the bot's memory, and puts it away; `gone`: it was empty. */
		settleSide: method(One, obj({ gone: bool() })),
		/** Puts a side chat away without any of that. */
		leaveSide: method(One),

		memoryFiles: method(obj({ bot: str() }), arr(obj({ path: str(), title: str() }))),
		readMemory: method(obj({ bot: str(), path: Path }), str()),
		writeMemory: method(obj({ bot: str(), path: Path, text: Text })),

		makeRoutine: method(
			obj({ bot: str(), title: str({ min: 1, max: 120 }), task: str({ min: 1, max: 8000 }), trigger: Trigger }),
			Routine,
		),
		changeRoutine: method(RoutineChange),
		removeRoutine: method(One),
		runRoutine: method(One),

		/** Says to a bot, as the person, what space they want. */
		askForSpace: method(obj({ bot: str(), wish: str({ min: 1, max: 4000 }) })),
		refreshSpace: method(One),
		removeSpace: method(One),
		/** Asks the providers for their limits; `now`: also when they were just asked. */
		lookAtUsage: method(obj({ now: bool() })),

		makeRoom: method(
			obj({ name: str({ min: 1, max: 60 }), bots: arr(str(), { min: 2, max: ROOM_MAX }), lead: str() }),
			Room,
		),
		changeRoom: method(
			obj({
				id: str(),
				name: opt(str({ min: 1, max: 60 })),
				bots: opt(arr(str(), { min: 2, max: ROOM_MAX })),
				lead: opt(str()),
			}),
		),
		removeRoom: method(One),
		say: method(obj({ room: str(), text: str({ min: 1, max: 20_000 }) })),
		stopRoom: method(One),

		/** Adds a catalogue app (or a custom address) as an MCP server the page then signs in to. */
		/** `url` or `program`: an MCP server of the person's own. A program runs on this machine, as the person. */
		connectApp: method(
			obj({ app: str(), name: opt(str({ min: 1, max: 60 })), url: opt(str({ max: 2000 })), program: opt(Program) }),
			App,
		),
		/** Keeps the person's own client at Google. Their app at GitHub is made by `startSignIn`. */
		setOwnApp: method(obj({ kind: lit("google"), id: str({ min: 1, max: 300 }), secret: str({ min: 1, max: 300 }) })),
		/** Begins signing in to a Google app or GitHub: the address to open. */
		startSignIn: method(obj({ app: str() }), obj({ url: str() })),
		/** Has a connected GitHub sign in as this machine is. */
		signInAsMachine: method(One),
		setAppBots: method(obj({ id: str(), bots: arr(str(), { max: 500 }) })),
		removeApp: method(One),

		/** For how many days what the phone sends of a part is kept; what is older goes at once. */
		keepPhone: method(obj({ part: PhonePart, days: int({ min: 1, max: 3650 }) })),
		/** Sets whether an app's notifications wake a bot, and which of them. */
		setWake: method(WakeApp),
		/** Chooses the bots they wake, of those that may read them. */
		setWakeBots: method(obj({ bots: arr(str(), { max: 500 }) })),

		/** Looks how the plans' programs stand on this machine. */
		lookAtPlans: method(obj({})),
		/** Connects a plan, installing and signing in as needed; `way`: the plan, or an API key's account. */
		connectPlan: method(obj({ plan: PlanId, way: oneOf("plan", "key"), again: bool() })),
		/** Hands the plan's program the code its maker's page showed. */
		finishPlan: method(obj({ plan: PlanId, code: str({ min: 1, max: 4000 }) })),
		cancelPlan: method(obj({ plan: PlanId })),
		disconnectPlan: method(obj({ plan: PlanId })),
		/** Makes a finished sign-in at a maker Pi signs in to itself the bots' model provider. */
		connectLogin: method(obj({ provider: LoginId, attempt: AttemptId })),
		disconnectLogin: method(obj({ provider: LoginId })),

		/** Keeps a secret; a new one without `id`. Without `value` a kept one keeps its own. */
		saveSecret: method(
			obj({
				id: opt(str()),
				name: SecretName,
				sites: arr(str({ min: 1, max: 253 }), { min: 1, max: 20 }),
				value: opt(str({ min: 1, max: 20_000 })),
			}),
			Secret,
		),
		setSecretBots: method(obj({ id: str(), bots: arr(str(), { max: 500 }) })),
		removeSecret: method(One),
		disallow: method(One),
		/** Whether a bot asks first in one connector; `null`: as it does elsewhere. The person's act alone. */
		setConnectorApproval: method(obj({ bot: str(), app: str(), approvals: union([Approvals, nul()]) })),

		/** Makes the computer if there is none and wakes it. */
		wakeComputer: method(obj({ bot: str() })),
		/** Opens an address in this machine's default browser, for a page shown on this machine. */
		openLink: method(obj({ url: str({ max: 8000, pattern: "^https?://" }) }), obj({ opened: bool() })),
		/** A single-use address for the screen of a computer that is on. */
		openScreen: method(obj({ bot: str() }), OpenedScreen),
		takeOver: method(obj({ bot: str() })),
		handBack: method(obj({ bot: str() })),
		sleepComputer: method(obj({ bot: str() })),
		/** Throws the computer's disk away; a new one is made when next needed. */
		resetComputer: method(obj({ bot: str() })),
	},
});

/** One room's messages, newest first. */
export const RoomChat = blocklingsPlugin.remote("room", {
	version: 3,
	params: { room: str() },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { messages: listOf(RoomMessage) },
	methods: {},
});

/** One space's page and data, for the frame that shows it. */
export const SpacePage = blocklingsPlugin.remote("space", {
	version: 1,
	params: { space: str() },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {
		/** As JSON text. */
		data: str(),
		saved: str(),
	},
	methods: {
		/** An address for one load of its page. */
		open: method(obj({}), obj({ path: str() })),
		/** Keeps what a press in the page changed: keys to their values, `null` to take one out, as JSON text. */
		save: method(obj({ change: str({ max: 200_000 }) })),
		/** What went wrong in its page. */
		trouble: method(obj({ version: int(), text: str({ max: 1000 }) })),
	},
});

/** Something a bot showed in its chat, for the card that shows it. */
export const VisualView = blocklingsPlugin.remote("visual", {
	version: 1,
	params: { visual: str() },
	hostAddress: () => Server(),
	admission: obj({}),
	/** `null`: it is gone. */
	state: { visual: union([Visual, nul()]) },
	methods: {
		/** An address it is read from for a day. */
		open: method(obj({}), obj({ path: str() })),
		tell: method(VisualTold),
	},
});

/** A quiet line in the chat for what the plugin asked of the bot: that it landed, that it starts afresh. */
export const MarkEntry = blocklingsPlugin.entry<{ readonly text: string }>("mark");

/** The entry what a person says in a group chat arrives in a bot's own chat with. */
export const GroupEntry = blocklingsPlugin.entry<{
	readonly room: string;
	readonly name: string;
	readonly text: string;
}>("group");

/** The entry a routine's news arrives in the main chat with, drawn folded. */
export const NewsEntry = blocklingsPlugin.entry<{
	readonly routine: string;
	readonly text: string;
	readonly at: EpochMs;
}>("news");

const RunLineItem = obj({
	id: str(),
	kind: oneOf("cron", "heartbeat", "hook"),
	title: str(),
	at: EpochMs,
	failed: bool(),
	said: str({ max: 600 }),
});

/** The line of a streak of routine runs in the main chat (`run-lines.ts`), drawn and never read by the model. */
export const RunEntry = blocklingsPlugin.entry<RunStreak>("run");

/** Adds a finished run's line to a bot's main chat, on the session's worker. */
export const RunLines = blocklingsPlugin.remote("run-lines", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	methods: { add: method(RunLineItem) },
});

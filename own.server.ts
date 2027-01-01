// The plugin's store as its server code holds it. It never leaves the server and checks no caller: the hub
// (`hub.ts`) and the profile (`profile.ts`) do.

import {
	arr,
	bool,
	bytes,
	EpochMs,
	int,
	map,
	method,
	nul,
	obj,
	oneOf,
	opt,
	queries,
	type Static,
	str,
	union,
	unknown,
} from "@earendil-works/pi-roam/v1";
import { ModelsRefreshedAt } from "@earendil-works/pi-roam/v1/providers";
import { ModelRows } from "@earendil-works/pi-roam/v1/server/providers";
import { ComputerState, OpenedScreen } from "./contract.ts";
import {
	Allowed,
	App,
	AppPatch,
	Approvals,
	Bot,
	BotPatch,
	ComposioApp,
	ConnectorApproval,
	Line,
	MachineAppId,
	MachineState,
	PlanId,
	PlanState,
	ProviderUsage,
	Room,
	RoomMessage,
	RoomPatch,
	Routine,
	RoutinePatch,
	Run,
	RunPatch,
	Secret,
	SecretName,
	SharedSettings,
	Side,
	SidePatch,
	SideState,
	Space,
	SpaceBody,
	SpacePatch,
	SpaceSource,
	Visual,
	VisualKind,
	VisualTold,
} from "./model.ts";
import { blocklingsPlugin } from "./plugin.ts";

/** Everything small enough to decide with at once: all but runs and room messages. */
export const Snapshot = obj({
	bots: arr(Bot),
	routines: arr(Routine),
	rooms: arr(Room),
	/** The bots that are Chiefs, by id. */
	chiefs: arr(str()),
	/** The side chats not settled yet. */
	sides: arr(Side),
	apps: arr(App),
	allowed: arr(Allowed),
	connectorApprovals: arr(ConnectorApproval),
	settings: SharedSettings,
	/** The Blocklings place; `""` until it is made. */
	home: str(),
});
export type Snapshot = Static<typeof Snapshot>;

const One = obj({ id: str() });

export const Store = blocklingsPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		bots: queries(Bot, { all: obj({}) }),
		routines: queries(Routine, { all: obj({}) }),
		runs: queries(Run, { recent: obj({}) }),
		rooms: queries(Room, { all: obj({}) }),
		sides: queries(Side, { recent: obj({}), open: obj({}) }),
		lines: queries(Line, { all: obj({}) }),
		roomMessages: queries(RoomMessage, { of: obj({ room: str() }) }),
		apps: queries(App, { all: obj({}) }),
		allowed: queries(Allowed, { all: obj({}) }),
		connectorApprovals: queries(ConnectorApproval, { all: obj({}) }),
		settings: queries(SharedSettings, { one: obj({}) }),
		homes: queries(str(), { one: obj({}) }),
		chiefs: queries(str(), { all: obj({}) }),

		read: method(obj({}), Snapshot),
		/** Each `put` writes a whole row, new or not. A change of one that exists goes through its `patch`. */
		putBot: method(Bot),
		/** Changes the fields given of a bot that exists, others kept; nothing for one that is gone. */
		patchBot: method(obj({ id: str(), set: BotPatch }), union([Bot, nul()])),
		/** Forgets a bot with its routines, runs, side chats, allowed actions and places in rooms. */
		dropBot: method(One),
		/** Makes a bot a Chief or no longer one. Only the person's page asks for it (`chief.ts`). */
		setChief: method(obj({ id: str(), on: bool() })),
		putRoutine: method(Routine),
		patchRoutine: method(obj({ id: str(), set: RoutinePatch }), union([Routine, nul()])),
		dropRoutine: method(One),
		putRun: method(Run),
		/** Queues a run, or adds its cause to one of the same routine and bot that is still queued. */
		joinRun: method(Run),
		patchRun: method(obj({ id: str(), set: RunPatch }), union([Run, nul()])),
		/** The runs with something left to do for the plugin, oldest first. */
		openRuns: method(obj({}), arr(Run)),
		/** The newest run of `routine` by `bot` in the two weeks before `before`. */
		lastRun: method(obj({ routine: str(), bot: str(), before: EpochMs }), union([Run, nul()])),
		putRoom: method(Room),
		patchRoom: method(obj({ id: str(), set: RoomPatch }), union([Room, nul()])),
		dropRoom: method(One),
		putSide: method(Side),
		/** Changes a side chat that exists; with `from`, only while it is in that state. */
		patchSide: method(obj({ id: str(), from: opt(SideState), set: SidePatch }), union([Side, nul()])),
		dropSide: method(One),
		/** A chat's newest line. */
		putLine: method(Line),
		/** Writes a chat's line only if it has none. */
		fillLine: method(Line),
		/** The sessions that have a line. */
		lined: method(obj({}), arr(str())),
		/** What a bot's chat is on now came from `room`; `""`: from no room. */
		turn: method(obj({ bot: str(), room: str() })),
		/** A member was told of everything up to message `seq`. */
		caughtUp: method(obj({ room: str(), bot: str(), seq: int() })),
		/** Adds a message to a room, numbered after its newest; once for an `id`. */
		say: method(
			obj({ id: str(), room: str(), from: str(), name: str(), to: arr(str()), own: bool(), text: str() }),
			RoomMessage,
		),
		/** Takes back a message that went nowhere. */
		unsay: method(One),
		/** A room's messages after number `after`, oldest first. */
		said: method(obj({ room: str(), after: int() }), arr(RoomMessage)),
		/** Adds an app unless its catalogue app or its server is there already; the one there then. */
		addApp: method(App, App),
		patchApp: method(obj({ id: str(), set: AppPatch }), union([App, nul()])),
		dropApp: method(One),
		allow: method(obj({ bot: str(), tool: str() })),
		disallow: method(One),
		/** Whether a bot asks first in one connector; `null`: as it does elsewhere. Only the person's page asks for it. */
		setConnectorApproval: method(obj({ bot: str(), app: str(), approvals: union([Approvals, nul()]) })),
		putSettings: method(SharedSettings),
		putHome: method(obj({ workspace: str() })),
		/** Drops ended runs older than `before`. */
		sweepRuns: method(obj({ before: EpochMs })),
	},
});

/** The person's own apps at Google and GitHub, and the sign-ins made through them (`own-apps.ts`). */
export const OwnApps = blocklingsPlugin.local("own-apps", {
	version: 1,
	params: {},
	members: {
		made: obj({ github: bool(), google: bool() }),
		/** The connected apps with a sign-in kept, by id. */
		signedIn: arr(str()),
		/** Those whose sign-in is this machine's, also once it is signed out. */
		machine: arr(str()),
		/** Counts the times this machine's sign-in was another one. */
		renewed: int(),
		setGoogle: method(obj({ id: str(), secret: str() })),
		start: method(obj({ app: str(), origin: str() }), obj({ url: str() })),
		/** The page origin a sign-in under way began at; `""`: none by that state. */
		flow: method(obj({ state: str() }), obj({ origin: str() })),
		/** GitHub made the person's app: keeps it and answers where to go on; `""`: it couldn't. */
		madeGithub: method(obj({ state: str(), code: str() }), obj({ url: str() })),
		/** The browser came back with a code. */
		finish: method(obj({ state: str(), code: str() }), obj({ ok: bool() })),
		/** Gives an app this machine's sign-in as it is now; `ok`: there is one. */
		fromMachine: method(obj({ id: str(), app: MachineAppId }), obj({ ok: bool() })),
		/** Drops an app's sign-in. */
		forget: method(One),
		/** The bearer token of a catalogue app, renewed when it runs out; `""`: signed out. */
		token: method(obj({ app: str() }), obj({ access: str() })),
	},
});

/** Connectors found on this machine and in this Pi (`imports.ts`). */
export const Imports = blocklingsPlugin.local("imports", {
	version: 1,
	params: {},
	members: {
		/** How the machine's apps stand, by the catalogue's id; one not looked at yet is left out. */
		here: map(MachineState),
		/** The connected apps that came by themselves, by id: signed in as this machine is, or a server of this Pi's. */
		from: map(oneOf("machine", "pi")),
		/** The apps bots use on this machine rather than on their own computers, by id. */
		onMachine: arr(str()),
		/** What the person connected at Composio, as this machine's `composio` program says. */
		composio: arr(ComposioApp),
		/** Looks for all of them now, and adds what is new. */
		look: method(obj({})),
		/** A person removes a connected app: it isn't added again by itself. Called before it goes. */
		leave: method(One),
		/** A connected app is gone. */
		gone: method(One),
		/** A person has a connected GitHub sign in as this machine is. */
		use: method(One),
	},
});

/** Keys the bots may use but never see (`secrets.ts`). */
export const BotSecrets = blocklingsPlugin.local("bot-secrets", {
	version: 1,
	params: {},
	members: {
		list: arr(Secret),
		/** `id` `""`: a new one. `value` `""`: the one kept already. */
		save: method(obj({ id: str(), name: SecretName, sites: arr(str()), value: str() }), Secret),
		setBots: method(obj({ id: str(), bots: arr(str()) })),
		drop: method(One),
		/** A bot's secrets with their values: for the computer engine alone. */
		of: method(obj({ bot: str() }), arr(obj({ name: str(), sites: arr(str()), value: str() }))),
	},
});

/** The bots' computers on this machine (`computers.ts`). */
export const Computers = blocklingsPlugin.local("computers", {
	version: 1,
	params: {},
	members: {
		/** By bot; one that never had a computer is left out. */
		states: map(ComputerState),
		support: obj({ ok: bool(), why: str() }),
		/** Has a bot's computer on, made first when it has none; refused while a person has it. */
		wake: method(obj({ bot: str() })),
		/** `wake` for a person: not waited for, and theirs also while they have it. */
		start: method(obj({ bot: str() })),
		sleep: method(obj({ bot: str() })),
		/** A person takes the screen and keyboard, until `handBack`; the bot stops what it is doing. */
		takeOver: method(obj({ bot: str() })),
		handBack: method(obj({ bot: str() })),
		/** The bot asks a person to take over; `why` shows beside the bot until someone does. */
		ask: method(obj({ bot: str(), why: str() })),
		/** Throws a bot's computer and its disk away. */
		reset: method(obj({ bot: str() })),
		/** One step on the screen (`ComputerStep` as JSON), and what it shows then, a JPEG. */
		act: method(obj({ bot: str(), step: str() }), obj({ image: bytes() })),
		/** Runs a shell command there as the bot, for so many seconds at most; what it printed. */
		run: method(obj({ bot: str(), command: str(), seconds: int() }), obj({ code: int(), output: str() })),
		/** How Pi's daemon in a computer is started. */
		command: method(obj({ machine: str() }), obj({ bot: str(), command: arr(str()) })),
		/** Has a computer that is on follow what its bot was given: secrets, and apps installed there. Not waited for. */
		refresh: method(obj({ bot: str() })),
		/** A single-use address for a bot's screen. */
		screen: method(obj({ bot: str() }), OpenedScreen),
		/** Someone used it just now. */
		touch: method(obj({ bot: str() })),
	},
});

/** Claude and Google on the person's own plan (`plans.ts`). */
export const Plans = blocklingsPlugin.local("plans", {
	version: 1,
	params: {},
	members: {
		/** By plan. */
		states: map(PlanState),
		claude: ModelRows,
		antigravity: ModelRows,
		refreshedAt: map(ModelsRefreshedAt),
		/** Looks again how each program stands. */
		look: method(obj({})),
		/** Installs what is missing, signs in unless that is done (`again`: anew), and offers the models. Not waited for. */
		connect: method(obj({ plan: PlanId, way: oneOf("plan", "key"), again: bool() })),
		/** The code the maker's page showed the person. */
		code: method(obj({ plan: PlanId, code: str() })),
		cancel: method(obj({ plan: PlanId })),
		/** Takes the models from the bots. The program stays, signed in. */
		disconnect: method(obj({ plan: PlanId })),
		/** The provider was deleted. */
		gone: method(obj({ plan: PlanId, thing: str() })),
		refresh: method(obj({ plan: PlanId })),
		definition: method(obj({ plan: PlanId, model: str() }), unknown()),
	},
});

/** The pages bots make for the person (`spaces.ts`). Data and what was saved go as JSON text. */
export const Spaces = blocklingsPlugin.local("spaces", {
	version: 1,
	params: {},
	members: {
		rows: queries(Space, { all: obj({}) }),
		bodies: queries(SpaceBody, { one: obj({ id: str() }) }),
		/** Those being brought up to date now. */
		busy: arr(str()),
		list: method(obj({}), arr(Space)),
		read: method(One, obj({ space: Space, body: SpaceBody })),
		make: method(
			obj({
				bot: str(),
				name: str(),
				emoji: str(),
				line: str(),
				source: SpaceSource,
				html: str(),
				data: str(),
			}),
			Space,
		),
		/** Changes what is given of a space, the rest kept. */
		change: method(
			obj({ id: str(), set: opt(SpacePatch), html: opt(str()), data: opt(str()), saved: opt(str()) }),
			Space,
		),
		/** Puts the keys of `change` into what the person's presses in a page kept; `null` takes one out. */
		save: method(obj({ id: str(), change: str() })),
		drop: method(One),
		/** Brings its data up to date: a script's is there once this answers, a routine is only set off. */
		refresh: method(One),
		/** Sets off the scripts whose time came. */
		due: method(obj({})),
		/** An address for a frame of its page, good for one load. */
		ticket: method(One, obj({ path: str() })),
		/** The space a ticket was for; `""`: none, or used. */
		redeem: method(obj({ ticket: str() }), One),
	},
});

/** What bots showed in their chats (`visuals.ts`). */
export const Visuals = blocklingsPlugin.local("visuals", {
	version: 1,
	params: {},
	members: {
		rows: queries(Visual, { one: obj({ id: str() }) }),
		read: method(One, Visual),
		/** Keeps a copy of the file at `path`, or `html` as a page. */
		make: method(
			obj({ bot: str(), title: str(), height: int(), path: opt(str()), html: opt(str()) }),
			obj({ id: str(), kind: VisualKind }),
		),
		/** Keeps what it told where it was open. */
		tell: method(obj({ id: str(), told: VisualTold })),
		/** Forgets all a bot showed. */
		dropBot: method(obj({ bot: str() })),
		/** An address it is read from for a day. */
		ticket: method(One, obj({ path: str() })),
	},
});

/** What the connected providers say of their limits (`usage.ts`). */
export const Usage = blocklingsPlugin.local("usage", {
	version: 1,
	params: {},
	members: {
		all: arr(ProviderUsage),
		busy: bool(),
		/** Asks them, unless that was done a moment ago (`now`: also then); answered once they did. */
		look: method(obj({ now: bool() })),
	},
});

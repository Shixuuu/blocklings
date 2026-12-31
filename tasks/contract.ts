// The two boards of the main page as the page reads and changes them, for the Pi's owners. Each change answers a token
// that takes it back for a minute. Data only.

import { bool, listOf, map, method, obj, opt, Server, str } from "@earendil-works/pi-roam/v1";
import { blocklingsPlugin } from "../plugin.ts";
import { Goal, GoalChange, GoalLog, Scene, Task, TaskTitle } from "./model.ts";

const Undo = obj({ undo: str() });

export const TaskBoard = blocklingsPlugin.remote("task-board", {
	version: 3,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {
		tasks: listOf(Task),
		goals: listOf(Goal),
		/** What each bot was last seen to use, by bot. */
		doing: map(Scene),
	},
	methods: {
		/** Marks a task done, or puts it away without. */
		endTask: method(obj({ id: str(), done: bool() }), Undo),
		moveTask: method(obj({ id: str(), active: bool() }), Undo),
		editTask: method(
			obj({ id: str(), title: opt(TaskTitle), note: opt(str({ max: 4000 })), bot: opt(str()), goal: opt(str()) }),
			Undo,
		),
		/** Says to the bot, as the person, what a task waits for; it goes on in its chat. */
		answerTask: method(obj({ id: str(), text: str({ min: 1, max: 4000 }) }), Undo),
		/** Takes a task that ended up again. */
		reopenTask: method(obj({ id: str() }), Undo),
		/** Makes a goal, or changes the one of this `id`. */
		setGoal: method(GoalChange, Undo),
		logGoal: method(GoalLog, Undo),
		/** Forgets a goal that was put away, for good. */
		dropGoal: method(obj({ id: str() })),
		undo: method(obj({ undo: str() })),
	},
});

/** The ids the phone's widgets know the boards by, among the spaces. */
export const BOARD_WIDGETS = { tasks: "tasks", goals: "goals" } as const;

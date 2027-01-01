// What the server keeps for the runs that begin by themselves: the person's settings, which model each open run is on,
// which providers failed just now, and how often each bot looked at its tasks today.

import {
	arr,
	EpochMs,
	type FacetHost,
	int,
	invalid,
	map,
	method,
	obj,
	type PiRoamPrincipal,
	type Reference,
	str,
} from "@earendil-works/pi-roam/v1";
import { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { admitOwner } from "@earendil-works/pi-roam/v1/server";
import { dayOf } from "../memory.ts";
import { TimeOrNull } from "../model.ts";
import { Store } from "../own.server.ts";
import { blocklingsPlugin } from "../plugin.ts";
import { Automation, AutomationSettings, FIRST_AUTOMATION, RoutineModelInput } from "./contract.ts";

/** How an open run stands with its models (`chain.ts`). */
const Trying = obj({
	chain: arr(ModelChoice),
	step: int({ min: 0 }),
	spent: arr(str()),
	/** When the model it is on was asked. */
	at: EpochMs,
	/** Until when it rests before the next is asked; `null`: it doesn't. */
	rests: TimeOrNull,
});

const Kept = blocklingsPlugin.document("automation", {
	version: 1,
	schema: obj({
		settings: Automation,
		/** By run. */
		tries: map(Trying),
		/** The looks at tasks of the day `day`, by bot. */
		day: str(),
		looks: map(int()),
	}),
	initial: () => ({ settings: FIRST_AUTOMATION, tries: {}, day: "", looks: {} }),
	persist: true,
	checkpointWhen: () => true,
});

const RoutineModelsDoc = blocklingsPlugin.document("routine-models", {
	version: 1,
	schema: obj({ models: map(ModelChoice) }),
	initial: () => ({ models: {} }),
	persist: true,
	checkpointWhen: () => true,
});

export const AutoBook = blocklingsPlugin.local("auto-book", {
	version: 1,
	params: {},
	members: {
		settings: Automation,
		/** By routine: the model it begins with, before those of every run. */
		routineModels: map(ModelChoice),
		tries: map(Trying),
		/** By provider: until when it is passed over. */
		resting: map(int()),
		/** By bot, today's. */
		looks: map(int()),
		set: method(Automation),
		setRoutineModel: method(RoutineModelInput),
		put: method(obj({ run: str(), trying: Trying })),
		drop: method(obj({ run: str() })),
		failed: method(obj({ provider: str(), until: int() })),
		looked: method(obj({ bot: str() })),
	},
});
export type AutoBookRef = Reference<typeof AutoBook>;

export function serveAutomation(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(AutoBook, (_params, self) => {
		const kept = self.document(Kept);
		const store = self.get(Store, {});
		const routineModels = self.document(RoutineModelsDoc);
		const resting = self.writable<Readonly<Record<string, number>>>({});
		return {
			settings: self.derive([kept], ([{ settings }]) => settings),
			routineModels: self.derive([routineModels], ([{ models }]) => models),
			tries: self.derive([kept], ([{ tries }]) => tries),
			resting: self.derive([resting], ([now]) => ({ ...now })),
			looks: self.derive([kept], ([{ day, looks }]) => (day === dayOf(new Date()) ? looks : {})),
			set: async (settings, ctx) => {
				await kept.change((draft) => {
					draft.settings = settings;
				}, ctx);
				return null;
			},
			setRoutineModel: async ({ routine, model }, ctx) => {
				const there = new Set((await store.read({}, ctx)).routines.map(({ id }) => id));
				if (!there.has(routine)) throw invalid("args", "This routine is gone.");
				await routineModels.change((draft) => {
					// Those of routines deleted since go with it.
					for (const id of Object.keys(draft.models)) if (!there.has(id)) delete draft.models[id];
					if (model === null) delete draft.models[routine];
					else draft.models[routine] = model;
				}, ctx);
				return null;
			},
			put: async ({ run, trying }, ctx) => {
				await kept.change((draft) => {
					draft.tries[run] = trying;
				}, ctx);
				return null;
			},
			drop: async ({ run }, ctx) => {
				if (kept.value.tries[run] === undefined) return null;
				await kept.change((draft) => {
					delete draft.tries[run];
				}, ctx);
				return null;
			},
			failed: async ({ provider, until }) => {
				resting.set({ ...resting.value, [provider]: until });
				return null;
			},
			looked: async ({ bot }, ctx) => {
				const today = dayOf(new Date());
				await kept.change((draft) => {
					if (draft.day !== today) {
						draft.day = today;
						draft.looks = {};
					}
					draft.looks[bot] = (draft.looks[bot] ?? 0) + 1;
				}, ctx);
				return null;
			},
		};
	});

	host.serve(
		AutomationSettings,
		(_params, _principal, _admitted, self) => {
			const book = self.get(AutoBook, {});
			return {
				settings: book.settings,
				routineModels: book.routineModels,
				set: (settings, ctx) => book.set(settings, ctx),
				setRoutineModel: (args, ctx) => book.setRoutineModel(args, ctx),
			};
		},
		{ admit: admitOwner },
	);
}

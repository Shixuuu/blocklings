// How the bots work by themselves, as the page reads and sets it, for the Pi's owners. No bot may. Data only.

import { arr, bool, method, nul, obj, Server, type Static, union } from "@earendil-works/pi-roam/v1";
import { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { blocklingsPlugin } from "../plugin.ts";
import { MODELS_MAX } from "./chain.ts";

export const Automation = obj({
	/** What runs that begin by themselves think with, in order; `null`: `WANTED`; none: what each bot talks with. */
	models: union([arr(ModelChoice, { max: MODELS_MAX }), nul()]),
	/** Whether bots look by themselves at tasks that stand still (`tasks/follow.ts`). */
	checkIns: bool(),
});
export type Automation = Static<typeof Automation>;
export const FIRST_AUTOMATION: Automation = { models: null, checkIns: true };

export const AutomationSettings = blocklingsPlugin.remote("automation", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { settings: Automation },
	methods: { set: method(Automation) },
});

// The plugin on the page: the Bots app, its tile on Home, its lines in a chat, and the forms of what bots ask.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { appView, requestForm, SmartToyIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { homePart } from "@earendil-works/pi-roam/v1/web/home";
import { entryRenderer } from "@earendil-works/pi-roam/v1/web/transcript";
import { BotsAppView } from "./app.tsx";
import { ActionApproval, BotsApp, MarkEntry, NewsEntry, PLAN_KINDS, ProfileKind, SoulApproval } from "./contract.ts";
import { MarkLine, NewsLine } from "./entries.tsx";
import { BotsTile } from "./home-tile.tsx";
import { messages } from "./messages.ts";
import { PLANS } from "./model.ts";
import { PLAN_READ, PlanSettings, planIcon } from "./plans-part.tsx";
import { blocklingsPlugin } from "./plugin.ts";
import { ActionForm, SoulForm } from "./requests.tsx";
import { botsRoute } from "./route.ts";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	appView(self, {
		id: BotsApp,
		title: messages.message("app"),
		icon: SmartToyIcon,
		component: BotsAppView,
		route: botsRoute,
	});
	homePart(self, { slot: "tile", part: blocklingsPlugin.id("bots"), component: BotsTile });
	thingPage(self, ProfileKind, {
		title: messages.message("profile"),
		icon: SmartToyIcon,
		views: [],
		configuration: true,
	});
	for (const plan of PLANS)
		thingPage(self, PLAN_KINDS[plan], {
			title: messages.message(plan),
			icon: planIcon(plan),
			views: [],
			settings: { component: PlanSettings, read: PLAN_READ },
		});
	entryRenderer(self, NewsEntry, NewsLine);
	entryRenderer(self, MarkEntry, MarkLine);
	requestForm(self, ActionApproval, ActionForm, { icon: SmartToyIcon });
	requestForm(self, SoulApproval, SoulForm, { icon: SmartToyIcon });
});

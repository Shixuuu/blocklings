// The plugin on the page: the Bots app, its tile on Home, its lines in a chat, and the forms of what bots
// ask; Tailscale's Settings; notifications; and the movement between states, in every app.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { appView, LanIcon, pageHold, requestForm, SmartToyIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { homePart } from "@earendil-works/pi-roam/v1/web/home";
import { preferenceSection } from "@earendil-works/pi-roam/v1/web/preferences";
import { PublicAddressParts } from "@earendil-works/pi-roam/v1/web/things";
import { composerPart, entryRenderer, toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { BellIcon } from "./alerts/bell.tsx";
import { AlertsHold } from "./alerts/page.tsx";
import { AlertsSection } from "./alerts/settings.tsx";
import { BotsAppView } from "./app.tsx";
import {
	ActionApproval,
	BotsApp,
	GroupEntry,
	MarkEntry,
	NewsEntry,
	PLAN_KINDS,
	ProfileKind,
	RunEntry,
	SecretRequest,
	SoulApproval,
} from "./contract.ts";
import { GroupLine, MarkLine, NewsLine } from "./entries.tsx";
import { FoldHold } from "./fold/here.ts";
import { BotsTile } from "./home-tile.tsx";
import { MEMORY_CARD } from "./memory-card.tsx";
import { messages } from "./messages.ts";
import { PLANS } from "./model.ts";
import { Motion } from "./motion/motion.ts";
import { PhoneHold } from "./phone/page.tsx";
import { PLAN_READ, PlanSettings, planIcon } from "./plans-part.tsx";
import { blocklingsPlugin } from "./plugin.ts";
import { ActionForm, SecretForm, SoulForm } from "./requests.tsx";
import { botsRoute } from "./route.ts";
import { RunLine } from "./run-line.tsx";
import { TailscaleKind } from "./tailscale/contract.ts";
import { messages as tailscaleMessages } from "./tailscale/messages.ts";
import { TailscaleOffer } from "./tailscale/offer.tsx";
import { PhoneIcon, PhoneSection } from "./tailscale/phone-section.tsx";
import { SETTINGS_READ, TailscaleSettings } from "./tailscale/settings.tsx";
import { ComposerMic, TalkHold } from "./talk/page.tsx";
import { SHOW_CARD } from "./visual-card.tsx";
import { SHOW } from "./visual-frame.ts";
import { WidgetsHold } from "./widgets/phone.ts";

export default defineFacet((_host, self) => {
	self.contribute(Translations, [...messages.translations, ...tailscaleMessages.translations]);
	appView(self, {
		id: BotsApp,
		// So a phone’s bot chat can do without the top bar (app.tsx).
		chrome: "app",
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
	thingPage(self, TailscaleKind, {
		title: tailscaleMessages.message("kindTitle"),
		icon: LanIcon,
		// A press opens its Settings: it has no view of its own.
		views: [],
		configuration: true,
		settings: { component: TailscaleSettings, read: SETTINGS_READ },
	});
	self.contribute(PublicAddressParts, [
		{ slot: "invite", part: blocklingsPlugin.id("invite-offer"), order: 10, component: TailscaleOffer },
		{ slot: "device", part: blocklingsPlugin.id("device-offer"), order: 10, component: TailscaleOffer },
	]);
	pageHold(self, FoldHold);
	pageHold(self, Motion);
	pageHold(self, AlertsHold);
	pageHold(self, WidgetsHold);
	pageHold(self, PhoneHold);
	pageHold(self, TalkHold);
	composerPart(self, { slot: "controls", part: blocklingsPlugin.id("dictate"), component: ComposerMic });
	preferenceSection(self, {
		name: "phone",
		title: tailscaleMessages.message("phoneTitle"),
		icon: PhoneIcon,
		component: PhoneSection,
	});
	preferenceSection(self, {
		name: "notifications",
		title: messages.message("notifications"),
		icon: BellIcon,
		component: AlertsSection,
	});
	entryRenderer(self, NewsEntry, NewsLine);
	entryRenderer(self, MarkEntry, MarkLine);
	entryRenderer(self, RunEntry, RunLine);
	entryRenderer(self, GroupEntry, GroupLine);
	toolCard(self, SHOW, SHOW_CARD);
	for (const tool of ["remember", "write_memory", "propose_soul"]) toolCard(self, tool, MEMORY_CARD);
	requestForm(self, ActionApproval, ActionForm, { icon: SmartToyIcon });
	requestForm(self, SoulApproval, SoulForm, { icon: SmartToyIcon });
	// What was typed outlasts a refresh of the card.
	requestForm(self, SecretRequest, SecretForm, { icon: SmartToyIcon, keepDraft: true });
});

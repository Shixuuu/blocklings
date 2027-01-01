// The plugin on the server.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { serveRequestTypes, workspaceServer } from "@earendil-works/pi-roam/v1/server";
import { ModelDefinitions } from "@earendil-works/pi-roam/v1/server/providers";
import { serveAlerts } from "./alerts/serve.ts";
import { serveAndroidApp } from "./android-app.ts";
import { serveAutomation } from "./auto/book.ts";
import { serveComputerTarget } from "./computer-target.ts";
import { serveComputers } from "./computers.ts";
import { ActionApproval, BotPlace, BotsApp, Home, ProfileKind, SecretRequest, SoulApproval } from "./contract.ts";
import { serveHub, serveSpacePage } from "./hub.ts";
import { serveImports } from "./imports.ts";
import { Memory } from "./memory.ts";
import { serveOwnApps } from "./own-apps.ts";
import { servePhone } from "./phone/serve.ts";
import { PLAN_DEFINITIONS, servePlans } from "./plans.ts";
import { serveProfile } from "./profile.ts";
import { serveRoutines } from "./routines.ts";
import { serveSecrets } from "./secrets.ts";
import { serveSides } from "./sides.ts";
import { serveSpaces } from "./spaces.ts";
import { serveStore } from "./store.ts";
import { serveTailscale } from "./tailscale/serve.ts";
import { serveTalk } from "./talk/serve.ts";
import { serveTasks } from "./tasks/book.ts";
import { serveUsage } from "./usage.ts";
import { serveVisuals } from "./visuals.ts";
import { serveWebhooks } from "./webhook.ts";
import { serveWidgets } from "./widgets/serve.ts";

export default defineFacet((host, self) => {
	const memory = new Memory();
	serveStore(host);
	serveOwnApps(host);
	serveImports(host);
	serveSecrets(host);
	serveComputers(host);
	serveComputerTarget(host);
	servePlans(host);
	self.contribute(ModelDefinitions, PLAN_DEFINITIONS);
	serveSpaces(host);
	serveSides(host);
	serveVisuals(host);
	serveTasks(host);
	serveAutomation(host);
	serveUsage(host);
	serveProfile(host, memory);
	serveHub(host, memory);
	serveSpacePage(host);
	serveRoutines(host, memory);
	serveWebhooks(host);
	serveTailscale(host);
	serveAndroidApp(host);
	serveAlerts(host);
	serveWidgets(host);
	servePhone(host);
	serveTalk(host);
	serveRequestTypes(self, [ActionApproval, SoulApproval, SecretRequest]);
	workspaceServer(host, Home, { making: async () => ({ opensWith: { kind: "app", app: BotsApp } }) });
	workspaceServer(host, BotPlace, {
		// The profile comes with the place in one commit, and goes only with it.
		making: async ({ input }) => ({
			showsThings: false,
			opensWith: { kind: "app", app: BotsApp },
			things: [{ kind: ProfileKind, name: "Profile", input: { bot: input.bot }, fixed: true }],
		}),
	});
});

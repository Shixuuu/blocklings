// Secure secret request tool (`ask_secret`): raises a masked SecretRequest card in chat and Inbox.
// The person's value goes directly from the UI form into BotSecrets (sealed); the request answer only says whether it
// was saved, so the secret never enters the transcript, model context, request record, or logs.

import { arr, obj, str } from "@earendil-works/pi-roam/v1";
import {
	RequestSettled,
	type RequestSettledValue,
	raiseAsAgents,
	withRequestInvocation,
} from "@earendil-works/pi-roam/v1/worker";
import { defineTool, type HarnessTool } from "@earendil-works/pi-roam/v1/worker/harness";
import { type Profile, SecretRequest } from "./contract.ts";
import { SecretName } from "./model.ts";
import { nameOf, sitesOf } from "./secret-names.ts";

const text = (value: string) => ({ output: [{ type: "text" as const, text: value }] });

const savedBy = ({ status, result }: RequestSettledValue): boolean =>
	status === "resolved" && typeof result === "object" && result !== null && "saved" in result && result.saved === true;

export function secretTools(profile: Profile): HarnessTool[] {
	return [
		defineTool({
			name: "ask_secret",
			direct: true,
			callers: ["model"],
			scope: "main",
			description:
				"Ask the person for an API key or token through a masked card in chat and Inbox. " +
				"The value is saved securely and sealed for your computer proxy; you never see it.",
			parameters: obj({
				name: SecretName,
				sites: arr(str({ min: 1, max: 200 }), { min: 1, max: 20 }),
				reason: str({ min: 1, max: 500 }),
			}),
			replay: "safe",
			execute: async (args, api, context) => {
				const checkpoint = api.checkpoint as { readonly request: string } | undefined;
				if (checkpoint !== undefined) {
					const settled = await api.readSignal(RequestSettled, checkpoint.request, context);
					const saved = settled?.kind === "value" && savedBy(settled.value);
					return text(saved ? "Saved and kept private." : "Not saved.");
				}
				// What the person couldn't save is refused here, before they are asked to type anything.
				const [name, sites] = [nameOf(args.name), sitesOf(args.sites)];
				const gated = withRequestInvocation(
					{ conversationId: api.conversationId, callId: api.callId, taskId: api.taskId },
					context,
				);
				const receipt = await raiseAsAgents(
					SecretRequest,
					{
						input: {
							botId: profile.bot,
							bot: profile.name,
							name,
							sites,
							reason: args.reason,
						},
						why: args.reason,
					},
					gated,
				);
				if (receipt.status !== "open" && receipt.status !== "resolved") return text("Not saved.");
				return {
					kind: "sleep" as const,
					checkpoint: { request: receipt.request },
					signals: [RequestSettled.key(receipt.request)],
				};
			},
		}),
	];
}

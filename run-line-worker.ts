// Puts a run's line into a bot's main chat: an entry that is drawn and never read by the model, so the bot isn't woken.

import {
	type Admit,
	allow,
	constant,
	deny,
	type FacetHost,
	forbidden,
	type PiRoamPrincipal,
	until,
} from "@earendil-works/pi-roam/v1";
import { conversationId } from "@earendil-works/pi-roam/v1/harness";
import { SessionHarness, SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { RunEntry, RunLines } from "./contract.ts";
import { addRun, type RunStreak } from "./run-lines.ts";

/** The server alone writes a run's line. */
const serverOnly: Admit<typeof RunLines, PiRoamPrincipal> = (_params, principal) =>
	constant(principal.kind === "server" ? allow({}) : deny("Only the server adds a run's line."));

export function serveRunLines(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		RunLines,
		(_params, _principal, _admitted, self) => {
			const harness = self.registry(SessionHarness);
			const settings = self.registry(SessionSettings);
			return {
				add: async (run, ctx) => {
					const open = (await until(harness, (value) => value !== undefined, ctx))!;
					await open.ready(ctx);
					const known = await until(settings, (value) => value !== undefined, ctx);
					if (open.closing || !known?.known || known.ended) throw forbidden("This session's work ended.");
					const conversation = await open.durable.conversation(conversationId(known.main), ctx);
					if (conversation === undefined) return null;
					const requestId = `run-line:${run.id}`;
					await conversation.commit(async (tx) => {
						if ((await tx.submissionByRequest(conversation.id, requestId)) !== undefined) return;
						// A streak goes on while its line is the very last thing in the chat.
						const [last] = (await tx.scanEntries({ conversationId: conversation.id, order: "descending" }, 1))
							.items;
						const before = last?.kind === RunEntry.kind ? (last.data as RunStreak) : undefined;
						const data = addRun(before, run);
						await conversation.admit(tx, { type: "write", requestId, entry: { kind: RunEntry.kind, data } });
					}, ctx);
					return null;
				},
			};
		},
		{ admit: serverOnly },
	);
}

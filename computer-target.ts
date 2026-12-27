// `ComputerTarget { workspace, machine }` on the server: a session's worker's way to its bot's computer. Admitted for
// the session's agent only, live, while Pi's machine rule lets it Work there. Asking for the command has the computer
// on first, and is refused while a person has it, so the bot's file and shell tools stop where its screen does.

import {
	type Admission,
	type AdmitSelf,
	allow,
	constant,
	deny,
	type FacetHost,
	type PiRoamPrincipal,
	type Watchable,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { callerOfPrincipal, givesTo, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { machineAvailable } from "@earendil-works/pi-roam/v1/server/environments";
import { type ComputerId, ComputerKind, ComputerTarget } from "./contract.ts";
import { messages } from "./messages.ts";
import { Computers } from "./own.server.ts";

export function serveComputerTarget(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		ComputerTarget,
		({ machine }, _principal, _admitted, self) => {
			const computers = self.get(Computers, {});
			const runtime = self.registry(ServerRuntime);
			return {
				command: (_args, ctx) =>
					runtime.value.host.root(async (root) => {
						const { bot, command } = await computers.command({ machine }, root);
						await computers.wake({ bot }, root);
						return command;
					}, ctx),
			};
		},
		{ admit: admitWorking },
	);
}

const NOT_WORKING: Admission<never> = deny(
	"blocklings: not an agent working on this computer",
	messages.message("notTheBot"),
);
const WORKING: Admission<Record<string, never>> = allow({});

function admitWorking(
	{ workspace, machine }: { readonly workspace: WorkspaceId; readonly machine: ComputerId },
	principal: PiRoamPrincipal,
	self: AdmitSelf,
): Watchable<Admission<Record<string, never>>> {
	const caller = callerOfPrincipal(principal);
	if (caller.kind !== "agent") return constant(NOT_WORKING);
	return self.derive([givesTo(self, workspace, caller)], ([answers]) => {
		// `machine` is the caller's text: an inherited property of the answers is no answer.
		const answer = Object.hasOwn(answers, machine) ? answers[machine] : undefined;
		return answer?.kind === ComputerKind.name && machineAvailable(caller, answer) ? WORKING : NOT_WORKING;
	});
}

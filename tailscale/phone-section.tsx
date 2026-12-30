// Pi on a phone, in a person's own settings, where people look for it: dictation in the Android app, then the connection
// and the apps that open it, the same as Tailscale's own Settings, which stand in the Pi's own place and are hard to
// come by.

import { Stack } from "@earendil-works/elanor-react";
import { idOf, PI_WORKSPACE, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useThing, useThings, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { DictationSection } from "../talk/page.tsx";
import { TailscaleKind } from "./contract.ts";
import { SETTINGS_READ, TailscalePart } from "./settings.tsx";

const INFO = ["info"] as const;

export function PhoneSection() {
	const hold = useWorkspace(PI_WORKSPACE, INFO);
	const pi = hold.kind === "ready" && hold.held.data.info.present ? hold.held.data.info.workspace : undefined;
	return (
		<Stack align="stretch" gap="large">
			<DictationSection />
			{pi === undefined ? null : <InPi pi={pi} />}
		</Stack>
	);
}

function InPi({ pi }: { readonly pi: WorkspaceId }) {
	const listed = useThings(pi, { kind: TailscaleKind });
	const thing =
		listed.kind === "ready"
			? listed.rows.map((row) => idOf(TailscaleKind, row)).find((id) => id !== undefined)
			: undefined;
	const held = useThing(TailscaleKind, pi, thing, SETTINGS_READ);
	return held.kind === "ready" ? <TailscalePart edit={held.held.can.edit} status={held.held.data.status} /> : null;
}

/** A phone, drawn like Pi's own icons, which has none for plugins. */
export function PhoneIcon() {
	return (
		<svg aria-hidden="true" fill="currentColor" height="20" viewBox="0 -960 960 960" width="20">
			<path d="M312-48q-30 0-51-21t-21-51v-720q0-30 21-51t51-21h336q30 0 51 21t21 51v720q0 30-21 51t-51 21H312Zm0-72h336v-720H312v720Zm96-36h144v-48H408v48Z" />
		</svg>
	);
}

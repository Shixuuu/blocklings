// Tailscale offered where a link would work on this computer only ("Sign in another device", an invite), for whoever
// may connect it; it leads to its Settings. Nothing for anyone else, or inside those Settings.

import { Link, Stack } from "@earendil-works/elanor-react";
import { idOf, PI_WORKSPACE, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { RowNote, useLinks, useMessages, useThing, useThings, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { createContext, useContext } from "react";
import { TailscaleKind } from "./contract.ts";
import { messages } from "./messages.ts";

/** Whether what draws inside it stands in Tailscale's own Settings. */
export const InTailscaleSettings = createContext(false);

const INFO = ["info"] as const;
const NO_READ = [] as const;
const SETTINGS = { kind: "settings" } as const;

export function TailscaleOffer() {
	const inside = useContext(InTailscaleSettings);
	const hold = useWorkspace(inside ? undefined : PI_WORKSPACE, INFO);
	const pi = hold.kind === "ready" && hold.held.data.info.present ? hold.held.data.info.workspace : undefined;
	return pi === undefined ? null : <InPi pi={pi} />;
}

function InPi({ pi }: { readonly pi: WorkspaceId }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const listed = useThings(pi, { kind: TailscaleKind });
	const thing =
		listed.kind === "ready"
			? listed.rows.map((row) => idOf(TailscaleKind, row)).find((id) => id !== undefined)
			: undefined;
	const held = useThing(TailscaleKind, pi, thing, NO_READ);
	if (thing === undefined || held.kind !== "ready" || held.held.can.edit === undefined) return null;
	return (
		<Stack align="start" data-tailscale-offer="" gap="xSmall">
			<RowNote>{t("offer")}</RowNote>
			<Link href={links.href({ kind: "thing", workspace: pi, thing }, SETTINGS)}>{t("offerOpen")}</Link>
		</Stack>
	);
}

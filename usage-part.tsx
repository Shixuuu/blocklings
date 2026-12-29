// How much of each connected provider's limits is left.

import { IconButton } from "@earendil-works/elanor-react";
import { AddIcon, ErrorLine, RefreshIcon } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef } from "react";
import { useHub, useHubAction } from "./hub-context.tsx";
import type { ProviderUsage, UsageLimit } from "./model.ts";
import { Panel } from "./page-parts.tsx";
import parts from "./parts.module.css";
import styles from "./usage.module.css";
import { canPin, pinWidget } from "./widgets/phone.ts";
import { momentWords } from "./words.ts";

export function UsagePart() {
	const hub = useHub();
	const { action, call } = useHubAction();
	const { usage, usageBusy } = hub.data;
	const { overlap } = action;
	const looked = useRef(false);
	useEffect(() => {
		if (looked.current) return;
		looked.current = true;
		void overlap((ctx) => call.lookAtUsage({ now: false }, ctx));
	}, [call, overlap]);
	const silent = usage.filter(({ state }) => state === "silent");
	const shown = usage.filter(({ state }) => state !== "silent");
	return (
		<Panel
			end={
				<span className={styles.acts}>
					{canPin() ? (
						<IconButton
							aria-label="Add widget to Home Screen"
							hierarchy="tertiary"
							onClick={() => pinWidget({ kind: "usage" })}
						>
							<AddIcon />
						</IconButton>
					) : null}
					<IconButton
						aria-label="Refresh usage limits"
						data-turns={usageBusy ? "" : undefined}
						disabled={usageBusy}
						hierarchy="tertiary"
						onClick={() => void overlap((ctx) => call.lookAtUsage({ now: true }, ctx))}
					>
						<RefreshIcon />
					</IconButton>
				</span>
			}
			title="Usage limits"
		>
			<ErrorLine text={action.error} />
			{usage.length === 0 ? (
				<p className={parts.none}>{usageBusy ? "Asking your providers." : "No provider is connected yet."}</p>
			) : (
				<ul className={styles.providers}>
					{shown.map((provider) => (
						<Provider key={provider.id} provider={provider} />
					))}
				</ul>
			)}
			{silent.length === 0 ? null : (
				<p className={styles.silent}>
					{silent.map(({ name }) => name).join(", ")} {silent.length === 1 ? "doesn’t" : "don’t"} tell Pi about
					limits.
				</p>
			)}
		</Panel>
	);
}

function Provider({ provider }: { readonly provider: ProviderUsage }) {
	const { name, plan, limits, state, problem, at } = provider;
	return (
		<li>
			<div className={styles.who}>
				<b>{name}</b>
				{plan === "" ? null : <small>{plan}</small>}
			</div>
			<div className={styles.limits}>
				{limits.map((limit) => (
					<Limit key={`${limit.whose} ${limit.name}`} limit={limit} />
				))}
				{state === "failed" ? (
					<p className={styles.failed}>
						{problem}
						{at === null ? "" : ` These are from ${momentWords(at)}.`}
					</p>
				) : null}
			</div>
		</li>
	);
}

/** How little is left before it is said in colour. */
export const toneOf = (left: number) => (left <= 10 ? "bad" : left <= 25 ? "low" : undefined);

function Limit({ limit: { whose, name, left, resetsAt } }: { readonly limit: UsageLimit }) {
	return (
		<div className={styles.limit} data-tone={toneOf(left)}>
			<span>{whose === "" ? name : `${whose}, ${name.toLowerCase()}`}</span>
			<span className={styles.left}>{left}% left</span>
			<span aria-hidden="true" className={styles.bar}>
				<i style={{ inlineSize: `${left}%` }} />
			</span>
			<small>{resetsAt === null ? "" : `Full again ${momentWords(resetsAt)}`}</small>
		</div>
	);
}

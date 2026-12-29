// Tailscale's Settings part: one card saying where the connection stands, with the one thing to do about it; once
// connected, a device link for the phone or laptop to open Pi there (the sign-in plugin's).

import { Button, ButtonLink, Stack } from "@earendil-works/elanor-react";
import {
	type Access,
	CheckIcon,
	ConfirmPopover,
	ErrorLine,
	RowHeading,
	RowNote,
	type ThingSettingsProps,
	useAction,
	useMessages,
	useWatch,
} from "@earendil-works/pi-roam/v1/web";
import { SignInAnotherDevice } from "@earendil-works/pi-roam/v1/web/sign-in";
import { type ReactNode, useEffect, useState } from "react";
import { isInHomeApp } from "../alerts/device.ts";
import { GetIphoneApp } from "../alerts/get-iphone.tsx";
import type { Phase, TailnetState, TailscaleKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { InTailscaleSettings } from "./offer.tsx";
import { ANDROID_APP } from "./paths.ts";
import styles from "./tailscale.module.css";

export const SETTINGS_READ = ["status"] as const;

type Edit = Access<typeof TailscaleKind.contract, "edit">;

const TONE: Readonly<Record<Phase, "off" | "busy" | "ask" | "on" | "failed">> = {
	off: "off",
	installing: "busy",
	starting: "busy",
	signIn: "ask",
	approve: "ask",
	https: "ask",
	certificate: "busy",
	on: "on",
	failed: "failed",
};
/** What a phase says under its title, when the server says nothing more. */
const HINT = {
	off: "offHint",
	signIn: "signInHint",
	approve: "approveHint",
	https: "httpsHint",
	certificate: "certificateHint",
} as const satisfies Partial<Record<Phase, string>>;
/** What the button opening Tailscale's page says. */
const OPEN = {
	signIn: "signIn",
	approve: "approveAct",
	https: "httpsAct",
	failed: "getTailscale",
} as const satisfies Partial<Record<Phase, string>>;

export function TailscaleSettings({ held, readOnly }: ThingSettingsProps<typeof TailscaleKind, typeof SETTINGS_READ>) {
	return <TailscalePart edit={readOnly ? undefined : held.can.edit} status={held.data.status} />;
}

/** The connection and what it is for, wherever it is shown; `edit` for who may switch it. */
export function TailscalePart({ edit, status }: { readonly edit: Edit | undefined; readonly status: TailnetState }) {
	const { phase, detail, origin } = status;
	const { t } = useMessages(messages);
	const hint = phase in HINT ? t(HINT[phase as keyof typeof HINT]) : "";
	return (
		<Stack align="stretch" gap="small" data-tailscale={phase}>
			<RowNote>{t("help")}</RowNote>
			<div className={styles.card}>
				<div className={styles.row}>
					<span className={styles.dot} data-tone={TONE[phase]} key={`dot-${TONE[phase]}`} />
					<div aria-live="polite" className={styles.words} key={`words-${phase}`}>
						<div className={styles.title}>{t(phase)}</div>
						{phase === "on" ? <Address origin={origin} /> : null}
						{detail !== "" || hint !== "" ? <div className={styles.detail}>{detail || hint}</div> : null}
						{phase === "failed" ? <div className={styles.detail}>{t("again")}</div> : null}
					</div>
				</div>
				{edit === undefined ? null : <Actions edit={edit} here={isHere(origin)} phase={phase} />}
			</div>
			{phase === "on" && edit !== undefined ? (
				<>
					<RowHeading>{t("phone")}</RowHeading>
					<RowNote>{t("phoneSteps")}</RowNote>
					<InTailscaleSettings.Provider value={true}>
						<SignInAnotherDevice />
					</InTailscaleSettings.Provider>
				</>
			) : null}
			{IN_ANDROID ? (
				<>
					<RowNote>{t("appAgain")}</RowNote>
					<div className={styles.actions}>
						<ButtonLink data-android-app="" download="Pi.apk" hierarchy="secondary" href={ANDROID_APP}>
							{t("androidApp")}
						</ButtonLink>
					</div>
				</>
			) : IN_APP ? null : (
				<>
					<RowNote>{t(phase === "on" ? "app" : "appFirst")}</RowNote>
					<div className={styles.actions}>
						<ButtonLink data-android-app="" download="Pi.apk" hierarchy="secondary" href={ANDROID_APP}>
							{t("androidApp")}
						</ButtonLink>
						{phase === "on" ? <GetIphoneApp label={t("iphoneApp")} origin={origin} /> : null}
					</div>
				</>
			)}
		</Stack>
	);
}

/** Whether this page is shown by an app already: the host bridge's way in is there. */
const IN_APP = isInHomeApp() || ("webkit" in window && "messageHandlers" in (window.webkit as object));

/** The Android app: a newer one of it is had from here too. */
const IN_ANDROID = "piPocket" in window;

/** Whether this page was opened at `origin`. */
const isHere = (origin: string) => origin !== "" && origin === window.location.origin;

function Actions({ edit, phase, here }: { readonly edit: Edit; readonly phase: Phase; readonly here: boolean }) {
	const { t } = useMessages(messages);
	const action = useAction(edit);
	const link = useWatch(edit.link) ?? "";
	const joined = useWatch(edit.joined) ?? false;
	const leave = joined && (phase === "on" || phase === "off") ? <Leave edit={edit} here={here} /> : null;
	const disconnect = () => action.run((ctx) => edit.disconnect({}, ctx));
	let main: ReactNode;
	if (phase === "off")
		main = (
			<Button
				data-tailscale-connect=""
				onClick={() => action.run((ctx) => edit.connect({}, ctx))}
				pending={action.pending}
			>
				{t("connect")}
			</Button>
		);
	else if (here)
		main = (
			<ConfirmPopover
				act={t("disconnect")}
				data={{ "data-tailscale-disconnect": "" }}
				onConfirm={async (ctx) => {
					await edit.disconnect({}, ctx);
				}}
				text={t("here")}
				title={t("disconnectTitle")}
				trigger={<Button hierarchy="secondary">{t("disconnect")}</Button>}
			/>
		);
	else
		main = (
			<Button data-tailscale-disconnect="" hierarchy="secondary" onClick={disconnect} pending={action.pending}>
				{t("disconnect")}
			</Button>
		);
	return (
		<>
			<div className={styles.actions} key={phase}>
				{link !== "" && phase in OPEN ? (
					<Button data-tailscale-open="" onClick={() => window.open(link, "_blank", "noopener")}>
						{t(OPEN[phase as keyof typeof OPEN])}
					</Button>
				) : null}
				{main}
				{leave}
			</div>
			<ErrorLine text={action.error} />
		</>
	);
}

function Leave({ edit, here }: { readonly edit: Edit; readonly here: boolean }) {
	const { t } = useMessages(messages);
	return (
		<ConfirmPopover
			act={t("leaveAct")}
			data={{ "data-tailscale-leave": "" }}
			onConfirm={async (ctx) => {
				await edit.leave({}, ctx);
			}}
			text={here ? `${t("leaveText")} ${t("here")}` : t("leaveText")}
			title={t("leaveTitle")}
			trigger={<Button hierarchy="tertiary">{t("leave")}</Button>}
		/>
	);
}

/** Pi's address there; a press copies it. */
function Address({ origin }: { readonly origin: string }) {
	const { t } = useMessages(messages);
	const [copied, setCopied] = useState(false);
	useEffect(() => {
		if (!copied) return;
		const timer = setTimeout(() => setCopied(false), 1600);
		return () => clearTimeout(timer);
	}, [copied]);
	return (
		<button
			aria-label={t("copy")}
			className={styles.address}
			data-tailscale-address={origin}
			onClick={() => void navigator.clipboard.writeText(origin).then(() => setCopied(true))}
			type="button"
		>
			{copied ? (
				<span className={styles.copied}>
					<CheckIcon /> {t("copied")}
				</span>
			) : (
				origin.replace(/^https?:\/\//, "")
			)}
		</button>
	);
}

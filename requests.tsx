// What a bot asks of a person: to decide on an action in a connected app or a change to who it is, or to type in a
// secret. The same form shows in the chat's card and in Pi's Inbox.

import { Button, Input } from "@earendil-works/elanor-react";
import type { Static } from "@earendil-works/pi-roam/v1";
import { ErrorLine, type RequestFormProps, useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { type FormEvent, useState } from "react";
import { changesOf } from "./changes.ts";
import { type ActionApproval, Hub, type SecretRequest, type SoulApproval } from "./contract.ts";
import styles from "./requests.module.css";

type ActionProps = RequestFormProps<Static<typeof ActionApproval.input>, Static<typeof ActionApproval.answer>>;
type SoulProps = RequestFormProps<Static<typeof SoulApproval.input>, Static<typeof SoulApproval.answer>>;
type SecretProps = RequestFormProps<Static<typeof SecretRequest.input>, Static<typeof SecretRequest.answer>>;

export function ActionForm({ input, canAnswer, pending, answer, failed }: ActionProps) {
	const say = (allow: "once" | "always" | "no") => () => void answer({ allow });
	return (
		<div className={styles.request}>
			{input.details === "" ? null : <pre>{input.details}</pre>}
			{canAnswer ? (
				<div className={styles.answers}>
					<Button disabled={pending} hierarchy="tertiary" onClick={say("no")}>
						Don’t
					</Button>
					{input.always ? (
						<Button disabled={pending} hierarchy="secondary" onClick={say("always")}>
							Always allow
						</Button>
					) : null}
					<Button disabled={pending} hierarchy="primary" onClick={say("once")}>
						Allow
					</Button>
				</div>
			) : null}
			{failed ? <ErrorLine text="That didn’t go through. Try again." /> : null}
		</div>
	);
}

export function SoulForm({ input, canAnswer, pending, answer, failed }: SoulProps) {
	const lines = changesOf(input.before, input.after);
	return (
		<div className={styles.request}>
			<pre className={styles.changes}>
				{lines.map((line, index) => (
					<span data-change={line.kind} key={`${index}:${line.text}`}>
						{line.text === "" ? " " : line.text}
					</span>
				))}
			</pre>
			{canAnswer ? (
				<div className={styles.answers}>
					<Button disabled={pending} hierarchy="tertiary" onClick={() => void answer({ allow: false })}>
						Keep it as it was
					</Button>
					<Button disabled={pending} hierarchy="primary" onClick={() => void answer({ allow: true })}>
						That’s right
					</Button>
				</div>
			) : null}
			{failed ? <ErrorLine text="That didn’t go through. Try again." /> : null}
		</div>
	);
}

const SECRET_READ = ["secrets"] as const;

/** The card says already who asks, for what and why. The value goes to the hub alone, never into the answer. */
export function SecretForm({ input, canAnswer, refreshing, pending, answer, failed, mine }: SecretProps) {
	const hold = useHeld(Hub, {}, SECRET_READ);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const action = useAction(held);
	const [value, setValue] = useState("");
	if (!canAnswer && !refreshing)
		return mine ? <p>{mine.saved ? "Saved. No bot can read it." : "Nothing was saved."}</p> : null;
	const there = held?.data.secrets.find(({ name }) => name === input.name);
	const save = async (event: FormEvent) => {
		event.preventDefault();
		if (held === undefined) return;
		const saved = await action.run(async (ctx) => {
			const { id } = await held.plain.saveSecret(
				{
					...(there === undefined ? {} : { id: there.id }),
					name: input.name,
					// Other bots go on using it where they did.
					sites: [...new Set([...(there?.sites ?? []), ...input.sites])],
					value: value.trim(),
				},
				ctx,
			);
			await held.plain.setSecretBots({ id, bots: [...new Set([...(there?.bots ?? []), input.botId])] }, ctx);
		});
		// The field keeps what was typed until the card is settled: an answer that fails can be sent again.
		if (saved.kind === "done") await answer({ saved: true });
	};
	const busy = pending || refreshing || action.pending;
	return (
		<form autoComplete="off" className={styles.request} onSubmit={(event) => void save(event)}>
			<Input
				aria-label={`The value of ${input.name}`}
				autoComplete="off"
				disabled={busy || held === undefined}
				onValueChange={(typed) => setValue(typed)}
				placeholder="Paste the key or token"
				type="password"
				value={value}
			/>
			{there === undefined ? null : (
				<p>
					You saved a {input.name} before, for {there.sites.join(", ")}. This replaces its value
					{there.bots.some((bot) => bot !== input.botId) ? " for every bot that uses it" : ""}.
				</p>
			)}
			<div className={styles.answers}>
				<Button disabled={busy} hierarchy="tertiary" onClick={() => void answer({ saved: false })} type="button">
					Not now
				</Button>
				<Button disabled={busy || held === undefined || value.trim() === ""} hierarchy="primary" type="submit">
					Save
				</Button>
			</div>
			{hold.kind === "failed" ? <ErrorLine text={hold.error} /> : null}
			<ErrorLine text={action.error ?? (failed ? "That didn’t go through. Try again." : undefined)} />
		</form>
	);
}

// Secrets, at the end of Connectors: keys a bot may use on its computer without ever seeing them.

import { Button, Input } from "@earendil-works/elanor-react";
import { AddIcon, ConfirmSheet, DeleteIcon, ErrorLine, SheetFrame } from "@earendil-works/pi-roam/v1/web";
import { type FormEvent, useState } from "react";
import styles from "./connect.module.css";
import { useHub, useHubAction } from "./hub-context.tsx";
import type { Secret } from "./model.ts";
import { FormEnd, Labelled } from "./page-parts.tsx";
import parts from "./parts.module.css";
import { Users, WhichBots } from "./which-bots.tsx";

export function SecretsPart() {
	const hub = useHub();
	const [open, setOpen] = useState<string>();
	const [adds, setAdds] = useState(false);
	const { secrets, computerSupport } = hub.data;
	const opened = secrets.find((secret) => secret.id === open);
	return (
		<section>
			<div className={styles.secretsHead}>
				<div>
					<h2 className={styles.group}>Secrets</h2>
					<p>
						Keys for programs on a bot’s computer. The bot never sees one: it’s put in on the way to the sites you
						name, and nowhere else.
					</p>
				</div>
				<Button
					disabled={!computerSupport.ok}
					hierarchy="secondary"
					iconStart={<AddIcon />}
					onClick={() => setAdds(true)}
				>
					Add a secret
				</Button>
			</div>
			{secrets.length === 0 ? null : (
				<ul className={styles.grid}>
					{secrets.map((secret) => (
						<li key={secret.id}>
							<button
								className={`${styles.card} ${styles.secret}`}
								onClick={() => setOpen(secret.id)}
								type="button"
							>
								<div>
									<b>{secret.name}</b>
									<p>{secret.sites.join(", ")}</p>
								</div>
								<Users bots={secret.bots} />
							</button>
						</li>
					))}
				</ul>
			)}
			{adds ? (
				<SecretSheet
					onClose={() => setAdds(false)}
					onSaved={(id) => {
						setAdds(false);
						setOpen(id);
					}}
				/>
			) : null}
			{opened === undefined ? null : <SecretDetail onClose={() => setOpen(undefined)} secret={opened} />}
		</section>
	);
}

function SecretDetail({ secret, onClose }: { readonly secret: Secret; readonly onClose: () => void }) {
	const { action, call } = useHubAction();
	const [asks, setAsks] = useState<"change" | "remove">();
	const set = (bot: string, on: boolean) =>
		void action.overlap((ctx) =>
			call.setSecretBots(
				{ id: secret.id, bots: on ? [...secret.bots, bot] : secret.bots.filter((other) => other !== bot) },
				ctx,
			),
		);
	if (asks === "change")
		return <SecretSheet onClose={() => setAsks(undefined)} onSaved={() => setAsks(undefined)} secret={secret} />;
	return (
		<SheetFrame onClose={onClose} title={secret.name}>
			<div className={parts.form}>
				<p className={parts.note}>Goes only to {secret.sites.join(", ")}.</p>
				<WhichBots chosen={secret.bots} onSet={set} />
				<ErrorLine text={action.error} />
				<div className={parts.formEnd}>
					<Button
						hierarchy="tertiary"
						iconStart={<DeleteIcon />}
						onClick={() => setAsks("remove")}
						semantic="negative"
					>
						Remove
					</Button>
					<Button hierarchy="secondary" onClick={() => setAsks("change")}>
						Change
					</Button>
					<Button hierarchy="primary" onClick={onClose}>
						Done
					</Button>
				</div>
			</div>
			{asks === "remove" ? (
				<ConfirmSheet
					act="Remove"
					onClose={() => setAsks(undefined)}
					onConfirm={async (ctx) => {
						await call.removeSecret({ id: secret.id }, ctx);
						onClose();
					}}
					text="No bot can use it any more. The key itself still works until you cancel it where you got it."
					title={`Remove ${secret.name}?`}
				/>
			) : null}
		</SheetFrame>
	);
}

/** Types a secret in, or changes one: its value is never shown again. */
function SecretSheet({
	secret,
	onClose,
	onSaved,
}: {
	readonly secret?: Secret;
	readonly onClose: () => void;
	readonly onSaved: (id: string) => void;
}) {
	const { action, call } = useHubAction();
	const [name, setName] = useState(secret?.name ?? "");
	const [sites, setSites] = useState(secret?.sites.join(", ") ?? "");
	const [value, setValue] = useState("");
	const listed = sites.split(/[\s,]+/).filter(Boolean);
	const save = async (event: FormEvent) => {
		event.preventDefault();
		const saved = await action.run((ctx) =>
			call.saveSecret(
				{
					...(secret === undefined ? {} : { id: secret.id }),
					name,
					sites: listed,
					...(value === "" ? {} : { value }),
				},
				ctx,
			),
		);
		if (saved.kind === "done") onSaved(saved.value.id);
	};
	return (
		<SheetFrame onClose={onClose} title={secret === undefined ? "Add a secret" : `Change ${secret.name}`}>
			<form autoComplete="off" className={parts.form} onSubmit={(event) => void save(event)}>
				<Labelled label="Name" line="As programs look for it, like WEATHER_API_KEY.">
					<Input
						autoFocus={secret === undefined}
						maxLength={64}
						onValueChange={(typed) => setName(typed.toUpperCase().replace(/[^A-Z0-9]/g, "_"))}
						value={name}
					/>
				</Labelled>
				<Labelled label="Sites it’s for" line="Separate several with commas.">
					<Input onValueChange={(typed) => setSites(typed)} placeholder="api.example.com" value={sites} />
				</Labelled>
				<Labelled
					label="Value"
					{...(secret === undefined ? {} : { line: "Leave it empty to keep the one there is." })}
				>
					<Input autoComplete="off" onValueChange={(typed) => setValue(typed)} type="password" value={value} />
				</Labelled>
				<ErrorLine text={action.error} />
				<FormEnd
					act="Save"
					disabled={name.length < 3 || listed.length === 0 || (secret === undefined && value === "")}
					onCancel={onClose}
					pending={action.pending}
				/>
			</form>
		</SheetFrame>
	);
}

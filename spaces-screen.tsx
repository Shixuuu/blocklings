// Spaces: pages the person described and a bot built. The gallery shows each as it is now, over its emoji, name and
// line; pressed, one fills the page, with the way to bring it up to date.

import { Button, IconButton, Menu, TextArea } from "@earendil-works/elanor-react";
import {
	AddIcon,
	ConfirmSheet,
	DeleteIcon,
	EditIcon,
	ErrorLine,
	MoreHorizIcon,
	navigate,
	RefreshIcon,
	SheetFrame,
} from "@earendil-works/pi-roam/v1/web";
import { TitleBarTitle } from "@earendil-works/pi-roam/v1/web/chrome";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { botsOf, useHub, useHubAction } from "./hub-context.tsx";
import type { Space } from "./model.ts";
import { Back, FormEnd, Labelled, Page, Pick } from "./page-parts.tsx";
import parts from "./parts.module.css";
import { useSpotHref } from "./route.ts";
import { SpaceFrame } from "./space-view.tsx";
import styles from "./spaces.module.css";
import { canPin, pinWidget } from "./widgets/phone.ts";
import { momentWords } from "./words.ts";

export function SpacesScreen() {
	const hub = useHub();
	const [asks, setAsks] = useState(false);
	const spaces = hub.data.spaces.rows;
	const bots = botsOf(hub);
	const make = (
		<Button disabled={bots.length === 0} hierarchy="secondary" iconStart={<AddIcon />} onClick={() => setAsks(true)}>
			New space
		</Button>
	);
	return (
		<Page end={make} line="Pages your bots build for you and keep up to date." title="Spaces" wide>
			{spaces.length === 0 ? (
				<p className={styles.none}>
					{bots.length === 0
						? "Make a bot first. It builds the pages you describe."
						: "None yet. Describe one: a tracker, a dashboard, a planner, a page for anything you keep looking up."}
				</p>
			) : (
				<ul className={styles.gallery}>
					{spaces.map((space) => (
						<li key={space.id}>
							<Card space={space} />
						</li>
					))}
				</ul>
			)}
			{asks ? <NewSpace onClose={() => setAsks(false)} /> : null}
		</Page>
	);
}

function Card({ space }: { readonly space: Space }) {
	const href = useSpotHref();
	const picture = useRef<HTMLDivElement>(null);
	const [size, setSize] = useState<{ readonly width: number; readonly height: number }>();
	// Each is a page of its own: drawn once it comes into view.
	useEffect(() => {
		const at = picture.current;
		if (at === null) return;
		const seen = new IntersectionObserver(([entry]) => {
			if (entry?.isIntersecting !== true) return;
			seen.disconnect();
			setSize({ width: Math.round(entry.boundingClientRect.width), height: 240 });
		});
		seen.observe(at);
		return () => seen.disconnect();
	}, []);
	return (
		<a className={styles.card} href={href({ kind: "space", space: space.id })}>
			<div aria-hidden="true" className={styles.picture} ref={picture}>
				{size === undefined ? null : <SpaceFrame space={space} widget={size} />}
			</div>
			<span className={styles.caption}>
				<span aria-hidden="true" className={styles.emoji}>
					{space.emoji}
				</span>
				<span>
					<b>{space.name}</b>
					<small>{space.line}</small>
				</span>
			</span>
		</a>
	);
}

export function SpaceScreen({ space }: { readonly space: Space }) {
	const hub = useHub();
	const href = useSpotHref();
	const { action, call } = useHubAction();
	const [removes, setRemoves] = useState(false);
	const busy = action.pending || hub.data.spacesBusy.includes(space.id);
	const bot = hub.data.bots.rows.find(({ id }) => id === space.bot) ?? botsOf(hub)[0];
	const { source } = space;
	const byRoutine = source.kind === "routine";
	const routine =
		byRoutine && hub.data.runs.rows.some((run) => run.routine === source.routine && run.endedAt === null);
	const works = busy || routine;
	return (
		<div className={styles.space}>
			<TitleBarTitle title="Bots" />
			<header className={styles.head}>
				<Back to={{ label: "All spaces", spot: { kind: "spaces" } }} />
				<span aria-hidden="true" className={styles.emoji}>
					{space.emoji}
				</span>
				<div className={styles.name}>
					<h1>{space.name}</h1>
					<p>{works ? "Bringing it up to date" : `Updated ${momentWords(space.freshAt)}`}</p>
				</div>
				{source.kind === "none" ? null : (
					<IconButton
						aria-label="Refresh"
						data-turns={works ? "" : undefined}
						disabled={works}
						hierarchy="tertiary"
						onClick={() => void action.run((ctx) => call.refreshSpace({ id: space.id }, ctx))}
					>
						<RefreshIcon />
					</IconButton>
				)}
				<Menu.Root>
					<Menu.Trigger render={<IconButton aria-label={`Actions for ${space.name}`} hierarchy="tertiary" />}>
						<MoreHorizIcon />
					</Menu.Trigger>
					<Menu.Portal>
						<Menu.Positioner align="end" sideOffset={4}>
							<Menu.Popup>
								{canPin() ? (
									<Menu.Item icon={<AddIcon />} onClick={() => pinWidget({ kind: "space", space: space.id })}>
										Add widget to Home Screen
									</Menu.Item>
								) : null}
								{bot === undefined ? null : (
									<Menu.Item
										icon={<EditIcon />}
										onClick={() => navigate(href({ kind: "bot", bot: bot.id, tab: "chat" }))}
									>
										Ask {bot.name} to change it
									</Menu.Item>
								)}
								<Menu.Item icon={<DeleteIcon />} onClick={() => setRemoves(true)}>
									Delete
								</Menu.Item>
							</Menu.Popup>
						</Menu.Positioner>
					</Menu.Portal>
				</Menu.Root>
			</header>
			{space.problem === "" && action.error === undefined ? null : (
				<div className={styles.problem}>
					<ErrorLine text={action.error ?? `It couldn’t be brought up to date: ${space.problem}`} />
				</div>
			)}
			<SpaceFrame space={space} />
			{removes ? (
				<ConfirmSheet
					act="Delete"
					onClose={() => setRemoves(false)}
					onConfirm={async (ctx) => {
						await call.removeSpace({ id: space.id }, ctx);
						navigate(href({ kind: "spaces" }));
					}}
					text={`“${space.name}” and what you kept in it are gone for good.`}
					title="Delete this space?"
				/>
			) : null}
		</div>
	);
}

function NewSpace({ onClose }: { readonly onClose: () => void }) {
	const hub = useHub();
	const href = useSpotHref();
	const { action, call } = useHubAction();
	const bots = botsOf(hub);
	const [bot, setBot] = useState(bots[0]?.id ?? "");
	const [wish, setWish] = useState("");
	const make = async (event: FormEvent) => {
		event.preventDefault();
		const asked = await action.run((ctx) => call.askForSpace({ bot, wish: wish.trim() }, ctx));
		if (asked.kind === "done") navigate(href({ kind: "bot", bot, tab: "chat" }));
	};
	return (
		<SheetFrame onClose={onClose} title="New space">
			<form className={parts.form} onSubmit={(event) => void make(event)}>
				<Labelled
					label="What should it show?"
					line="In your own words. You can have it changed in the chat any time."
				>
					<TextArea
						autoFocus
						maxLength={4000}
						onValueChange={(value) => setWish(value)}
						placeholder="My open pull requests, the oldest first, and how many days each has waited."
						rows={4}
						value={wish}
					/>
				</Labelled>
				{bots.length < 2 ? null : (
					<div className={parts.field}>
						<span>Who builds it</span>
						<Pick
							label="Who builds it"
							onPick={setBot}
							options={bots.map(({ id, name }) => ({ value: id, label: name }))}
							value={bot}
						/>
					</div>
				)}
				<ErrorLine text={action.error} />
				<FormEnd act="Make space" disabled={wish.trim() === ""} onCancel={onClose} pending={action.pending} />
			</form>
		</SheetFrame>
	);
}

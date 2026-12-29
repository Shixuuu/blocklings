// A group chat: what was said, one after the other, each bot beside its block, and a field naming whoever should
// answer. Bots work in their own chats, whoever asked; here is only what they said to the group and to each other.

import { Markdown } from "@earendil-works/elanor-markdown/react";
import { Checkbox, IconButton, Input, Menu, TextArea } from "@earendil-works/elanor-react";
import {
	ArrowUpwardIcon,
	ConfirmSheet,
	DeleteIcon,
	EditIcon,
	ErrorLine,
	MoreHorizIcon,
	navigate,
	SheetFrame,
	StopCircleIcon,
	useHeld,
} from "@earendil-works/pi-roam/v1/web";
import { TitleBarTitle } from "@earendil-works/pi-roam/v1/web/chrome";
import { type FormEvent, Fragment, type KeyboardEvent, useEffect, useRef, useState } from "react";
import { Asking } from "./asking.tsx";
import { Block } from "./block.tsx";
import { RoomChat } from "./contract.ts";
import { atWorkFor, botsOf, useAtWork, useHub, useHubAction } from "./hub-context.tsx";
import { type Bot, ROOM_MAX, type Room } from "./model.ts";
import { Back, FormEnd, Labelled, Pick } from "./page-parts.tsx";
import parts from "./parts.module.css";
import styles from "./room.module.css";
import { START, useSpotHref } from "./route.ts";
import { momentWords } from "./words.ts";

const MESSAGES = ["messages"] as const;

export function RoomScreen({ room }: { readonly room: Room }) {
	const hub = useHub();
	const href = useSpotHref();
	const { action, call } = useHubAction();
	const chat = useHeld(RoomChat, { room: room.id }, MESSAGES);
	const [asks, setAsks] = useState<"edit" | "remove">();
	const end = useRef<HTMLDivElement>(null);
	const members = room.members.flatMap(({ bot }) => hub.data.bots.rows.find((other) => other.id === bot) ?? []);
	const messages = chat.kind === "ready" ? chat.held.data.messages.rows.toSorted((a, b) => a.seq - b.seq) : [];
	const newest = messages.at(-1)?.seq ?? 0;
	const nameOf = (id: string) => hub.data.bots.rows.find((bot) => bot.id === id)?.name ?? "a bot that is gone";
	const atWork = useAtWork(room);
	const talks = members.filter((bot) => atWork.get(bot.id) === "working");
	const stuck = members.filter((bot) => atWork.get(bot.id) === "failed");
	const thinking = talks.length > 0;
	// The newest line stays in view as the talk goes on.
	useEffect(() => {
		if (newest > 0 || thinking) end.current?.scrollIntoView({ block: "end" });
	}, [newest, thinking]);
	return (
		<div className={styles.room}>
			<TitleBarTitle title="Bots" />
			<header className={styles.head}>
				<Back />
				<div className={styles.who}>
					<h1>{room.name}</h1>
					<p>{members.map(({ name }) => name).join(", ")}</p>
				</div>
				<span aria-hidden="true" className={styles.cast}>
					{members.map((bot) => (
						<Block
							cell={7}
							key={bot.id}
							mood={talks.includes(bot) ? "working" : "idle"}
							piece={bot.piece}
							still={!talks.includes(bot)}
							tint={bot.tint}
						/>
					))}
				</span>
				<Menu.Root>
					<Menu.Trigger render={<IconButton aria-label="More" hierarchy="tertiary" />}>
						<MoreHorizIcon />
					</Menu.Trigger>
					<Menu.Portal>
						<Menu.Positioner align="end" sideOffset={4}>
							<Menu.Popup>
								<Menu.Item icon={<EditIcon />} onClick={() => setAsks("edit")}>
									Change group
								</Menu.Item>
								<Menu.Item icon={<DeleteIcon />} onClick={() => setAsks("remove")}>
									Delete group
								</Menu.Item>
							</Menu.Popup>
						</Menu.Positioner>
					</Menu.Portal>
				</Menu.Root>
			</header>
			<div className={styles.scroll}>
				{chat.kind === "failed" ? <ErrorLine text={chat.error} /> : null}
				<ol className={styles.said}>
					{messages.map((message) => {
						const bot = members.find((other) => other.id === message.from);
						return (
							<li
								data-aside={message.from !== "" && message.to.length > 0 ? "" : undefined}
								data-tint={bot?.tint}
								data-you={message.from === "" ? "" : undefined}
								key={message.id}
							>
								<span className={styles.art}>
									{bot === undefined ? null : <Block cell={7} piece={bot.piece} still tint={bot.tint} />}
								</span>
								<div>
									<header>
										<b>{message.from === "" ? "You" : (bot?.name ?? message.name)}</b>
										{message.from === "" || message.to.length === 0 ? null : (
											<span className={styles.to}>to {message.to.map(nameOf).join(", ")}</span>
										)}
										<time>{momentWords(message.at).replace("today ", "")}</time>
									</header>
									<Markdown text={message.text} />
								</div>
							</li>
						);
					})}
				</ol>
				{messages.length === 0 && chat.kind === "ready" ? (
					<p className={styles.empty}>
						{members.find((bot) => bot.id === room.lead)?.name ?? "The lead"} answers unless you name someone with
						@.
					</p>
				) : null}
				{thinking ? (
					<p className={styles.now}>
						<Chats bots={talks} /> {talks.length === 1 ? "is" : "are"} at work
					</p>
				) : null}
				{stuck.length === 0 ? null : (
					<p className={styles.now}>
						<Chats bots={stuck} /> got stuck. {stuck.length === 1 ? "Its chat says" : "Their chats say"} why.
						Write again to have another go.
					</p>
				)}
				<div ref={end} />
			</div>
			<div className={styles.dock}>
				<ErrorLine text={action.error} />
				<Asking sessions={atWorkFor(hub, room).map(({ session }) => session)} />
				<Say members={members} room={room} talks={thinking} />
			</div>
			{asks === "edit" ? <RoomForm onClose={() => setAsks(undefined)} room={room} /> : null}
			{asks === "remove" ? (
				<ConfirmSheet
					act="Delete"
					onClose={() => setAsks(undefined)}
					onConfirm={async (ctx) => {
						await call.removeRoom({ id: room.id }, ctx);
						navigate(href(START));
					}}
					text="What was said here is gone for good. The bots stay."
					title={`Delete ${room.name}?`}
				/>
			) : null}
		</div>
	);
}

/** Bots by name, each a way to its own chat, where it works. */
function Chats({ bots }: { readonly bots: readonly Bot[] }) {
	const href = useSpotHref();
	return bots.map(({ id, name }, at) => (
		<Fragment key={id}>
			{at === 0 ? null : " and "}
			<a href={href({ kind: "bot", bot: id, tab: "chat" })}>{name}</a>
		</Fragment>
	));
}

type SayProps = { readonly room: Room; readonly members: readonly Bot[]; readonly talks: boolean };

function Say({ room, members, talks }: SayProps) {
	const { action, call } = useHubAction();
	const [text, setText] = useState("");
	const field = useRef<HTMLTextAreaElement>(null);
	// The name being typed after an @, right before the caret's end of the text.
	const typed = /(?:^|\s)@([\p{L}\p{N} ]*)$/u.exec(text)?.[1]?.toLowerCase();
	const offered =
		typed === undefined
			? []
			: members.filter(({ name }) => name.toLowerCase().startsWith(typed) && name.toLowerCase() !== typed.trimEnd());
	const complete = (name: string) => {
		setText((before) => `${before.slice(0, before.lastIndexOf("@"))}@${name} `);
		field.current?.focus();
	};
	const say = async () => {
		const said = text.trim();
		if (said === "") return;
		setText("");
		const sent = await action.overlap((ctx) => call.say({ room: room.id, text: said }, ctx));
		if (sent.kind === "failed") setText((now) => (now === "" ? said : now));
	};
	const keys = (event: KeyboardEvent) => {
		if (event.nativeEvent.isComposing) return;
		if (event.key === "Tab" && offered[0] !== undefined) {
			event.preventDefault();
			complete(offered[0].name);
		} else if (event.key === "Enter" && !event.shiftKey) {
			event.preventDefault();
			void say();
		}
	};
	return (
		<form
			className={styles.say}
			onSubmit={(event) => {
				event.preventDefault();
				void say();
			}}
		>
			{offered.length === 0 ? null : (
				<div className={styles.offers}>
					{offered.map((bot) => (
						<button key={bot.id} onClick={() => complete(bot.name)} type="button">
							<Block cell={4} piece={bot.piece} still tint={bot.tint} />
							{bot.name}
						</button>
					))}
				</div>
			)}
			<ErrorLine text={action.error} />
			<TextArea
				aria-label={`Message ${room.name}`}
				onKeyDown={keys}
				onValueChange={(value) => setText(value)}
				placeholder={`Message ${room.name}, @ to name a bot`}
				ref={field}
				rows={2}
				value={text}
			/>
			<div className={styles.sayActs}>
				{talks ? (
					<IconButton
						aria-label="Stop"
						hierarchy="secondary"
						onClick={() => void action.overlap((ctx) => call.stopRoom({ id: room.id }, ctx))}
					>
						<StopCircleIcon />
					</IconButton>
				) : null}
				<IconButton aria-label="Send" disabled={text.trim() === ""} hierarchy="primary" type="submit">
					<ArrowUpwardIcon />
				</IconButton>
			</div>
		</form>
	);
}

export function NewRoom({ onClose }: { readonly onClose: () => void }) {
	return <RoomForm onClose={onClose} />;
}

/** Making a group, or changing one. */
function RoomForm({ room, onClose }: { readonly room?: Room; readonly onClose: () => void }) {
	const hub = useHub();
	const href = useSpotHref();
	const { action, call } = useHubAction();
	const bots = botsOf(hub);
	const [name, setName] = useState(room?.name ?? "");
	const [picked, setPicked] = useState<readonly string[]>(
		room?.members.map(({ bot }) => bot) ?? bots.slice(0, 2).map(({ id }) => id),
	);
	const [lead, setLead] = useState(room?.lead ?? bots[0]?.id ?? "");
	const chosen = bots.filter((bot) => picked.includes(bot.id));
	const leads = chosen.some((bot) => bot.id === lead) ? lead : (chosen[0]?.id ?? "");
	const save = async (event: FormEvent) => {
		event.preventDefault();
		const input = { name: name.trim(), bots: [...picked], lead: leads };
		const saved = await action.run(async (ctx) => {
			if (room === undefined) return (await call.makeRoom(input, ctx)).id;
			await call.changeRoom({ id: room.id, ...input }, ctx);
			return undefined;
		});
		if (saved.kind !== "done") return;
		onClose();
		if (saved.value !== undefined) navigate(href({ kind: "room", room: saved.value }));
	};
	return (
		<SheetFrame onClose={onClose} title={room === undefined ? "New group chat" : "Change group"}>
			<form className={parts.form} onSubmit={(event) => void save(event)}>
				<Labelled label="Name">
					<Input
						autoFocus
						maxLength={60}
						onValueChange={(value) => setName(value)}
						placeholder="Trip planning"
						value={name}
					/>
				</Labelled>
				<fieldset className={parts.choices}>
					<legend>Bots, two to six</legend>
					<div>
						{bots.map((bot) => (
							// biome-ignore lint/a11y/noLabelWithoutControl: Elanor's checkbox is a control of its label's.
							<label key={bot.id}>
								<Checkbox.Root
									checked={picked.includes(bot.id)}
									onCheckedChange={(on) =>
										setPicked(on ? [...picked, bot.id] : picked.filter((id) => id !== bot.id))
									}
								>
									<Checkbox.Indicator />
								</Checkbox.Root>
								<Block cell={5} piece={bot.piece} still tint={bot.tint} />
								{bot.name}
							</label>
						))}
					</div>
				</fieldset>
				<div className={parts.field}>
					<span>Who answers when nobody is named</span>
					<Pick
						label="Lead"
						onPick={setLead}
						options={chosen.map((bot) => ({ value: bot.id, label: bot.name }))}
						value={leads}
					/>
				</div>
				<p className={parts.note}>
					They can write to each other from now on. Each works in its own chat with you; what they write to each
					other shows here.
				</p>
				<ErrorLine text={action.error} />
				<FormEnd
					act={room === undefined ? "Make group" : "Save"}
					disabled={name.trim() === "" || picked.length < 2 || picked.length > ROOM_MAX}
					onCancel={onClose}
					pending={action.pending}
				/>
			</form>
		</SheetFrame>
	);
}

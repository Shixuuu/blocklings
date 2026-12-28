// A phone's mouse and keyboard for a bot's computer: a trackpad with its two buttons, the keys a phone has none of, and
// a field nobody sees that opens the phone's own keyboard.

import { KeyboardIcon } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, type RefObject, useEffect, useMemo, useRef, useState } from "react";
import styles from "./computer.module.css";
import { keysymOf, type ScreenLink } from "./rfb.ts";
import { click, LEFT, RIGHT, trackpad } from "./touch.ts";
import { FILLER, typed } from "./typing.ts";
import { later, useFingers } from "./use-touch.ts";

const sym = (key: string) => keysymOf(key, 0)!;
const BACKSPACE = sym("Backspace");
const CONTROL = sym("Control");
const ALT = sym("Alt");
const SHIFT = sym("Shift");

/** Keys that do again while held. */
const ARROWS = [
	["ArrowLeft", "←", "Left"],
	["ArrowDown", "↓", "Down"],
	["ArrowUp", "↑", "Up"],
	["ArrowRight", "→", "Right"],
] as const;
/** Keys that change the field; what they changed gets typed. */
const IN_FIELD: ReadonlySet<string> = new Set(["Backspace", "Enter", "Delete", "Unidentified", "Process", "Dead"]);
const MODIFIERS: ReadonlySet<string> = new Set(["Shift", "Control", "Alt", "AltGraph", "Meta", "CapsLock", "Fn"]);

export function TouchControls({
	link,
	field,
	typing,
	onTyping,
}: {
	readonly link: ScreenLink | undefined;
	readonly field: RefObject<HTMLTextAreaElement | null>;
	readonly typing: boolean;
	readonly onTyping: (typing: boolean) => void;
}) {
	/** Ctrl and Alt, pressed for the next key. */
	const [held, setHeld] = useState<readonly number[]>([]);
	const strike = (key: number) => {
		link?.key(key, held);
		setHeld([]);
	};
	const hold = (key: number) =>
		setHeld((now) => (now.includes(key) ? now.filter((one) => one !== key) : [...now, key]));
	const paste = async () => {
		const text = await navigator.clipboard.readText().catch(() => "");
		link?.type(text);
	};
	return (
		<div className={styles.hands}>
			<div aria-label="Keys" className={styles.keys} role="toolbar">
				<Key onPress={() => strike(sym("Escape"))}>Esc</Key>
				<Key onPress={() => strike(sym("Tab"))}>Tab</Key>
				<Key on={held.includes(CONTROL)} onPress={() => hold(CONTROL)}>
					Ctrl
				</Key>
				<Key on={held.includes(ALT)} onPress={() => hold(ALT)}>
					Alt
				</Key>
				{ARROWS.map(([key, sign, name]) => (
					<Key again key={key} name={name} onPress={() => strike(sym(key))}>
						{sign}
					</Key>
				))}
				{/* Only a page on a safe address may read what was copied. */}
				{navigator.clipboard?.readText === undefined ? null : <Key onPress={() => void paste()}>Paste</Key>}
			</div>
			<Pad link={link} />
			<div className={styles.buttons}>
				<MouseButton button={LEFT} link={link} name="Left click">
					Left
				</MouseButton>
				<button
					aria-label="Keyboard"
					aria-pressed={typing}
					// The field keeps its focus, or the keyboard would close and open again.
					onClick={() => (typing ? field.current?.blur() : field.current?.focus({ preventScroll: true }))}
					onPointerDown={(event) => event.preventDefault()}
					onMouseDown={(event) => event.preventDefault()}
					type="button"
				>
					<KeyboardIcon />
				</button>
				<MouseButton button={RIGHT} link={link} name="Right click">
					Right
				</MouseButton>
			</div>
			<Typing field={field} held={held} link={link} onHeldUsed={() => setHeld([])} onTyping={onTyping} />
		</div>
	);
}

function Pad({ link }: { readonly link: ScreenLink | undefined }) {
	const acts = useMemo(
		() =>
			trackpad(
				{
					moveBy: (dx, dy) => link?.moveBy(dx * REACH, dy * REACH),
					press: (button) => link?.press(button),
					release: (button) => link?.release(button),
				},
				later,
			),
		[link],
	);
	useEffect(() => () => acts.end(), [acts]);
	const fingers = useFingers(acts, true);
	return (
		<div aria-label="Trackpad" className={styles.pad} role="application" {...fingers}>
			<p>Slide to move, tap to click, tap and slide to drag. Two fingers scroll, or tap for a right click.</p>
		</div>
	);
}

/** The screen's pixels for one of the trackpad's. */
const REACH = 1.9;

/** A mouse button that stays down as long as the finger does, so another finger can drag. */
function MouseButton({
	link,
	button,
	name,
	children,
}: {
	readonly link: ScreenLink | undefined;
	readonly button: number;
	readonly name: string;
	readonly children: ReactNode;
}) {
	const up = () => link?.release(button);
	return (
		<button
			aria-label={name}
			onClick={(event) => {
				// From a keyboard or a screen reader: no finger went down.
				if (event.detail === 0 && link !== undefined) click(link, button);
			}}
			onLostPointerCapture={up}
			onMouseDown={(event) => event.preventDefault()}
			onPointerDown={(event) => {
				event.preventDefault();
				event.currentTarget.setPointerCapture(event.pointerId);
				link?.press(button);
			}}
			type="button"
		>
			{children}
		</button>
	);
}

function Key({
	children,
	name,
	on,
	again = false,
	onPress,
}: {
	readonly children: ReactNode;
	readonly name?: string;
	/** Pressed for the next key; `undefined`: a key that can't be. */
	readonly on?: boolean;
	readonly again?: boolean;
	readonly onPress: () => void;
}) {
	const press = useRef(onPress);
	useEffect(() => {
		press.current = onPress;
	});
	const stop = useRef<() => void>(undefined);
	const rest = () => {
		stop.current?.();
		stop.current = undefined;
	};
	useEffect(() => () => stop.current?.(), []);
	const repeat = (after: number) => {
		stop.current = later(() => {
			press.current();
			repeat(55);
		}, after);
	};
	return (
		<button
			aria-label={name}
			aria-pressed={on}
			onClick={(event) => {
				if (event.detail === 0) onPress();
			}}
			onLostPointerCapture={rest}
			onMouseDown={(event) => event.preventDefault()}
			onPointerDown={(event) => {
				event.preventDefault();
				event.currentTarget.setPointerCapture(event.pointerId);
				onPress();
				if (again) repeat(420);
			}}
			type="button"
		>
			{children}
		</button>
	);
}

/** The field the phone's keyboard writes in: what changes there is typed on the computer. */
function Typing({
	link,
	field,
	held,
	onHeldUsed,
	onTyping,
}: {
	readonly link: ScreenLink | undefined;
	readonly field: RefObject<HTMLTextAreaElement | null>;
	readonly held: readonly number[];
	readonly onHeldUsed: () => void;
	readonly onTyping: (typing: boolean) => void;
}) {
	const before = useRef(FILLER);
	const clear = (target: HTMLTextAreaElement) => {
		target.value = FILLER;
		target.setSelectionRange(FILLER.length, FILLER.length);
		before.current = FILLER;
	};
	const change = (target: HTMLTextAreaElement, composing: boolean) => {
		const { deletes, text } = typed(before.current, target.value, target.selectionEnd);
		before.current = target.value;
		for (let left = deletes; left > 0; left--) link?.key(BACKSPACE, text === "" && left === deletes ? held : []);
		link?.type(text, held);
		if (held.length > 0 && (deletes > 0 || text !== "")) onHeldUsed();
		// A word the keyboard is still at must stay, or it starts it again.
		if (composing) return;
		if (text.includes("\n") || held.length > 0 || target.value.length > 400 || target.value.length < 12)
			clear(target);
	};
	return (
		<textarea
			aria-label="Type on the computer"
			autoCapitalize="none"
			autoComplete="off"
			autoCorrect="off"
			className={styles.typing}
			defaultValue={FILLER}
			onBlur={() => onTyping(false)}
			onCompositionEnd={(event) => change(event.currentTarget, false)}
			onFocus={(event) => {
				clear(event.currentTarget);
				onTyping(true);
			}}
			onInput={(event) =>
				change(event.currentTarget, (event.nativeEvent as globalThis.InputEvent).isComposing === true)
			}
			onKeyDown={(event) => {
				event.stopPropagation();
				if (event.nativeEvent.isComposing || MODIFIERS.has(event.key)) return;
				const chord = event.ctrlKey || event.metaKey;
				if (!chord && (event.key.length === 1 || IN_FIELD.has(event.key))) return;
				const key = keysymOf(event.key, 0);
				if (key === undefined) return;
				event.preventDefault();
				const down = [...held];
				if (chord) down.push(CONTROL);
				if (event.altKey) down.push(ALT);
				if (event.shiftKey) down.push(SHIFT);
				link?.key(key, [...new Set(down)]);
				if (held.length > 0) onHeldUsed();
			}}
			ref={field}
			spellCheck={false}
			tabIndex={-1}
		/>
	);
}

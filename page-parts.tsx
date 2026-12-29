// What the section's pages share: their head, their hairline panels, and the small controls their forms are made of.

import { Button, ButtonLink, Dropdown, Field } from "@earendil-works/elanor-react";
import { ArrowBackIcon } from "@earendil-works/pi-roam/v1/web";
import { TitleBarTitle } from "@earendil-works/pi-roam/v1/web/chrome";
import type { ReactNode } from "react";
import { usePanes } from "./fold/here.ts";
import styles from "./parts.module.css";
import { type Spot, START, useSpotHref } from "./route.ts";

/** A page of the section: its title over a hairline, its content in one column. */
export function Page({
	title,
	line,
	end,
	children,
	back,
	wide = false,
}: {
	readonly title: string;
	readonly line?: string;
	/** The page this one is under, when that isn’t the roster. */
	readonly back?: Under;
	readonly end?: ReactNode;
	readonly children: ReactNode;
	readonly wide?: boolean;
}) {
	return (
		<div className={styles.page} data-wide={wide ? "" : undefined}>
			<TitleBarTitle title="Bots" />
			<header className={styles.pageHead}>
				<Back {...(back === undefined ? {} : { to: back })} />
				<div className={styles.pageWords}>
					<h1>{title}</h1>
					{line === undefined ? null : <p>{line}</p>}
				</div>
				{end}
			</header>
			{children}
		</div>
	);
}

/** Beside the name of a bot that is a Chief. */
export const ChiefMark = () => <span className={styles.chief}>Chief</span>;

type Under = { readonly label: string; readonly spot: Spot };

/** Back to the page this one is under; without one to the roster, where that isn’t beside the page. */
export function Back({ to }: { readonly to?: Under }) {
	const panes = usePanes();
	const href = useSpotHref();
	if (panes && to === undefined) return null;
	return (
		<ButtonLink
			aria-label={to?.label ?? "All bots"}
			className={styles.back}
			hierarchy="tertiary"
			href={href(to?.spot ?? START)}
			iconStart={<ArrowBackIcon />}
		/>
	);
}

/** A framed part of a page, its corners marked as the grid's crossings. */
export function Panel({
	title,
	line,
	end,
	children,
}: {
	readonly title?: string;
	readonly line?: ReactNode;
	readonly end?: ReactNode;
	readonly children?: ReactNode;
}) {
	return (
		<section className={styles.panel}>
			<Corners />
			{title === undefined ? null : (
				<header className={styles.panelHead}>
					<div>
						<h2>{title}</h2>
						{line === undefined ? null : <p>{line}</p>}
					</div>
					{end}
				</header>
			)}
			{children}
		</section>
	);
}

/** The four small squares where a panel's hairlines meet. */
export function Corners() {
	return (
		<span aria-hidden="true" className={styles.corners}>
			<i />
			<i />
			<i />
			<i />
		</span>
	);
}

export type Option<V extends string> = { readonly value: V; readonly label: string };

/** A short list to pick one from. */
export function Pick<V extends string>({
	label,
	options,
	value,
	onPick,
	disabled,
}: {
	readonly label: string;
	readonly options: readonly Option<V>[];
	readonly value: V;
	readonly onPick: (value: V) => void;
	readonly disabled?: boolean;
}) {
	return (
		<Dropdown.Root<string>
			disabled={disabled === true}
			items={options}
			onValueChange={(next) => {
				const picked = options.find((option) => option.value === next);
				if (picked !== undefined && picked.value !== value) onPick(picked.value);
			}}
			value={value}
		>
			<Dropdown.Trigger aria-label={label}>
				<Dropdown.Value />
				<Dropdown.Icon />
			</Dropdown.Trigger>
			<Dropdown.Portal>
				<Dropdown.Positioner>
					<Dropdown.Popup>
						<Dropdown.List>
							{options.map((option) => (
								<Dropdown.Item key={option.value} value={option.value}>
									<Dropdown.ItemText>{option.label}</Dropdown.ItemText>
									<Dropdown.ItemIndicator />
								</Dropdown.Item>
							))}
						</Dropdown.List>
					</Dropdown.Popup>
				</Dropdown.Positioner>
			</Dropdown.Portal>
		</Dropdown.Root>
	);
}

/** A form's field: its name, its control, and a line saying what it is for. */
export function Labelled({
	label,
	line,
	children,
}: {
	readonly label: string;
	readonly line?: string;
	readonly children: ReactNode;
}) {
	return (
		<Field.Root>
			<Field.Label>{label}</Field.Label>
			{children}
			{line === undefined ? null : <Field.Description>{line}</Field.Description>}
		</Field.Root>
	);
}

/** A form's last row: its way out and its one act. */
export function FormEnd({
	act,
	pending,
	disabled,
	onCancel,
}: {
	readonly act: string;
	readonly pending: boolean;
	readonly disabled?: boolean;
	readonly onCancel?: () => void;
}) {
	return (
		<div className={styles.formEnd}>
			{onCancel === undefined ? null : (
				<Button hierarchy="tertiary" onClick={onCancel}>
					Cancel
				</Button>
			)}
			<Button disabled={disabled === true} hierarchy="primary" pending={pending} type="submit">
				{act}
			</Button>
		</div>
	);
}

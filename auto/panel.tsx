// On the Automations page: what the bots think with when they work by themselves, what goes on when that fails, and
// whether they look after their tasks.

import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { ErrorLine, useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { ModelPicker, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { botsOf, useHub } from "../hub-context.tsx";
import { Panel } from "../page-parts.tsx";
import { Row, Toggle } from "../setting-rows.tsx";
import styles from "../settings.module.css";
import { byDue } from "../words.ts";
import { chainAmong } from "./chain.ts";
import { type Automation, AutomationSettings } from "./contract.ts";

const READ = ["settings", "routineModels"] as const;

export function AutomationPanel() {
	const hub = useHub();
	const { home } = hub.data;
	const bots = botsOf(hub);
	const routines = hub.data.routines.rows
		.filter((routine) => bots.some(({ id }) => id === routine.bot))
		.toSorted(byDue);
	const hold = useHeld(AutomationSettings, {}, READ);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const action = useAction(held);
	const models = useSessionModels(home === "" ? undefined : (home as WorkspaceId), "new");
	const rows = models.kind === "ready" ? models.rows : undefined;
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	if (held === undefined) return null;
	const { settings, routineModels } = held.data;
	const chain = settings.models ?? chainAmong(rows ?? []);
	const set = (change: Partial<Automation>) =>
		void action.overlap((ctx) => held.plain.set({ ...settings, ...change }, ctx));
	const setRoutineModel = (routine: string, model: ModelChoice | null) =>
		void action.overlap((ctx) => held.plain.setRoutineModel({ routine, model }, ctx));
	/** Puts `model` at place `at`; without one that place goes. */
	const choose = (at: number, model: ModelChoice | undefined) =>
		set({ models: model === undefined ? chain.toSpliced(at, 1) : chain.toSpliced(at, 1, model) });
	return (
		<>
			<Panel
				line="Routines, notifications that wake a bot, the nightly filing of memory and looks at tasks. Your chats keep their own model."
				title="When they work by themselves"
			>
				<ErrorLine text={action.error} />
				<div className={styles.rows}>
					<Row label="Model" line="None: what each bot talks with.">
						<ModelPicker
							models={rows}
							onChange={(model) => choose(0, model)}
							onNone={() => set({ models: [] })}
							value={chain[0] ?? null}
						/>
					</Row>
					{chain.length === 0 ? null : (
						<Row
							label="If its provider fails"
							line="This one goes on where the first stopped. A provider that failed is passed over for 15 minutes."
						>
							<ModelPicker
								models={rows}
								onChange={(model) => choose(1, model)}
								onNone={() => choose(1, undefined)}
								value={chain[1] ?? null}
							/>
						</Row>
					)}
					<Row
						label="Look after their tasks and goals"
						line="A free bot takes up what stands still on your Tasks board, and looks at a goal nothing came to for a week: one bot at a time, 12 times a day each at most. Times a bot named itself are kept either way."
					>
						<Toggle
							checked={settings.checkIns}
							label="Look after their tasks and goals"
							onChange={(checkIns) => set({ checkIns })}
						/>
					</Row>
				</div>
			</Panel>
			{routines.length === 0 ? null : (
				<Panel
					line="None: the model above. When a routine’s own fails, those above go on."
					title="Another model for one routine"
				>
					<div className={styles.rows}>
						{routines.map((routine) => (
							<Row key={routine.id} label={routine.title} line={bots.find(({ id }) => id === routine.bot)!.name}>
								<ModelPicker
									models={rows}
									onChange={(model) => setRoutineModel(routine.id, model)}
									onNone={() => setRoutineModel(routine.id, null)}
									value={routineModels[routine.id] ?? null}
								/>
							</Row>
						))}
					</div>
				</Panel>
			)}
		</>
	);
}

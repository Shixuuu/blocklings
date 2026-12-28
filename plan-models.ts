// The models of a plan: read from what its program lists, and told to Pi as pi-ai's definitions.

import { ModelInfo } from "@earendil-works/pi-roam/v1/providers";
import { EFFORTS, type Effort, type PlanId, type PlanModel } from "./model.ts";

const isEffort = (word: string): word is Effort => EFFORTS.some((effort) => effort === word);

type ClaudeModel = {
	readonly value?: string;
	readonly resolvedModel?: string;
	readonly displayName?: string;
	readonly supportedEffortLevels?: readonly string[];
};

/** Claude Code's answer to `initialize`, one model for each it resolves to: its short names move with every release. */
export function claudeModels(listed: readonly ClaudeModel[]): PlanModel[] {
	const models = new Map<string, PlanModel>();
	for (const { value = "", resolvedModel = value, displayName = "", supportedEffortLevels = [] } of listed) {
		if (value === "default" || resolvedModel === "" || models.has(resolvedModel)) continue;
		const small = resolvedModel.includes("haiku-4");
		models.set(resolvedModel, {
			id: resolvedModel,
			name: `Claude ${displayName}`,
			efforts: supportedEffortLevels.filter(isEffort),
			window: small ? 200_000 : 1_000_000,
			most: small ? 64_000 : 128_000,
		});
	}
	return [...models.values()];
}

/** `agy models`: a line for each model at each effort, `<model>-<effort>` and its name. Google's own models alone. */
export function antigravityModels(listed: string): PlanModel[] {
	const models = new Map<string, PlanModel>();
	for (const line of listed.split("\n")) {
		const [, id, effort, name] = /^(gemini-\S+)-([a-z]+)\s+(.+?)\s*\([^)]*\)\s*$/.exec(line) ?? [];
		if (id === undefined || effort === undefined || name === undefined || !isEffort(effort)) continue;
		const efforts: readonly Effort[] = models.get(id)?.efforts ?? [];
		models.set(id, {
			id,
			name,
			efforts: EFFORTS.filter((other) => other === effort || efforts.includes(other)),
			window: 1_048_576,
			most: 65_536,
		});
	}
	return [...models.values()];
}

/** A plan has no price per token. */
const FREE = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
/** Pi Roam 1.12 wants a model's own levels; 1.10 refuses its whole list of models over a field it doesn't know. */
const LISTS_LEVELS = "thinkingLevels" in (ModelInfo.properties as object);
/** pi-ai's name for how these models are asked: no API of pi-ai's own. */
const API = "blocklings-plan";

export function infoOf({ id, name, efforts, window }: PlanModel): ModelInfo {
	const reasoning = efforts.length > 0;
	const info = {
		model: id as ModelInfo["model"],
		name,
		reasoning,
		...(LISTS_LEVELS
			? { thinkingLevels: reasoning ? EFFORTS.filter((effort) => efforts.includes(effort)) : ["off"] }
			: {}),
		contextWindow: window,
		cost: FREE,
	};
	return info;
}

/** The model as pi-ai defines models. A level it hasn't is `null`, and Pi takes the nearest it has. */
export function definitionOf(plan: PlanId, { id, name, efforts, window, most }: PlanModel) {
	const levels = ["off", "minimal", ...EFFORTS] as const;
	const map = levels.map((level) => [level, efforts.find((effort) => effort === level) ?? null] as const);
	return {
		id,
		name,
		api: API,
		provider: plan,
		baseUrl: "",
		reasoning: efforts.length > 0,
		...(efforts.length > 0 ? { thinkingLevelMap: Object.fromEntries(map) } : {}),
		input: ["text", "image"],
		cost: FREE,
		contextWindow: window,
		maxTokens: most,
	};
}

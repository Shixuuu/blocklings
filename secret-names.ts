// What a secret may be called and the sites it may be for: checked where one is kept, and before a bot asks for one.

import { invalid } from "@earendil-works/pi-roam/v1";

/** Names a computer's programs, or the engine itself, already mean something by. */
const TAKEN =
	/^(PATH|HOME|USER|SHELL|PWD|LANG|DISPLAY|TERM|TMPDIR|(LD|DYLD|LC|XDG|SMOLVM|SMOL|SSL|GIT|NODE|PYTHON)_.*)$/;

/** `name`; throws words for one that is taken. */
export function nameOf(name: string): string {
	if (TAKEN.test(name)) throw invalid("args", `${name} already means something on a computer. Pick another name.`);
	return name;
}

/** Site names as typed, cleaned; throws words for one that is none. */
export function sitesOf(text: readonly string[]): string[] {
	const sites = text.map((site) =>
		site
			.trim()
			.toLowerCase()
			.replace(/^https?:\/\//, "")
			.replace(/[/:].*$/, ""),
	);
	const wrong = sites.find((site) => !/^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(site));
	if (wrong !== undefined) throw invalid("args", `“${wrong}” isn't a site's name. Write it like api.example.com.`);
	return [...new Set(sites)];
}

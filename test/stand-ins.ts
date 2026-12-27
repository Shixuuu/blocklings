// Puts the stand-in programs first on this process's PATH.

import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";

const PROGRAM = fileURLToPath(new URL("stand-in-cli.ts", import.meta.url));

export type StandIns = {
	/** Where they keep whether they are signed in, and their sessions. */
	readonly state: string;
	readonly remove: () => Promise<void>;
};

export async function standIns(signedIn: readonly ("claude" | "agy")[] = ["claude", "agy"]): Promise<StandIns> {
	const folder = await mkdtemp(join(tmpdir(), "blocklings-cli-"));
	const [bin, state, before] = [join(folder, "bin"), join(folder, "state"), process.env.PATH];
	await mkdir(bin);
	await mkdir(state);
	for (const name of ["claude", "agy"]) {
		const path = join(bin, name);
		const quiet = "--disable-warning=ExperimentalWarning";
		await writeFile(path, `#!/bin/sh\nexec "${process.execPath}" ${quiet} "${PROGRAM}" ${name} "$@"\n`);
		await chmod(path, 0o755);
	}
	for (const name of signedIn) await writeFile(join(state, `${name}-signed-in`), "pro");
	process.env.PATH = `${bin}${delimiter}${before}`;
	process.env.STAND_IN = state;
	return {
		state,
		remove: async () => {
			process.env.PATH = before;
			await rm(folder, { recursive: true, force: true });
		},
	};
}

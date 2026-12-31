// Pi Roam's build of the page takes no address in a stylesheet, not even a picture written into it, and then keeps the
// whole page as it was. No other check here builds the page, so this one looks.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { glob } from "node:fs/promises";
import { it } from "node:test";
import { fileURLToPath } from "node:url";

it("have no address in them", async () => {
	const cwd = fileURLToPath(new URL("../", import.meta.url));
	const exclude = (path: string) => path.includes("node_modules") || path.startsWith("android");
	const found: string[] = [];
	for await (const path of glob("**/*.css", { cwd, exclude })) {
		found.push(path);
		assert.ok(!readFileSync(`${cwd}${path}`, "utf8").includes("url("), path);
	}
	assert.ok(found.length > 10);
});

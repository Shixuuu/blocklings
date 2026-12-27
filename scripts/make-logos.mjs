// Writes `logos.ts` from `assets/apps/*.svg`, so the page needs no image requests. Run after adding a logo:
//   node scripts/make-logos.mjs
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

const root = join(import.meta.dirname, "..");
const folder = join(root, "assets/apps");
const entries = readdirSync(folder)
	.filter((file) => file.endsWith(".svg"))
	.sort()
	.map((file) => {
		const svg = readFileSync(join(folder, file), "utf8").trim();
		if (/<script|\son\w+=|href="http/i.test(svg)) throw new Error(`${file} is more than a picture`);
		return `\t${JSON.stringify(basename(file, ".svg"))}:\n\t\t"data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}",`;
	});
writeFileSync(
	join(root, "logos.ts"),
	`// Made by scripts/make-logos.mjs from assets/apps. Each logo belongs to its owner and only names their service.\n\nexport const LOGOS: Readonly<Record<string, string>> = {\n${entries.join("\n")}\n};\n`,
);

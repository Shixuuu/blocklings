// What a text loses and gains, line by line: how a change to who a bot is shows in its request.

type Line = { readonly kind: "same" | "gone" | "new"; readonly text: string };

/** The lines of both texts in reading order, those only in one marked: the longest run of common lines kept. */
export function changesOf(before: string, after: string): readonly Line[] {
	const a = before.trim().split("\n");
	const b = after.trim().split("\n");
	const common = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
	for (let i = a.length - 1; i >= 0; i--)
		for (let j = b.length - 1; j >= 0; j--)
			common[i]![j] = a[i] === b[j] ? common[i + 1]![j + 1]! + 1 : Math.max(common[i + 1]![j]!, common[i]![j + 1]!);
	const lines: Line[] = [];
	let i = 0;
	let j = 0;
	while (i < a.length || j < b.length) {
		if (i < a.length && j < b.length && a[i] === b[j]) {
			lines.push({ kind: "same", text: a[i]! });
			i++;
			j++;
		} else if (j >= b.length || (i < a.length && common[i + 1]![j]! >= common[i]![j + 1]!)) {
			lines.push({ kind: "gone", text: a[i++]! });
		} else lines.push({ kind: "new", text: b[j++]! });
	}
	return lines;
}

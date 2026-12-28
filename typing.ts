// Typing from a phone's keyboard. It tells of no keys: it changes the text of a field, a word at a time when it
// corrects, suggests or is swiped over. So what changed in the field is what gets typed.

/** What the field holds with nothing typed: something to delete, or the keyboard's delete key does nothing. */
export const FILLER = "_".repeat(40);

/**
 * The keys that make `before` into `after`: that many deletes, then the text. What stands behind the field's `caret` is
 * left alone; all before it is made anew from where it differs, since the computer's own caret is at its end.
 */
export function typed(
	before: string,
	after: string,
	caret: number = after.length,
): { readonly deletes: number; readonly text: string } {
	const [old, now] = [[...before], [...after]];
	let same = 0;
	while (same < old.length && same < now.length && old[same] === now[same]) same++;
	const behind = [...after.slice(caret)].length;
	let tail = 0;
	while (
		tail < behind &&
		tail < old.length - same &&
		tail < now.length - same &&
		old.at(-1 - tail) === now.at(-1 - tail)
	)
		tail++;
	return { deletes: old.length - same - tail, text: now.slice(same, now.length - tail).join("") };
}

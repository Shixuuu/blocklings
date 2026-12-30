// A key the Android app holds for what it does while its page is closed: its widgets (`widgets/serve.ts`) and what it
// sends of the phone (`phone/serve.ts`) each have their own. A key acts for the owner whose signed-in page made it, and
// ends with that sign-in. The server keeps only a key's hash.

import { type Ctx, type PersonId, type PiRoamPrincipal, until } from "@earendil-works/pi-roam/v1";
import { callerKey, type HttpResponse, OwnerAccess, type ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { MySignIns } from "@earendil-works/pi-roam/v1/sign-in";

type ServerCtx = Ctx<PiRoamPrincipal>;
type Host = ServerRuntime["host"];

/** Whom a key is of, and the sign-in it was made under. */
export type KeyOf = { readonly person: string; readonly signIn: string };

/**
 * Answers as the owner whose `key` it is; 401 without one, for one who is no owner now, and once its sign-in is gone,
 * when `ended` forgets it.
 */
export function asKeyOwner(
	host: Host,
	key: KeyOf | undefined,
	ended: (own: ServerCtx) => Promise<unknown>,
	answer: (person: ServerCtx, server: ServerCtx) => Promise<HttpResponse>,
	ctx: ServerCtx,
): Promise<HttpResponse> {
	const refused: HttpResponse = { kind: "error", status: 401 };
	if (key === undefined) return Promise.resolve(refused);
	const principal: PiRoamPrincipal = { kind: "person", person: key.person as PersonId, name: "" };
	return host.root(
		async (own) => {
			const { owner } = await own.get(OwnerAccess, { callerKey: callerKey(principal) });
			if (!(await until(owner, () => true, own))) return refused;
			if (!(await isSignedIn(key, own))) {
				await ended(own);
				return refused;
			}
			return host.root((server) => answer(own, server), own);
		},
		ctx,
		{ principal },
	);
}

async function isSignedIn({ signIn }: KeyOf, person: ServerCtx): Promise<boolean> {
	const { list } = await person.get(MySignIns, {});
	const now = await until(list, () => true, person);
	// Those used last come first: only with every one of them read is one that is missing gone.
	return now.moreAfter || now.rows.some((row) => row.signIn === signIn);
}

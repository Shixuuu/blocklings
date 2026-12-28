// The small program Pi's own Node runs before Tailscale. Without root, Tailscale hands every connection from the
// tailnet to the same port of this computer's loopback, so each program that listens only there (a database, a dev
// server) would be open to the tailnet. Landlock, the kernel's own limit a program puts on itself, lets it reach the
// named TCP ports alone: Tailscale's servers (443) and Pi. If the limit can't be set the program ends, so Tailscale
// never runs without it.

/** The launcher's exit code when this kernel has no such limit. */
export const NO_LIMIT = 78;

const PROGRAM = `
import ffi from "node:ffi";
const [ports, ...command] = process.argv.slice(1);
const wide = { return: "i64", arguments: ["i64", "u64", "u64", "u64", "u64"] };
const four = { return: "i32", arguments: ["i32", "u64", "u64", "u64", "u64"] };
const { functions } = ffi.dlopen(null, { syscall: wide, prctl: four });
const call = (number, a = 0n, b = 0n, c = 0n, d = 0n) => {
	const answer = functions.syscall(number, a, b, c, d);
	if (answer < 0n) process.exit(${NO_LIMIT});
	return answer;
};
const CREATE = 444n, ADD_RULE = 445n, RESTRICT = 446n, CONNECT_TCP = 2n, NET_PORT = 2n;
// TCP came with the limit's fourth version (Linux 6.7).
if (call(CREATE, 0n, 0n, 1n) < 4n) process.exit(${NO_LIMIT});
const rules = new BigUint64Array([0n, CONNECT_TCP]);
const set = call(CREATE, ffi.getRawPointer(rules), 16n);
for (const port of ports.split(",")) {
	const rule = new BigUint64Array([CONNECT_TCP, BigInt(port)]);
	call(ADD_RULE, set, NET_PORT, ffi.getRawPointer(rule));
}
// It ends with Pi's server, however that ends; and it gets no new privileges, which the limit asks for.
if (functions.prctl(1, 15n, 0n, 0n, 0n) !== 0) process.exit(${NO_LIMIT});
if (functions.prctl(38, 1n, 0n, 0n, 0n) !== 0) process.exit(${NO_LIMIT});
call(RESTRICT, set);
process.execve(command[0], command, process.env);
`;

/** The command that runs `command` able to open TCP connections to `ports` alone. */
export function confined(ports: readonly number[], command: readonly string[]): readonly [string, ...string[]] {
	return [
		process.execPath,
		"--experimental-ffi",
		"--disable-warning=ExperimentalWarning",
		"--input-type=module",
		"--eval",
		PROGRAM,
		"--",
		ports.join(","),
		...command,
	];
}

#!/usr/bin/env node
// 101 Studio by itself, without Pi Roam: its page in a browser or in the Mac app (`app/main.swift`), served to this Mac only.
//   node standalone/start.mjs [--port 4101] [--no-open]
import nodeModule from "node:module";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";

const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 26 || (major === 26 && minor < 15)) {
	console.error(
		`101 Studio needs Node.js 26.15.1 or later; this is ${process.versions.node}. Get it from https://nodejs.org\n101 Studio には Node.js 26.15.1 以降が必要です（いまは ${process.versions.node}）。`,
	);
	process.exit(1);
}
const { registerHooks } = nodeModule;
// Node.js warns that what reads the studio's TypeScript is experimental; whoever starts the studio can't do anything about it.
const { emitWarning } = process;
process.emitWarning = (warning, ...rest) => {
	if (rest[0] !== "ExperimentalWarning") emitWarning.call(process, warning, ...rest);
};

const { values } = parseArgs({
	options: { port: { type: "string", default: "4101" }, "no-open": { type: "boolean" }, app: { type: "boolean" } },
});
// The studio's files name Pi's packages; here two files of its own stand for them.
const STAND_INS = {
	"@earendil-works/pi-roam/v1": new URL("base.ts", import.meta.url).href,
	"@earendil-works/chord/plugins": new URL("plugin-files.ts", import.meta.url).href,
};
registerHooks({
	resolve(name, context, next) {
		if (Object.hasOwn(STAND_INS, name)) return { url: STAND_INS[name], shortCircuit: true };
		// The app has no Pi beside it. Where there is one (this repository, for its tests), a start must fail all the same.
		if (name.startsWith("@earendil-works/"))
			throw new Error(`${name} has nothing that stands for it without Pi Roam`);
		return next(name, context);
	},
});
// A door of its own for the `101` command: Pi's studio may run beside this one.
process.env.STUDIO101_SOCKET ??= join(homedir(), ".local/state/101studio/alone.sock");

const { startStudio } = await import("./server.ts");
await startStudio({ port: Number(values.port), open: !values["no-open"] && !values.app, app: values.app === true });

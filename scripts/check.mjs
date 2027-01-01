// Runs the independent static checks concurrently so `npm run check` finishes in the time of its slowest step.
import { spawn } from "node:child_process";

const CHECKS = [
	["build", process.execPath, ["studio/build.mjs", "--check"]],
	["names", process.execPath, ["studio/check-names.mjs"]],
	["tsc", process.execPath, ["node_modules/typescript/bin/tsc", "-p", "."]],
	["biome", "npx", ["--no-install", "biome", "check", "--error-on-warnings", "."]],
	["plugin", process.execPath, ["node_modules/@earendil-works/pi-roam/dist/pi-roam.js", "plugin", "check", "."]],
];

const run = ([name, cmd, args]) =>
	new Promise((resolve) => {
		const started = performance.now();
		const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
		let out = "";
		for (const stream of [child.stdout, child.stderr])
			stream.setEncoding("utf8").on("data", (text) => {
				out += text;
			});
		child.on("error", (err) => resolve({ name, code: 1, ms: performance.now() - started, out: err.message }));
		child.on("close", (code) => resolve({ name, code: code ?? 1, ms: performance.now() - started, out }));
	});

const results = await Promise.all(CHECKS.map(run));
const failed = results.filter((r) => r.code !== 0);
for (const r of failed) {
	console.error(`=== ${r.name} failed (${r.ms.toFixed(0)} ms) ===`);
	if (r.out.trim()) console.error(r.out.trimEnd());
}
if (failed.length > 0) process.exit(1);
console.log(`check ok (${results.map((r) => `${r.name} ${r.ms.toFixed(0)}ms`).join(", ")})`);

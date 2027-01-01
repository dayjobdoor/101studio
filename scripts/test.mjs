// Runs the page's tests by what can see the failure: `node scripts/test.mjs sound|page|studio|look|view [words of a file]`.
//   sound   what the studio hears and computes, in Node alone
//   page    the page's rules and offline sound, in jsdom; needs WEBAUDIO (CONTRIBUTING.md)
//   studio  the page in WebKit, which the Mac app shows, then in Chromium
//   look    every page and panel at five sizes, in Japanese and in English
//   view    the parts in Pi's own page, on a real Pi, in Chromium
// A second word runs only the files whose names have it: `studio library`.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const SUITES = {
	sound: ["hearing", "dsp", "tags", "harp", "speaker", "mt40", "microkorg", "diction", "visual-ear", "visual-pace"],
	page: [
		...[
			"rules",
			"desk",
			"dj-page",
			"harp-page",
			"speaker-page",
			"mt40-page",
			"microkorg-page",
			"microkorg-front",
			"diction-page",
		],
		"visual-looks",
	],
	studio: [
		...[
			"studio",
			"harp-studio",
			"library",
			"dj-drag",
			"key-mode",
			"versions",
			"guidance",
			"speaker-view",
			"mt40-view",
		],
		...["microkorg-view", "diction-view", "visual-scenes", "standalone"],
	],
	look: ["look"],
	view: [],
};
/** Many have BROWSER set to the one they browse with, which says nothing here. */
const ENGINES = ["webkit", "chromium"];
const [suite, words = ""] = process.argv.slice(2);
const root = fileURLToPath(new URL("..", import.meta.url));
const known = new Set(Object.values(SUITES).flat());
const missing = readdirSync(`${root}studio/test`).filter(
	(file) => file.endsWith(".test.mjs") && !known.has(file.slice(0, -".test.mjs".length)),
);
if (missing.length) throw new Error(`in no suite of scripts/test.mjs: ${missing.join(", ")}`);
if (!Object.hasOwn(SUITES, suite)) throw new Error(`one of: ${Object.keys(SUITES).join(", ")}`);

const files = SUITES[suite].filter((name) => name.includes(words)).map((name) => `studio/test/${name}.test.mjs`);
const run = (args, env = {}) => {
	const { status } = spawnSync(process.execPath, args, {
		cwd: root,
		stdio: "inherit",
		env: { ...process.env, ...env },
	});
	if (status) process.exitCode = 1;
};
const test = (names, env, ...options) => run(["--no-warnings", "--test", ...options, ...names], env);

if (suite !== "sound") run(["studio/build.mjs"]);
if (suite === "page") {
	const engine = process.env.WEBAUDIO ?? "";
	if (!existsSync(`${engine}node_modules/node-web-audio-api`))
		throw new Error("the page's tests need a sound engine: see WEBAUDIO in CONTRIBUTING.md");
	// A wait that never ends goes on after its test was given up, and would keep the file from ending.
	test(files, {}, "--test-timeout=300000", "--test-force-exit");
} else if (suite === "studio")
	// One after the other: live sound does not wait for a busy machine.
	for (const BROWSER of ENGINES.includes(process.env.BROWSER) ? [process.env.BROWSER] : ENGINES)
		test(files, { BROWSER }, "--test-concurrency=1", "--test-timeout=300000");
else if (suite === "look")
	for (const PAGE of ["ja", "en"]) test(files, { PAGE, BROWSER: "webkit" }, "--test-timeout=300000");
else if (suite === "view") {
	const { chromium } = await import("playwright-core");
	run(
		[
			...["--disable-warning=ExperimentalWarning", "--import", "@earendil-works/pi-roam/v1/testing/register"],
			...["--test", "--test-force-exit", "--test-timeout=120000", "view/studio-view.test.tsx"],
		],
		{ CHROMIUM_BIN: process.env.CHROMIUM_BIN ?? chromium.executablePath() },
	);
} else test(files);

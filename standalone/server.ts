// The studio's server without Pi Roam: the page, the project and the Mac's programs, for this Mac's person only.
//
// It listens on this Mac's own address. Other pages in the same browser, and other people logged in to the Mac, can reach
// that too, so everything of the person asks for the key in a header. It is no cookie: a browser sends those to every port of
// this Mac. It is new at every start. The page gets it after the `#` of the address it is opened with, which no server is
// sent. The host's name is checked against names that lead here from the outside, and a call must come from the page itself.
import { spawn } from "node:child_process";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { chmod, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { stripTypeScriptTypes } from "node:module";
import { homedir } from "node:os";
import { join } from "node:path";
import { pluginFile } from "@earendil-works/chord/plugins";
import { keepSocketOpen } from "../agents/socket.ts";
import { StudioKind } from "../contract.ts";
import { broadcastEnded, broadcastStatus } from "../mac/broadcast.ts";
import { currentJob } from "../mac/jobs.ts";
import { macMethods } from "../mac/methods.ts";
import { STUDIO_HTML, STUDIO_HTML_EN } from "../studio.generated.ts";
import { frameHeaders, STUDIO_PATH, STUDIO_PATH_EN } from "../view/frame.ts";
import { checkValue, type Kind, type StudioError } from "./base.ts";
import { StudioPi } from "./pi.ts";
import { ProjectFile } from "./project-file.ts";
import { refusal, textOf } from "./words.ts";

const HOME = process.env.STUDIO101_HOME ?? join(homedir(), "Library/Application Support/101 Studio");
/** How long quitting waits for a recording to be written whole. */
const RECORDING_ENDS = 20_000;
/** More than the largest change, and than a piece of a sound written as base64. */
const BODY_MAX = 8 * 1024 * 1024;

/** The files of the page's outer part, as the browser asks for them. */
const MODULES = new Set([
	"contract.ts",
	"agents/tool-words.ts",
	"messages.ts",
	"plugin.ts",
	"view/bridge.ts",
	"view/browser-files.ts",
	"view/frame.ts",
	"view/microphone.ts",
	"standalone/base.ts",
	"standalone/page.ts",
	"standalone/talk.ts",
	"standalone/words.ts",
]);

/** Makes the key of this start. An address from before, in a history or in another program's hands, opens nothing. */
async function newKeyIn(folder: string): Promise<string> {
	const key = randomBytes(32).toString("base64url");
	const path = join(folder, "key");
	await rm(path, { force: true }); // A file that was there would keep the rights it had.
	await writeFile(path, key, { mode: 0o600 });
	return key;
}

async function bodyOf(request: IncomingMessage): Promise<unknown> {
	const pieces: Buffer[] = [];
	let size = 0;
	for await (const piece of request as AsyncIterable<Buffer>) {
		size += piece.length;
		if (size > BODY_MAX) throw new Error("too large");
		pieces.push(piece);
	}
	return JSON.parse(Buffer.concat(pieces).toString("utf8") || "{}");
}

/** Whether the Mac records, streams or writes a file: what a quit would cut off. */
const isWorking = () => currentJob()?.status === "running" || ["starting", "live"].includes(broadcastStatus().status);

const addressOf = (port: number, key: string) => `http://127.0.0.1:${port}/#key=${key}`;
const proofOf = (key: string, of: string) => createHmac("sha256", key).update(of).digest("hex");

type Call = (args: never) => unknown;
type StudioServer = { readonly address: string; close(): Promise<void> };

/** Serves the studio on `port` (0: any). `HOME` keeps the project and the key. */
async function serveStudio({ port, app }: { port: number; app: boolean }): Promise<StudioServer> {
	await mkdir(HOME, { recursive: true });
	await chmod(HOME, 0o700);
	const project = await ProjectFile.in(HOME);
	let key = "";
	const { methods } = StudioKind as unknown as Kind;
	let shown: ServerResponse | undefined;
	// Pi speaks in many small pieces: the page is told ten times a second at most.
	let isDue = false;
	const tellTalk = () => {
		if (isDue) return;
		isDue = true;
		setTimeout(() => {
			isDue = false;
			shown?.write(`${JSON.stringify({ talk: studioPi.talk })}\n`);
		}, 100);
	};
	const studioPi = new StudioPi(join(HOME, "pi"), tellTalk);
	/** What the page around the frame asks for itself; the frame can't reach these. */
	const talkCalls: Readonly<Record<string, (args: { text?: unknown }) => unknown>> = {
		piSay: ({ text }) => {
			if (typeof text !== "string" || text.trim() === "") throw new Error("no text");
			if (text.length > 20_000) throw refusal("at most 20,000 characters", "piTooLong");
			return studioPi.say(text);
		},
		piStop: () => studioPi.stop(),
		piForget: () => studioPi.forget(),
	};
	const calls: Readonly<Record<string, Call>> = {
		...(macMethods as unknown as Record<string, Call>),
		change: ({ ops }: { ops: Parameters<typeof project.change>[0] }) => project.change(ops),
	};
	let hosts = new Set<string>();
	const isKey = (given: string | undefined | null) => {
		const [one, other] = [Buffer.from(given ?? ""), Buffer.from(key)];
		return key !== "" && one.length === other.length && timingSafeEqual(one, other);
	};
	const hasKey = (request: IncomingMessage) => isKey(String(request.headers["x-studio-key"] ?? ""));
	const say = (response: ServerResponse, status: number, type: string, body: string, headers = {}) =>
		response
			.writeHead(status, {
				"Content-Type": `${type}; charset=utf-8`,
				"Cache-Control": "no-store",
				"X-Content-Type-Options": "nosniff",
				"Referrer-Policy": "no-referrer",
				...headers,
			})
			.end(body);

	async function answer(request: IncomingMessage, response: ServerResponse): Promise<void> {
		// A name that leads here from the outside would make another site's page this one's own.
		if (!hosts.has(request.headers.host ?? "")) return void say(response, 421, "text/plain", "not here");
		const url = new URL(request.url ?? "/", `http://${request.headers.host}`);
		if (request.method === "GET") {
			// Nothing of the person is in these: the project comes with the key only.
			if (url.pathname === STUDIO_PATH || url.pathname === STUDIO_PATH_EN) {
				const page = url.pathname === STUDIO_PATH ? STUDIO_HTML : STUDIO_HTML_EN;
				const alone = page.replace(
					"<head>",
					`<head><script>window.STUDIO_ALONE = "${app ? "app" : "browser"}";</script>`,
				);
				return void say(response, 200, "text/html", alone, frameHeaders(undefined));
			}
			// Lets whoever knows the key see that this is the studio, without telling the key to what may be another program.
			if (url.pathname === "/proof")
				return void say(response, 200, "text/plain", proofOf(key, url.searchParams.get("of") ?? ""));
			if (url.pathname === "/") {
				const nonce = randomBytes(16).toString("base64");
				const page = (await readFile(pluginFile("standalone/page.html"), "utf8")).replaceAll("NONCE", nonce);
				return void say(response, 200, "text/html", page, {
					"Content-Security-Policy": `default-src 'none'; img-src data:; script-src 'self' 'nonce-${nonce}'; style-src 'unsafe-inline'; frame-src 'self' blob:; connect-src 'self'${app ? " studio-file:" : ""}; media-src blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
				});
			}
			if (url.pathname === "/events") {
				if (!hasKey(request)) return void say(response, 403, "text/plain", "not the key");
				// One page at a time, as in Pi: two would both sound, and share the few connections a browser opens to one place.
				// The one that plays is silenced only when the person says so on the other.
				if (shown !== undefined && request.headers["x-take"] !== "1")
					return void say(response, 409, "text/plain", "open in another place");
				shown?.end(`${JSON.stringify({ elsewhere: true })}\n`);
				shown = response;
				response.writeHead(200, { "Content-Type": "application/x-ndjson", "Cache-Control": "no-store" });
				const tell = (now: { revision: number; text: string }) => response.write(`${JSON.stringify(now)}\n`);
				if (project.trouble) response.write(`${JSON.stringify({ trouble: project.trouble })}\n`);
				tell(project.now);
				response.write(`${JSON.stringify({ talk: studioPi.talk })}\n`);
				const free = project.watch(tell);
				// The page takes a connection that says nothing for a lost one.
				const beat = setInterval(() => response.write("\n"), 10_000);
				// The app asks before it quits in the middle of that; the page's title tells it.
				let working = false;
				const look = () => {
					if (isWorking() === working) return;
					working = !working;
					response.write(`${JSON.stringify({ working })}\n`);
				};
				look();
				const watch = setInterval(look, 1_000);
				response.once("close", () => {
					clearInterval(beat);
					clearInterval(watch);
					free();
					if (shown === response) shown = undefined;
				});
				return;
			}
			const module = url.pathname.replace(/^\/m\//, "");
			if (url.pathname.startsWith("/m/") && MODULES.has(module))
				return void say(
					response,
					200,
					"text/javascript",
					stripTypeScriptTypes(await readFile(pluginFile(module), "utf8")),
				);
		}
		if (request.method === "POST" && url.pathname.startsWith("/call/")) {
			if (!hasKey(request) || request.headers.origin !== `http://${request.headers.host}`)
				return void say(response, 403, "text/plain", "not from the studio's page");
			const name = url.pathname.slice("/call/".length);
			const language = request.headers["x-language"] === "en" ? "en" : "ja";
			try {
				const args = await bodyOf(request);
				if (Object.hasOwn(talkCalls, name)) {
					const value = await talkCalls[name]?.(args as { text?: unknown });
					return void say(response, 200, "application/json", JSON.stringify({ value: value ?? null }));
				}
				const known = methods.get(name);
				const call = Object.hasOwn(calls, name) ? calls[name] : undefined;
				if (known === undefined || call === undefined) throw new Error(`no method ${name}`);
				const problem = checkValue(known.input as never, args);
				if (problem !== undefined) throw new Error(`${name} ${problem}`);
				const value = await call(args as never);
				return void say(response, 200, "application/json", JSON.stringify({ value: value ?? null }));
			} catch (error) {
				const { told, message } = error as StudioError;
				const words = told === undefined ? message : textOf(told, language);
				return void say(response, 400, "application/json", JSON.stringify({ error: words }));
			}
		}
		say(response, 404, "text/plain", "nothing here");
	}

	const server = createServer((request, response) => {
		answer(request, response).catch((error: Error) => {
			console.error(`101 Studio: ${error.message}`);
			if (!response.headersSent) say(response, 500, "text/plain", "failed");
			else response.end();
		});
	});
	// A page that waits for something to happen asks again every minute or so.
	server.requestTimeout = 0;
	await new Promise<void>((resolve, reject) => {
		server.once("error", reject);
		server.listen(port, "127.0.0.1", resolve);
	});
	const taken = (server.address() as { port: number }).port;
	// Only once the port is this one's: a start that fails must not lock out the studio that has it.
	await project.own();
	key = await newKeyIn(HOME);
	await writeFile(join(HOME, "port"), String(taken), { mode: 0o600 });
	hosts = new Set([`127.0.0.1:${taken}`, `localhost:${taken}`]);
	return {
		address: addressOf(taken, key),
		async close() {
			studioPi.end();
			await project.settled();
			server.closeAllConnections();
			await new Promise((resolve) => server.close(resolve));
		},
	};
}

/** Opens the page through a file only this person can read: other people of the Mac see what a program is started with. */
async function openInBrowser(address: string): Promise<void> {
	const path = join(HOME, "open.html");
	await writeFile(path, `<!doctype html><meta http-equiv="refresh" content="0;url=${address}">`, { mode: 0o600 });
	spawn("open", [path], { stdio: "ignore", detached: true })
		.on("error", () => {})
		.unref();
}

/** The address of a studio that runs with this folder already. Two would write over each other's project. */
async function runningStudio(): Promise<string | undefined> {
	const port = Number(await readFile(join(HOME, "port"), "utf8").catch(() => ""));
	if (!Number.isInteger(port) || port <= 0) return undefined;
	const key = await readFile(join(HOME, "key"), "utf8").catch(() => "");
	const of = randomBytes(16).toString("hex");
	const proof = await fetch(`http://127.0.0.1:${port}/proof?of=${of}`, { signal: AbortSignal.timeout(3_000) })
		.then((answer) => answer.text())
		.catch(() => "");
	return proof === proofOf(key, of) ? addressOf(port, key) : undefined;
}

/** Starts the studio for a person: in the browser, or for the Mac app, which hears its address on the first line. */
export async function startStudio({ port, open, app }: { port: number; open: boolean; app: boolean }): Promise<void> {
	const running = await runningStudio();
	if (running !== undefined) {
		console.log(app ? `studio ${running}` : `101 Studio runs already: ${running}`);
		if (open) await openInBrowser(running);
		return;
	}
	let studio: StudioServer;
	try {
		studio = await serveStudio({ port, app });
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "EADDRINUSE") throw error;
		// Never another port by itself: what the browser keeps, the songs above all, goes by the address.
		console.error(`101 Studio: port ${port} is taken by another program. Quit it, or start with --port.`);
		process.exitCode = 1;
		return;
	}
	keepSocketOpen();
	console.log(app ? `studio ${studio.address}` : `101 Studio: ${studio.address}\nCtrl+C ends it.`);
	if (open) await openInBrowser(studio.address);
	const end = () => {
		// What was changed last is written first, and a recording gets its end: cut off, nobody could open its file.
		Promise.allSettled([studio.close(), broadcastEnded(RECORDING_ENDS)]).finally(() => process.exit(0));
		setTimeout(() => process.exit(0), RECORDING_ENDS + 5_000).unref();
	};
	process.once("SIGINT", end);
	process.once("SIGTERM", end);
	process.once("SIGHUP", end);
	// The app holds this end open: when it is gone, however it went, so is the server.
	if (app) process.stdin.resume().once("end", end).once("error", end);
}

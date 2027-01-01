#!/usr/bin/env node
// The `101` command: controls 101 Studio from a terminal. `101 mcp` serves the same tools over MCP (stdio) to agents.
// It forwards requests to the studio, in Pi or by itself, through a Unix socket only this Mac's user can open. `101 studio`
// starts the studio by itself.
import { createRequire } from "node:module";
import { connect } from "node:net";
import { homedir } from "node:os";
import { basename, join, relative } from "node:path";
import { createInterface } from "node:readline";

const STUDIO_VERSION = createRequire(import.meta.url)("../package.json").version;
const DOORS = join(homedir(), ".local/state/101studio");
/** Where a studio listens: the one in Pi, else the one that runs by itself (`standalone/`). */
const GATES = process.env.STUDIO101_SOCKET
	? [process.env.STUDIO101_SOCKET]
	: [join(DOORS, "studio.sock"), join(DOORS, "alone.sock")];
const ja = /^ja/i.test(process.env.STUDIO101_LANG ?? process.env.LC_ALL ?? process.env.LANG ?? "");
const say = (japanese, english) => (ja ? japanese : english);
/** How this command is called here: `101`, or the way to it for who has only this folder. */
const COMMAND =
	basename(process.argv[1] ?? "") === "101"
		? "101"
		: `node ${relative(process.cwd(), process.argv[1] ?? "") || "bin/101.mjs"}`;

/** An open connection to the first studio that runs. */
function studioSocket([gate, ...others]) {
	return new Promise((resolve, reject) => {
		const socket = connect(gate);
		const refused = () => {
			if (others.length > 0) return resolve(studioSocket(others));
			reject(
				new Error(
					say(
						`101 Studio が動いていません。Pi を開いてプラグインをオンにするか、「${COMMAND} studio」で起動してください。`,
						`101 Studio is not running: open Pi with the plugin on, or start it with "${COMMAND} studio".`,
					),
				),
			);
		};
		socket.once("error", refused);
		socket.once("connect", () => {
			socket.off("error", refused);
			resolve(socket);
		});
	});
}

/** Sends one request to the studio and returns its answer. */
async function ask(tool, args = {}) {
	const socket = await studioSocket(GATES);
	return new Promise((resolve, reject) => {
		let rest = "";
		socket.setEncoding("utf8");
		socket.on("data", (chunk) => {
			rest += chunk;
			const end = rest.indexOf("\n");
			if (end < 0) return;
			socket.destroy();
			const answer = JSON.parse(rest.slice(0, end));
			if (answer.ok) resolve(answer.value);
			else reject(new Error(answer.error));
		});
		socket.once("error", reject);
		socket.once("close", () => reject(new Error(say("途中で切れました。", "The connection ended."))));
		socket.write(`${JSON.stringify({ id: 1, tool, args, cwd: process.cwd() })}\n`);
	});
}

/* ---- MCP over stdio: one JSON-RPC message a line ---- */
const INSTRUCTIONS =
	"101 Studio is a person's music studio: a DJ, a DAW, a sampler, a radio show with an MC, and a player on their Mac. " +
	"Call status first. `play`, `radio`, `control`, `volume` work the Mac's player; `deck`, `show`, `say`, `script`, `dub`, `export` and the project work the open studio page. " +
	"Music may be playing for people: don't stop or change it unless asked. `requests` holds what people asked for from the studio.";
const VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];
async function mcp() {
	const send = (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
	for await (const line of createInterface({ input: process.stdin })) {
		let message;
		try {
			message = JSON.parse(line);
		} catch {
			send({ id: null, error: { code: -32700, message: "not JSON" } });
			continue;
		}
		const { id, method, params } = message ?? {};
		if (id === undefined || method === undefined) continue; // a notification asks for nothing
		const answer = (result) => send({ id, result });
		if (method === "initialize") {
			const asked = params?.protocolVersion;
			answer({
				protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[0],
				capabilities: { tools: {} },
				serverInfo: { name: "101studio", title: "101 Studio", version: STUDIO_VERSION },
				instructions: INSTRUCTIONS,
			});
		} else if (method === "ping") answer({});
		else if (method === "tools/list") {
			ask("tools").then(
				(tools) =>
					answer({
						tools: tools.map(({ reads, ...tool }) => ({
							...tool,
							annotations: {
								readOnlyHint: reads,
								destructiveHint: /^(control|project_change|deck)$/.test(tool.name),
							},
						})),
					}),
				(error) => send({ id, error: { code: -32000, message: error.message } }),
			);
		} else if (method === "tools/call") {
			ask(String(params?.name), params?.arguments ?? {}).then(
				(value) =>
					answer({
						content: [{ type: "text", text: JSON.stringify(value, null, 1) }],
						structuredContent:
							value !== null && typeof value === "object" && !Array.isArray(value) ? value : { answer: value },
					}),
				(error) => answer({ content: [{ type: "text", text: error.message }], isError: true }),
			);
		} else send({ id, error: { code: -32601, message: `no method ${method}` } });
	}
}

/* ---- the terminal ---- */
const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
function shown({ status, title, artist, station, seconds, of, live, volume, queue, problem }) {
	const mark = { playing: "▶", paused: "❚❚", loading: "…", idle: "■" }[status] ?? "■";
	const time =
		seconds === undefined ? "" : live ? `  LIVE ${clock(seconds)}` : `  ${clock(seconds)} / ${clock(of ?? 0)}`;
	const lines = [
		status === "idle"
			? `${mark} ${say("何も流していません", "Nothing is playing")}`
			: `${mark} ${[title, artist, station === title ? "" : station].filter(Boolean).join(" · ")}${time}`,
		`   ${say("音量", "volume")} ${volume}`,
	];
	if (queue?.length > 1)
		lines.push(...queue.slice(0, 20).map((name, i) => `   ${String(i + 1).padStart(2)}  ${name}`));
	if (problem) lines.push(`   ✗ ${problem}`);
	return lines.join("\n");
}
const HELP = `101 studio                 ${say("スタジオを開く（Pi なしで動かす）", "open the studio by itself, without Pi")}
101                        ${say("いま鳴っている曲", "what plays now")}
101 <${say("曲名、URL、ファイル", "song, URL or path")}>   ${say("流す（YouTube などは yt-dlp を使用）", "play it")}
101 play                   ${say("101 Studio のテーマを流す", "play the studio's own track")}
101 add <…>                ${say("キューに足す", "queue it")}
101 radio <${say("ジャンル、局名", "genre or station")}> [${say("番号", "number")}]
101 radio-list <…>         ${say("局を探すだけ", "only list stations")}
101 pause | stop | next | prev
101 vol <0-130>    101 seek <${say("秒", "seconds")} | +10 | -10>
101 go <${say("番号", "number")}>    101 drop <${say("番号", "number")}>   ${say("キューの曲へ飛ぶ / 外す", "go to / remove a queued song")}
101 say <${say("文", "words")}>          ${say("スタジオの MC が話す", "the studio's MC says it")}
101 show on|off            ${say("番組モード", "the radio show")}
101 mix                    ${say("次の曲へつなぐ", "mix into the next song")}
101 songs [${say("検索", "words")}]
101 call <tool> [JSON]     ${say("ほかのすべての機能（一覧は 101 tools）", "everything else; 101 tools lists it")}
101 mcp                    ${say("AI エージェント用（MCP）", "for agents, over MCP")}`;
const COMMANDS =
	"add call drop go help mcp mix next np pause play prev radio radio-list say seek show songs status stop studio tools vol".split(
		" ",
	);
/** The command a single word was meant to be: one letter wrong, missing, doubled or swapped. */
function nearest(word) {
	if (word.length < 4) return undefined;
	const without = (text) => Array.from(text, (_, i) => text.slice(0, i) + text.slice(i + 1));
	return COMMANDS.find(
		(command) =>
			command !== word &&
			command.length > 3 &&
			(without(word).includes(command) ||
				without(command).includes(word) ||
				(command.length === word.length && without(word).some((one) => without(command).includes(one)))),
	);
}
async function main([word = "", ...rest]) {
	const tail = rest.join(" ");
	const player = async (tool, args) => console.log(shown(await ask(tool, args)));
	// `101 stop in the name of love` is a song, not a stop.
	switch (tail !== "" && ["pause", "stop", "next", "prev", "np", "status", "mix"].includes(word) ? "" : word) {
		case "mcp":
			return mcp();
		case "studio":
			// A song may be called that: only the word alone opens the studio. What begins with `--` is never a song: an
			// option the studio doesn't know is said to be one, not played.
			if (tail !== "" && !tail.startsWith("--")) return player("play", { what: [word, ...rest].join(" ") });
			process.argv.splice(2, 1);
			return void (await import("../standalone/start.mjs"));
		case "help":
		case "-h":
		case "--help":
			return console.log(HELP);
		case "status":
		case "np": {
			const { mac, studio, requests } = await ask("status");
			console.log(shown(mac));
			if (studio) console.log(`${say("スタジオ", "studio")}: ${studio.words || say("止まっています", "silent")}`);
			if (requests)
				console.log(say(`AI への依頼が ${requests} 件あります（101 call requests）`, `${requests} requests wait`));
			return;
		}
		case "play":
			return player("play", { what: tail });
		case "add": {
			const now = await ask("play", { what: tail, add: true });
			return console.log(now.queued ? `＋ ${now.queued}` : shown(now));
		}
		case "radio": {
			// A larger number belongs to the name, as in "FM 802".
			const pick = /\s([1-9]|1\d|2[0-4])$/.exec(tail)?.[1];
			const query = pick ? tail.slice(0, -pick.length).trim() : tail;
			const { station, now, others } = await ask("radio", { query, ...(pick ? { pick: Number(pick) } : {}) });
			console.log(shown(now));
			console.log(
				`   ${[station.country, station.codec, station.kbps && `${station.kbps} kbps`].filter(Boolean).join(", ")}`,
			);
			return console.log(others.map((name, i) => `   ${i + 1}  ${name}`).join("\n"));
		}
		case "radio-list":
			for (const [i, s] of (await ask("radio", { query: tail, look: true })).stations.entries())
				console.log(`${String(i + 1).padStart(2)}  ${s.name}  ${s.country} ${s.codec} ${s.kbps}`);
			return;
		case "pause":
			return player("control", { action: "toggle" });
		case "stop":
		case "next":
			return player("control", { action: word });
		case "prev":
			return player("control", { action: "back" });
		case "vol":
			if (!/^\d+$/.test(tail)) throw new Error(say("音量は 0〜130 です。", "A volume is 0 to 130."));
			return console.log(`${say("音量", "volume")} ${(await ask("volume", { level: Number(tail) })).volume}`);
		case "seek":
			if (!/^[+-]?\d+(\.\d+)?$/.test(tail)) throw new Error(say("秒で指定してください。", "Give seconds."));
			await ask("seek", /^[+-]/.test(tail) ? { by: Number(tail) } : { to: Number(tail) });
			return player("control", { action: "resume" });
		case "go":
			return player("queue", { place: Number(tail) });
		case "drop":
			await ask("queue", { place: Number(tail), remove: true });
			return main(["np"]);
		case "say":
			await ask("say", { text: tail });
			return;
		case "show":
			return console.log((await ask("show", { on: tail !== "off" })).words);
		case "mix":
			return console.log((await ask("deck", { action: "mix" })).words);
		case "songs":
			for (const song of (await ask("songs", tail ? { query: tail } : {})).songs)
				console.log(
					`${String(Math.round(song.bpm || 0)).padStart(4)}  ${(song.key || "").padEnd(4)} ${song.name}${song.artist ? ` · ${song.artist}` : ""}`,
				);
			return;
		case "tools":
			for (const { name, description } of await ask("tools")) console.log(`${name}\n    ${description}\n`);
			return;
		case "call": {
			const [tool = "", ...json] = rest;
			return console.log(JSON.stringify(await ask(tool, json.length ? JSON.parse(json.join(" ")) : {}), null, 2));
		}
		default:
			if (tail === "" && nearest(word))
				throw new Error(
					say(
						`「${word}」という命令はありません。「${nearest(word)}」ですか？ 曲を流すなら「101 play ${word}」です。`,
						`There is no command "${word}". Did you mean "${nearest(word)}"? To play a song of that name: 101 play ${word}`,
					),
				);
			return word === "" && tail === "" ? main(["np"]) : player("play", { what: [word, ...rest].join(" ") });
	}
}
main(process.argv.slice(2)).catch((error) => {
	console.error(error.message);
	process.exitCode = 1;
});

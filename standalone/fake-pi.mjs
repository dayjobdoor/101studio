#!/usr/bin/env node
// Stands for the person's `pi` in the tests: speaks its RPC protocol and loads the extension it is given, without a model.
//   "tool <name> <JSON>" calls that tool, "wait" goes on until it is stopped, "die" ends the program ("die quietly": without a word), "plain <words>" prints
//   the words as they are, which is no record of the protocol, "count <n>" says 1 to n at the pace of speech until it is
//   stopped, "stay" says the program's number and then ends for nothing short of a kill; all else is said back.
import { pathToFileURL } from "node:url";

const tools = new Map();
const extension = process.argv[process.argv.indexOf("--extension") + 1];
await (await import(pathToFileURL(extension).href)).default({ registerTool: (tool) => tools.set(tool.name, tool) });
const tell = (event) => process.stdout.write(`${JSON.stringify(event)}\n`);
const say = (delta) => tell({ type: "message_update", assistantMessageEvent: { type: "text_delta", delta } });
const settle = () => tell({ type: "agent_settled", aborted: false });
let isStopped = false;
let stays = false;

async function prompt(message) {
	tell({ type: "response", command: "prompt", success: true });
	const [word, name, ...json] = message.split(" ");
	if (word === "wait") return;
	if (word === "count") {
		isStopped = false;
		for (let n = 1; n <= Number(name) && !isStopped; n++) {
			say(`${n} `);
			await new Promise((resolve) => setTimeout(resolve, 100));
		}
		return isStopped ? undefined : settle();
	}
	if (word === "stay") {
		stays = true;
		process.on("SIGTERM", () => {});
		setInterval(() => {}, 1_000);
		return say(String(process.pid));
	}
	if (word === "plain") process.stdout.write(`${message.slice(6)}\n`);
	if (word === "die") {
		if (name !== "quietly") process.stderr.write("no sign-in");
		process.exit(1);
	}
	if (word === "tool") {
		tell({ type: "tool_execution_start", toolName: name });
		try {
			const result = await tools.get(name).execute("1", JSON.parse(json.join(" ")));
			tell({ type: "tool_execution_end", toolName: name, isError: false, result });
			say(result.content[0].text);
		} catch (error) {
			const result = { content: [{ type: "text", text: error.message }] };
			tell({ type: "tool_execution_end", toolName: name, isError: true, result });
		}
	} else for (const letter of message) say(letter);
	settle();
}
let rest = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (words) => {
	const lines = (rest + words).split("\n");
	rest = lines.pop();
	for (const line of lines) {
		const { type, message } = JSON.parse(line);
		if (type === "prompt") void prompt(message);
		if (type === "abort") {
			isStopped = true;
			settle();
		}
	}
});
process.stdin.on("end", () => stays || process.exit(0));

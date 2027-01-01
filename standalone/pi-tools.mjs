// The studio's tools for the Pi that `pi.ts` starts, as an extension of Pi: each call goes through the studio's own door
// (`agents/socket.ts`), marked as an agent's.
import { connect } from "node:net";

const ask = (tool, args = {}, signal) =>
	new Promise((resolve, reject) => {
		// Stopped before it began: the signal says so only once.
		if (signal?.aborted) return reject(new Error("stopped"));
		const socket = connect(process.env.STUDIO101_SOCKET);
		let rest = "";
		const stop = () => {
			socket.destroy();
			reject(new Error("stopped"));
		};
		signal?.addEventListener("abort", stop, { once: true });
		socket.setEncoding("utf8");
		socket.once("connect", () => socket.write(`${JSON.stringify({ id: 1, tool, args, agent: true })}\n`));
		socket.on("data", (chunk) => {
			rest += chunk;
			if (!rest.includes("\n")) return;
			socket.destroy();
			const { ok, value, error } = JSON.parse(rest);
			ok ? resolve(value) : reject(new Error(error));
		});
		socket.once("error", reject);
		socket.once("close", () => {
			signal?.removeEventListener("abort", stop);
			reject(new Error("the studio has stopped"));
		});
	});

export default async function studioTools(pi) {
	// `requests` are what people left for other agents.
	for (const { name, description, inputSchema } of (await ask("tools")).filter((tool) => tool.name !== "requests"))
		pi.registerTool({
			name,
			label: name,
			description,
			parameters: inputSchema,
			execute: async (_id, args, signal) => ({
				content: [{ type: "text", text: JSON.stringify(await ask(name, args, signal)) }],
				details: {},
			}),
		});
}

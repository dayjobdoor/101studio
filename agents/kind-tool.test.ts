// The studio's tools as Pi's sessions call them.
import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { kindTool, type RunTool } from "./kind-tool.ts";
import { SPECS } from "./tool-list.ts";

const deck = SPECS.find(({ name }) => name === "deck");

it("hands a tool's arguments on, and its answer back as text and data", async () => {
	const asked: unknown[] = [];
	const run: RunTool = async (tool) => {
		asked.push(tool);
		return { deck: "B" };
	};
	assert.ok(deck);
	const tool = kindTool(deck, run) as unknown as {
		execute: (args: object, api: unknown, ctx: unknown) => Promise<unknown>;
	};
	const answer = await tool.execute({ action: "load", song: "sumi" }, undefined, context);
	assert.deepEqual(asked, [{ name: "deck", args: '{"action":"load","song":"sumi"}', page: deck.page ?? 60_000 }]);
	assert.deepEqual(answer, { output: [{ type: "text", text: '{"deck":"B"}' }], structuredOutput: { deck: "B" } });
});

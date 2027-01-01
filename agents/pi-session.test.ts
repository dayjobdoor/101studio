// The studio within Pi: the names of Pi's own registries it says instead of importing are the real ones, its tools are what
// a session's agents may work, and the frame keeps standing when its view goes.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { thingMentionType } from "@earendil-works/pi-roam/v1/mentions";
import { type KindServer, kindServer } from "@earendil-works/pi-roam/v1/testing";
import * as files from "@earendil-works/pi-roam/v1/web/files";
import * as mentions from "@earendil-works/pi-roam/v1/web/mentions";
import * as transcript from "@earendil-works/pi-roam/v1/web/transcript";
import * as harness from "@earendil-works/pi-roam/v1/worker/harness";
import * as expanders from "@earendil-works/pi-roam/v1/worker/mentions";
import { StudioKind } from "../contract.ts";
import { ComposerParts, FileViewers, MentionTypes, StudioMention, ToolCards } from "../pi-names.ts";
import { djPlugin } from "../plugin.ts";
import studioServer from "../server.ts";
import { CHANNEL, parseAsk } from "../view/bridge.ts";
import { KindTools, MentionExpanders } from "../worker.ts";
import { SPECS } from "./tool-list.ts";
import { toolList, toolRun, toolWait } from "./tools.ts";

const same = (ours: { name: string; version?: number }, theirs: { name: string; version?: number }) =>
	assert.deepEqual([ours.name, ours.version], [theirs.name, theirs.version]);

it("names Pi's registries as Pi does", () => {
	same(ComposerParts, transcript.ComposerParts);
	same(ToolCards, transcript.ToolCards);
	same(FileViewers, files.FileViewers);
	same(MentionTypes, mentions.MentionTypes);
	same(KindTools, harness.KindTools);
	same(MentionExpanders, expanders.MentionExpanders);
	assert.equal(StudioMention.name, thingMentionType(StudioKind).name);
});

it("takes what plays from the frame, and only that", () => {
	const now = { on: true, title: "a".repeat(900), by: 3, next: 1, more: "x" };
	const ask = parseAsk({ channel: CHANNEL, kind: "now", now });
	assert.deepEqual(ask, {
		kind: "now",
		now: { on: true, title: "a".repeat(300), by: "", next: false },
		recording: false,
	});
	assert.deepEqual(parseAsk({ channel: CHANNEL, kind: "now", now: null }), {
		kind: "now",
		now: undefined,
		recording: false,
	});
});

it("answers an agent's tool with its result or its reason", async () => {
	assert.deepEqual(
		toolList().map(({ name }) => name),
		SPECS.map(({ name }) => name),
	);
	const status = await toolRun("status", "{}");
	assert.equal(status.ok, true);
	assert.equal(JSON.parse(status.value).studio, null);
	assert.match((await toolRun("play", '{"what":"/etc/hosts"}')).value, /Music folder/);
	assert.match((await toolRun("compose", '{"genre":"lofi"}')).value, /^the studio is not open/);
	assert.match((await toolRun("compose", "{}")).value, /needs "genre"/);
	assert.match((await toolRun("play", "{")).value, /JSON/);
	assert.match((await toolWait(status.run)).value, /gone/);
});

let server: KindServer<typeof StudioKind>;
beforeEach(async () => {
	const root = fileURLToPath(new URL("..", import.meta.url));
	server = await kindServer({ name: djPlugin.name, root, server: studioServer }, StudioKind, context);
});
afterEach(() => server.close());

it("gives its tools to agents, not to people", async () => {
	const ann = await server.person("Ann");
	const studio = await server.thingIn(server.pi);
	await server.role(server.pi, studio, { kind: "person", person: ann.person }, "admin");
	await server.holding(ann, server.pi, studio, async (ref) => {
		assert.equal(ref.toolRun, undefined);
		assert.notEqual(ref.deskPlay, undefined);
	});
});

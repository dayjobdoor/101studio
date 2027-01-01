// The studio's tools as a session's agents run them: through the worker, on a studio that answers as each case needs.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type Role,
	type SessionId,
	type ThingId,
	ThingsList,
	until,
} from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { ids, type KindServer, kindServer } from "@earendil-works/pi-roam/v1/testing";
import { withChordHost } from "@earendil-works/pi-roam/v1/worker";
import type { KindToolsEntry, SessionObjects } from "@earendil-works/pi-roam/v1/worker/harness";
import { NOT_OPEN } from "./agents/tool-list.ts";
import { Project, StudioKind } from "./contract.ts";
import { macMethods } from "./mac/methods.ts";
import { djPlugin } from "./plugin.ts";
import { EMPTY } from "./project.ts";
import studioWorker, { KindTools } from "./worker.ts";

const ROOT = fileURLToPath(new URL(".", import.meta.url));
type Answer = { run: number; done: boolean; ok: boolean; value: string };

let server: KindServer<typeof StudioKind> | undefined;
afterEach(() => server?.close());

/** The tools of a session's agents who have `role` on a studio that gives `answers`, the first to the call itself. */
async function agentsTools(answers: Answer[], role: Role = "participant") {
	const asked: unknown[] = [];
	const next = (call: unknown) => {
		asked.push(call);
		return answers.shift();
	};
	const ProjectValue = djPlugin.thingValue(StudioKind, "project", { version: 1, schema: Project, empty: EMPTY });
	const studio = defineFacet((host) => {
		thingServer(host, StudioKind, {
			values: [ProjectValue],
			implement: ({ thing, self }) =>
				({
					project: () => ProjectValue.at(self, thing).value,
					// The studio's other methods have to be there; no case calls them.
					...macMethods,
					change: next,
					musicFolder: next,
					musicPiece: next,
					toolRun: async (call: unknown) => next(call),
					toolWait: async (call: unknown) => next(call),
				}) as never,
		});
	});
	// The worker's tools are gathered by a harness, which a session has and this host has not.
	const harness = defineFacet((host) => host.serve(KindTools, { compose: (tables) => tables as never }));
	const made = await kindServer({ name: djPlugin.name, root: ROOT, server: studio }, StudioKind, context, [
		{ name: "test.worker", facet: studioWorker },
		{ name: "test.harness", facet: harness },
	]);
	server = made;
	// A session's place bears the session's own id.
	const place = await made.workspace(ids.session("s1"));
	const session = place as unknown as SessionId;
	const agents = { kind: "agent", session } as const;
	await made.role(place, place, agents, role);
	const principal = { kind: "worker", session } as const;
	// The one studio there is at Global.
	const { rows } = await made.host.root(
		async (ctx) => {
			const things = await ctx.get(ThingsList, { workspace: place, kind: StudioKind.name, from: "" });
			return until(things.list, () => true, ctx);
		},
		context,
		{ principal },
	);
	const thing = rows[0]?.thing as ThingId;
	const gathered = (await made.host.registry(KindTools, context)).value as unknown as {
		value: KindToolsEntry[];
	}[];
	const tools = gathered
		.flatMap(({ value }) => value)
		.find(({ kind }) => kind === StudioKind.name)
		?.tools({} as SessionObjects);
	assert.ok(tools !== undefined);
	// As in a session's worker, whose calls are its agents'.
	const host = { root: (fn: never, at: never) => made.host.root(fn, at, { principal }) };
	const within = withChordHost(host as never, context);
	const run = async (name: string, args: object) => {
		const tool = tools.find((one) => one.name === name);
		assert.ok(tool !== undefined, name);
		return (await tool.execute(args as never, {} as never, within)).structuredOutput;
	};
	return { names: tools.map(({ name }) => name), run, asked, thing };
}

it("waits for a tool that takes long, and hands on what it answers in the end", async () => {
	const going = { run: 7, done: false, ok: false, value: "" };
	const { run, asked } = await agentsTools([
		going,
		going,
		{ run: 7, done: true, ok: true, value: '{"file":"a.mp4"}' },
	]);
	assert.deepEqual(await run("film", { seconds: 5 }), { file: "a.mp4" });
	assert.deepEqual(asked, [{ name: "film", args: '{"seconds":5}' }, { run: 7 }, { run: 7 }]);
});
it("tells an agent how to open the studio when no page of it is open", async () => {
	const { run, thing } = await agentsTools([{ run: 1, done: true, ok: false, value: `${NOT_OPEN}: open it` }]);
	await assert.rejects(run("songs", {}), ({ message }: Error) => {
		assert.match(message, /pi__things__workspace__open/);
		assert.ok(message.includes(thing));
		return true;
	});
});
it("tells an agent why a tool failed", async () => {
	const { run } = await agentsTools([{ run: 1, done: true, ok: false, value: 'no song "x" in the studio' }]);
	await assert.rejects(run("deck", { action: "load", song: "x" }), /no song "x"/);
});
it("asks nothing of the studio for agents who may only look", async () => {
	const { run, asked } = await agentsTools([], "viewer");
	await assert.rejects(run("status", {}), /needs a Participant's role/);
	assert.deepEqual(asked, []);
});
it("offers every tool but the one that takes the requests left for other agents", async () => {
	const { names } = await agentsTools([]);
	assert.ok(names.includes("project-read"));
	assert.ok(!names.includes("requests"));
});

// The studio on the server: one is there at Global, Write changes its project and Read follows it, a Viewer can't
// change it, a bad change changes nothing, and its page comes with its policy.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { type KindServer, kindServer, within } from "@earendil-works/pi-roam/v1/testing";
import { PROJECT_MAX, StudioKind } from "./contract.ts";
import { djPlugin } from "./plugin.ts";
import { applyOps, EMPTY } from "./project.ts";
import studioServer from "./server.ts";
import { STUDIO_PATH, STUDIO_PATH_EN } from "./view/frame.ts";

const ROOT = fileURLToPath(new URL(".", import.meta.url));

let server: KindServer<typeof StudioKind>;
beforeEach(async () => {
	server = await kindServer({ name: djPlugin.name, root: ROOT, server: studioServer }, StudioKind, context);
});
afterEach(() => server.close());

it("keeps what a Participant changes", async () => {
	const ann = await server.person("Ann");
	const studio = await server.thingIn(server.pi);
	await server.role(server.pi, studio, { kind: "person", person: ann.person }, "participant");
	await server.holding(ann, server.pi, studio, async (ref, ctx) => {
		await ref.change!(
			{
				ops: [
					{ key: "bpm", json: "124" },
					{ key: "clip:a", json: '{"at":0}' },
				],
			},
			ctx,
		);
		const revision = await ref.change!({ ops: [{ key: "clip:a" }] }, ctx);
		const project = await until(ref.project!, (project) => project.revision === revision, within("the change", ctx));
		assert.deepEqual(JSON.parse(project.text), { bpm: 124 });
	});
});

it("takes the exchange of a large song as one change", async () => {
	const ann = await server.person("Ann");
	const studio = await server.thingIn(server.pi);
	await server.role(server.pi, studio, { kind: "person", person: ann.person }, "participant");
	await server.holding(ann, server.pi, studio, async (ref, ctx) => {
		const ops = Array.from({ length: 20_000 }, (_, i) => ({ key: `clip:${i}`, json: '{"at":0}' }));
		const revision = await ref.change!({ ops }, ctx);
		assert.equal(revision, 1);
	});
});

it("lets a Viewer follow, not change", async () => {
	const ann = await server.person("Ann");
	const studio = await server.thingIn(server.pi);
	await server.role(server.pi, studio, { kind: "person", person: ann.person }, "viewer");
	await server.holding(ann, server.pi, studio, async (ref, ctx) => {
		assert.equal(ref.change, undefined);
		await until(ref.project!, (project) => project.revision === 0, within("the project", ctx));
	});
});

it("serves its page in both languages with a policy that keeps it from the network and from Pi's origin", async () => {
	// The test's host answers requests as the server does; its type leaves that out.
	const { fetch } = server.world as unknown as { fetch(request: Request): Promise<Response> };
	for (const path of [STUDIO_PATH, STUDIO_PATH_EN]) {
		const answer = await fetch(new Request(`http://localhost${path}`, { headers: { host: "localhost" } }));
		assert.equal(answer.status, 200, path);
		const policy = (answer.headers.get("content-security-policy") ?? "").split(/; ?/);
		for (const rule of ["default-src 'none'", "sandbox allow-scripts", "frame-ancestors 'self'"])
			assert.ok(policy.includes(rule), `${path}: ${rule}`);
	}
});

it("reads Music for an Admin, for nobody below", async () => {
	const [ann, ben] = [await server.person("Ann"), await server.person("Ben")];
	const studio = await server.thingIn(server.pi);
	await server.role(server.pi, studio, { kind: "person", person: ann.person }, "admin");
	await server.role(server.pi, studio, { kind: "person", person: ben.person }, "editor");
	await server.holding(ann, server.pi, studio, async (ref, ctx) => {
		await assert.rejects(ref.musicPiece!({ path: "../../etc/hosts", at: 0 }, ctx), /no such folder or song/);
		await assert.rejects(ref.deskPlay!({ from: "music", what: "../../etc/hosts", name: "", at: 0 }, ctx));
		await assert.rejects(ref.deskFetch!({ address: "file:///etc/hosts" }, ctx), /not an address/);
		await assert.rejects(
			ref.airPlay!({ from: "station", what: "file:///etc/hosts", name: "", at: 0, add: false }, ctx),
			/not a station/,
		);
		assert.equal((await ref.deskNow!({}, ctx)).player.status, "idle");
	});
	await server.holding(ben, server.pi, studio, async (ref) => {
		assert.equal(ref.musicFolder, undefined);
		assert.equal(ref.musicPiece, undefined);
		assert.equal(ref.folderChoose, undefined, "a folder is the owner's to open");
		assert.equal(ref.foldersGiven, undefined);
		assert.equal(ref.deskPlay, undefined);
		assert.equal(ref.deskFetch, undefined);
		assert.equal(ref.songHead, undefined, "tags are written into the owner's files");
		assert.equal(ref.songHeadBack, undefined);
	});
});

it("changes nothing on a bad change", () => {
	const one = applyOps(EMPTY, [{ key: "bpm", json: "120" }]);
	assert.throws(() => applyOps(one, [{ key: "bpm" }, { key: "x", json: "{" }]));
	assert.throws(() => applyOps(one, [{ key: "x", json: JSON.stringify("a".repeat(PROJECT_MAX)) }]));
	assert.deepEqual(one, { revision: 1, text: '{"bpm":120}' });
	assert.equal(applyOps(EMPTY, [{ key: "__proto__", json: "1" }]).text, '{"__proto__":1}');
});

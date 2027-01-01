// The socket when the plugin is loaded anew: its callers are told at once, not left waiting for an answer.
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { openSocket } from "./socket.ts";

let folder = "";
before(async () => {
	folder = await mkdtemp(join(tmpdir(), "101-socket-"));
});
after(() => rm(folder, { recursive: true, force: true }));

it("drops the callers that are connected when it closes", async () => {
	const path = join(folder, "s.sock");
	const server = openSocket(path);
	await once(server, "listening");
	const caller = connect(path);
	await once(caller, "connect");
	try {
		server.close();
		await once(caller, "close", { signal: AbortSignal.timeout(5_000) });
		assert.equal(caller.destroyed, true);
	} finally {
		caller.destroy();
	}
});

// The studio's page, which anyone may ask for, stays out of the Pi's origin by its own headers and holds no data.
import assert from "node:assert/strict";
import { it } from "node:test";
import { frameHeaders } from "./frame.ts";

it("sandboxes the page without the Pi's origin or the network, whoever frames it", () => {
	for (const [framer, framers] of [
		[undefined, "'self'"],
		["https://shell.example", "'self' https://shell.example"],
	] as const) {
		const policy = frameHeaders(framer)["Content-Security-Policy"]?.split("; ") ?? [];
		assert.ok(policy.includes("sandbox allow-scripts"));
		assert.ok(policy.includes("default-src 'none'"));
		assert.ok(policy.includes(`frame-ancestors ${framers}`));
		// What it may load is written in the page itself or made by it: no host, not even its own.
		const sources = policy.filter((rule) => /^\S+-src /.test(rule)).flatMap((rule) => rule.split(" ").slice(1));
		const own = ["'none'", "'unsafe-inline'", "blob:", "data:"];
		assert.deepEqual(
			sources.filter((source) => !own.includes(source)),
			[],
		);
	}
});

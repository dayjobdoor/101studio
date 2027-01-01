import assert from "node:assert/strict";
import { createServer as createHttpServer } from "node:http";
import { type AddressInfo, createServer } from "node:net";
import { Readable } from "node:stream";
import { it } from "node:test";
import { gzipSync } from "node:zlib";
import {
	assertPublicHost,
	fetchScore,
	followPublicAddress,
	isPublicAddress,
	type Network,
	scoreType,
} from "./score-fetch.ts";

const TUNE = "X:1\nT:Own\nK:C\nCDEF|";
type Page = { status?: number; location?: string; body?: string | Buffer; packed?: string };
/** A made-up internet: hosts with their addresses, and pages by address. Remembers whom it connected to. */
function madeUp(hosts: Record<string, string[]>, pages: Record<string, Page>) {
	const connected: string[] = [];
	const network: Network = {
		resolve: async (host) =>
			(hosts[host] ?? []).map((address) => ({ address, family: address.includes(":") ? 6 : 4 })),
		open: async (url, to) => {
			connected.push(`${url.href} at ${to.address}`);
			const { status = 200, location, body = "", packed } = pages[url.href] ?? { status: 404 };
			return {
				status,
				headers: { ...(location ? { location } : {}), ...(packed ? { "content-encoding": packed } : {}) },
				body: Readable.from([Buffer.from(body)]),
			};
		},
	};
	return { network, connected };
}
const OPEN = { "a.example.org": ["93.184.216.34"] };

it("fetches a tune with the name its address ends in", async () => {
	const { network } = madeUp(OPEN, { "https://a.example.org/my%20tune.abc": { body: TUNE } });
	assert.deepEqual(await fetchScore(" https://a.example.org/my%20tune.abc ", network), {
		name: "my tune.abc",
		type: "abc",
		base64: Buffer.from(TUNE).toString("base64"),
	});
});
it("connects to the address it checked, not to the name again", async () => {
	const { network, connected } = madeUp(OPEN, { "https://a.example.org/x.abc": { body: TUNE } });
	await fetchScore("https://a.example.org/x.abc", network);
	assert.deepEqual(connected, ["https://a.example.org/x.abc at 93.184.216.34"]);
});
const LOCAL = /not on the public internet/;
for (const [what, address, why] of [
	["http", "http://a.example.org/x.abc", /only https/],
	["a file of this Mac", "file:///etc/passwd", /only https/],
	["a name and password", "https://me:secret@a.example.org/x.abc", /name or password/],
	["another port", "https://a.example.org:8443/x.abc", /usual https port/],
	["a host without a dot", "https://printer/x.abc", LOCAL],
	["a host of the local network", "https://nas.local/x.abc", LOCAL],
	["an address of this Mac", "https://127.0.0.1/x.abc", LOCAL],
	["an address of this Mac written as a number", "https://2130706433/x.abc", LOCAL],
	["an address of this Mac in IPv6", "https://[::1]/x.abc", LOCAL],
	["The Session", "https://thesession.org/tunes/1?format=json", /The Session's terms/],
] as const)
	it(`refuses ${what} without asking the network`, async () => {
		// These names would lead to a public host, so only the rule itself keeps them out.
		const { network, connected } = madeUp(
			{ ...OPEN, printer: ["93.184.216.34"], "nas.local": ["93.184.216.34"], "thesession.org": ["93.184.216.34"] },
			{},
		);
		await assert.rejects(fetchScore(address, network), why);
		assert.deepEqual(connected, []);
	});
it("refuses a host when one of its addresses is private", async () => {
	const { network, connected } = madeUp({ "b.example.org": ["93.184.216.34", "192.168.1.5"] }, {});
	await assert.rejects(fetchScore("https://b.example.org/x.abc", network), /not on the public internet/);
	assert.deepEqual(connected, []);
});
it("follows a redirect to another public host", async () => {
	const { network } = madeUp(
		{ ...OPEN, "c.example.org": ["2606:2800:220:1::1"] },
		{
			"https://a.example.org/x": { status: 302, location: "https://c.example.org/y.abc" },
			"https://c.example.org/y.abc": { body: TUNE },
		},
	);
	assert.equal((await fetchScore("https://a.example.org/x", network)).name, "y.abc");
});
for (const location of ["https://10.0.0.1/admin", "http://a.example.org/x.abc", "https://router.example.org/"])
	it(`does not follow a redirect to ${location}`, async () => {
		const { network, connected } = madeUp(
			{ ...OPEN, "router.example.org": ["192.168.0.1"] },
			{ "https://a.example.org/x": { status: 301, location } },
		);
		await assert.rejects(fetchScore("https://a.example.org/x", network));
		assert.equal(connected.length, 1);
	});
it("gives up on redirects without end", async () => {
	const { network, connected } = madeUp(OPEN, {
		"https://a.example.org/x": { status: 302, location: "https://a.example.org/x" },
	});
	await assert.rejects(fetchScore("https://a.example.org/x", network), /on and on/);
	assert.equal(connected.length, 6);
});
it("stops at 5 MB, also when a small packed file grows larger", async () => {
	const { network } = madeUp(OPEN, {
		"https://a.example.org/x.abc": { body: gzipSync(Buffer.alloc(6_000_000, "a")), packed: "gzip" },
	});
	await assert.rejects(fetchScore("https://a.example.org/x.abc", network), /5 MB/);
});
it("refuses a web page, whatever its name", async () => {
	const { network } = madeUp(OPEN, {
		"https://a.example.org/x.abc": { body: "<!doctype html><html><body><pre>\nK:C\nCDEF|</pre>" },
	});
	await assert.rejects(fetchScore("https://a.example.org/x.abc", network), /no ABC, MusicXML or MIDI/);
});
it("tells the four kinds of file apart by what is in them", () => {
	const kinds = [
		"MThd\0\0\0\x06",
		"PK\x03\x04....META-INF/container.xml",
		'<?xml version="1.0"?><score-partwise version="4.0">',
		TUNE,
		"PK\x03\x04....word/document.xml",
	].map((text) => scoreType(Buffer.from(text, "latin1")));
	assert.deepEqual(kinds, ["midi", "mxl", "xml", "abc", undefined]);
});
it("knows the addresses that are not of the open internet", () => {
	const closed =
		"0.0.0.0 10.1.2.3 100.64.0.1 127.0.0.1 169.254.169.254 172.31.0.1 192.168.1.1 224.0.0.1 255.255.255.255 :: ::1 ::ffff:127.0.0.1 64:ff9b::7f00:1 fc00::1 fe80::1 ff02::1 2002:7f00:1:: 2001:db8::1";
	assert.deepEqual(closed.split(" ").filter(isPublicAddress), []);
	assert.deepEqual(["8.8.8.8", "172.32.0.1", "2606:4700::1111"].filter(isPublicAddress).length, 3);
});

it("follows an agent's address only through the open internet", async () => {
	const asked: string[] = [];
	const web = createHttpServer((request, answer) => {
		asked.push(request.url ?? "");
		const leads: Record<string, string> = {
			"/moved": "/song.mp3",
			"/home": "http://192.168.1.5/x",
			"/round": "/round",
		};
		const to = leads[request.url ?? ""];
		if (to === undefined) answer.writeHead(200, { "Content-Type": "audio/mpeg" }).write("x");
		else answer.writeHead(302, { Location: to }).end();
	});
	await new Promise<void>((done) => web.listen(0, "127.0.0.1", done));
	try {
		const { port } = web.address() as AddressInfo;
		const at = (path: string) => `http://127.0.0.1:${port}${path}`;
		// This test's server stands for the open internet.
		const check = (address: string) =>
			new URL(address).port === String(port) ? Promise.resolve() : assertPublicHost(address);
		assert.equal(await followPublicAddress(at("/moved"), check), at("/song.mp3"));
		await assert.rejects(followPublicAddress(at("/home"), check), /public internet/);
		await assert.rejects(followPublicAddress(at("/round"), check), /on and on/);
		const station = createServer((socket) => socket.on("error", () => {}).end("ICY 200 OK\r\n\r\nx"));
		await new Promise<void>((done) => station.listen(0, "127.0.0.1", done));
		const old = `http://127.0.0.1:${(station.address() as AddressInfo).port}/`;
		assert.equal(await followPublicAddress(old, () => Promise.resolve()), old, "an old station");
		station.close();
	} finally {
		web.closeAllConnections();
		web.close();
	}
});

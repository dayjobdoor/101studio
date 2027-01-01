// Fetches one file from an address a person entered: https and public hosts only, checked anew at every redirect. Of sheet
// music, nothing but the four kinds of file the studio reads.
import { lookup } from "node:dns/promises";
import { request } from "node:https";
import { BlockList, isIP, isIPv6 } from "node:net";
import type { Readable } from "node:stream";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import { plainText } from "./programs.ts";

export type FetchedScore = { name: string; type: "abc" | "xml" | "mxl" | "midi"; base64: string };
type Address = { address: string; family: number };
type Answer = { status: number; headers: Record<string, string | string[] | undefined>; body: Readable };
/** The network, for a test to stand in for: who a host is, and one request to an address that was checked. */
export type Network = {
	resolve(host: string): Promise<Address[]>;
	open(url: URL, to: Address, signal: AbortSignal): Promise<Answer>;
};

const SIZE_MAX = 5 * 1024 * 1024;
const TIME_MAX = 15_000;
const HOPS_MAX = 5;

const blocked = new BlockList();
for (const [net, bits] of [
	["0.0.0.0", 8],
	["10.0.0.0", 8],
	["100.64.0.0", 10],
	["127.0.0.0", 8],
	["169.254.0.0", 16],
	["172.16.0.0", 12],
	["192.0.0.0", 24],
	["192.0.2.0", 24],
	["192.88.99.0", 24],
	["192.168.0.0", 16],
	["198.18.0.0", 15],
	["198.51.100.0", 24],
	["203.0.113.0", 24],
	["224.0.0.0", 3],
] as const)
	blocked.addSubnet(net, bits, "ipv4");
// Within what is given out to the public, these lead elsewhere: tunnels to IPv4 addresses, and examples.
blocked.addSubnet("2001::", 23, "ipv6");
blocked.addSubnet("2001:db8::", 32, "ipv6");
blocked.addSubnet("2002::", 16, "ipv6");
blocked.addSubnet("3fff::", 20, "ipv6");
const publicV6 = new BlockList();
publicV6.addSubnet("2000::", 3, "ipv6");

/** Whether an address is one of the open internet: not this Mac, its network, or anything reserved. */
export const isPublicAddress = (address: string): boolean =>
	isIPv6(address)
		? publicV6.check(address, "ipv6") && !blocked.check(address, "ipv6")
		: isIP(address) === 4 && !blocked.check(address, "ipv4");

/** Refuses an address whose host is not on the open internet: this Mac, its network, or a name that leads there. */
export async function assertPublicHost(address: string, resolve = internet.resolve): Promise<void> {
	const host = new URL(address).hostname.replace(/^\[|\]$/g, "");
	const found = isIP(host) === 0 ? await resolve(host) : [{ address: host }];
	if (found.length === 0 || !found.every((one) => isPublicAddress(one.address)))
		throw new Error("only addresses on the public internet can be played");
}

/**
 * Where an address ends once it was followed: every host on the way is one of the open internet. It keeps an agent from
 * reaching a device at home by an address or a redirect; a server that answers the player otherwise than this is not caught.
 */
export async function followPublicAddress(
	address: string,
	checkHost: (address: string) => Promise<void> = assertPublicHost,
): Promise<string> {
	let at = address;
	for (let hop = 0; hop <= HOPS_MAX; hop++) {
		await checkHost(at);
		// A station's answer never ends: only its head is read.
		const enough = new AbortController();
		const signal = AbortSignal.any([enough.signal, AbortSignal.timeout(TIME_MAX)]);
		// What only the player understands leads nowhere else: old stations answer "ICY", which is no HTTP.
		const answer = await fetch(at, {
			redirect: "manual",
			signal,
			headers: { "User-Agent": "101studio" },
		}).catch(() => null);
		if (answer === null) return at;
		const next = answer.status >= 300 && answer.status < 400 ? answer.headers.get("location") : null;
		enough.abort();
		if (next === null) return at;
		if (!URL.canParse(next, at) || !/^https?:$/.test(new URL(next, at).protocol))
			throw new Error("the address led to something that is not on the web");
		at = new URL(next, at).href;
	}
	throw new Error("the address leads on and on");
}

function checkedUrl(text: string | URL): URL {
	const url = URL.canParse(String(text)) ? new URL(text) : undefined;
	if (url === undefined) throw new Error("this is not an address");
	if (url.protocol !== "https:") throw new Error("only https addresses are fetched");
	if (url.username !== "" || url.password !== "") throw new Error("an address with a name or password is not fetched");
	if (url.port !== "") throw new Error("only the usual https port is used");
	const host = url.hostname.toLowerCase().replace(/\.$/, "");
	if (host === "thesession.org" || host.endsWith(".thesession.org"))
		throw new Error("The Session's terms do not allow using its tunes together with AI apps");
	const bare = host.replace(/^\[|\]$/g, "");
	if (isIP(bare) === 0 && (!host.includes(".") || /\.(local|localhost|internal|lan|home|arpa)$/.test(host)))
		throw new Error("this host is not on the public internet");
	return url;
}

const internet: Network = {
	resolve: (host) => lookup(host, { all: true, verbatim: true }),
	open: (url, to, signal) =>
		new Promise((resolve, reject) => {
			const asked = request(
				url,
				{
					signal,
					// The address that was checked, whatever the name would resolve to now.
					lookup: (_host, options, done) =>
						options.all === true ? done(null, [to]) : done(null, to.address, to.family),
					agent: false,
					headers: { "User-Agent": "101studio", Accept: "*/*", "Accept-Encoding": "gzip, deflate, br" },
				},
				(answer) => resolve({ status: answer.statusCode ?? 0, headers: answer.headers, body: answer }),
			);
			asked.on("error", reject);
			asked.end();
		}),
};

/** The body as sent, unpacked, never more than `SIZE_MAX` of it. */
async function readBody({ headers, body }: Answer): Promise<Buffer> {
	const tooLarge = () => new Error("the file is larger than 5 MB");
	if (Number(headers["content-length"]) > SIZE_MAX) throw tooLarge();
	const packed = String(headers["content-encoding"] ?? "identity").toLowerCase();
	const unpack =
		packed === "gzip"
			? createGunzip()
			: packed === "deflate"
				? createInflate()
				: packed === "br"
					? createBrotliDecompress()
					: undefined;
	if (unpack === undefined && packed !== "identity") throw new Error("the file came in a form that is not read");
	const stream = unpack === undefined ? body : body.pipe(unpack);
	if (unpack !== undefined) body.on("error", (error) => unpack.destroy(error));
	const pieces: Buffer[] = [];
	let size = 0;
	try {
		for await (const piece of stream as AsyncIterable<Buffer>) {
			size += piece.length;
			if (size > SIZE_MAX) throw tooLarge();
			pieces.push(piece);
		}
	} finally {
		body.destroy();
		unpack?.destroy();
	}
	return Buffer.concat(pieces);
}

/** What the file is, by what is in it and not by what its server says. */
export function scoreType(bytes: Buffer): FetchedScore["type"] | undefined {
	if (bytes.subarray(0, 4).toString("latin1") === "MThd") return "midi";
	if (bytes.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 3, 4])))
		return bytes.includes("META-INF/container.xml") ? "mxl" : undefined;
	const wide = bytes[0] === 0xff && bytes[1] === 0xfe;
	const text = bytes.subarray(0, 200_000).toString(wide ? "utf16le" : "utf8");
	if (/<score-(partwise|timewise)[\s>]/.test(text)) return "xml";
	return /^\s*K:\s*\S/m.test(text) && !/<(!doctype html|html|head|body)[\s>]/i.test(text) ? "abc" : undefined;
}

/**
 * The file at a public https `address`, whatever it is. Rejects, in a sentence, what is not allowed or does not answer.
 * It is given to nothing but the readers of the studio: scores here, data sheets in `sheet-fetch.ts`.
 */
export async function fetchPublicFile(
	address: string,
	network: Network = internet,
): Promise<{ url: URL; bytes: Buffer }> {
	let url = checkedUrl(address.trim());
	const signal = AbortSignal.timeout(TIME_MAX);
	const inTime = <T>(work: Promise<T>): Promise<T> =>
		Promise.race([
			work,
			new Promise<never>((_, reject) => {
				const stop = () => reject(new Error("the server took longer than 15 seconds"));
				if (signal.aborted) stop();
				else signal.addEventListener("abort", stop, { once: true });
			}),
		]);
	for (let hop = 0; hop <= HOPS_MAX; hop++) {
		const host = url.hostname.replace(/^\[|\]$/g, "");
		const family = isIP(host);
		const found = family ? [{ address: host, family }] : await inTime(network.resolve(host));
		const [to] = found;
		if (to === undefined || !found.every((one) => isPublicAddress(one.address)))
			throw new Error("this host is not on the public internet");
		const answer = await inTime(network.open(url, to, signal));
		const next = answer.headers.location;
		if (answer.status >= 300 && answer.status < 400 && typeof next === "string") {
			answer.body.destroy();
			if (!URL.canParse(next, url)) throw new Error("the server led to something that is not an address");
			url = checkedUrl(new URL(next, url));
			continue;
		}
		if (answer.status !== 200) {
			answer.body.destroy();
			throw new Error(`the server answered ${answer.status}`);
		}
		return { url, bytes: await inTime(readBody(answer)) };
	}
	throw new Error("the address leads on and on");
}

/** Fetches the score at `address`. Rejects what is no score. */
export async function fetchScore(address: string, network: Network = internet): Promise<FetchedScore> {
	const { url, bytes } = await fetchPublicFile(address, network);
	const type = scoreType(bytes);
	if (type === undefined) throw new Error("this is no ABC, MusicXML or MIDI file");
	return { name: nameOf(url), type, base64: bytes.toString("base64") };
}

/** What the end of an address calls its file. */
export function nameOf(url: URL): string {
	const last = url.pathname.split("/").findLast((part) => part !== "") ?? "";
	let name = last;
	try {
		name = decodeURIComponent(last);
	} catch {
		// Not written as an address should be: it is shown as it is.
	}
	return plainText(name).slice(0, 120) || url.hostname;
}

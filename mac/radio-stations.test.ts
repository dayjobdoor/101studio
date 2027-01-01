import assert from "node:assert/strict";
import { it } from "node:test";
import { stations } from "./radio-stations.ts";

const row = (more: object) => ({
	name: "Irie",
	url_resolved: "https://a.b/x",
	countrycode: "JM",
	codec: "MP3",
	bitrate: 128,
	tags: "reggae",
	lastcheckok: 1,
	...more,
});
const list = (answers: unknown[]) => {
	const asked: string[] = [];
	const fetcher = (async (url: URL) => {
		asked.push([...url.searchParams.keys()][0] ?? "");
		return new Response(JSON.stringify(answers.shift()));
	}) as unknown as typeof fetch;
	return { asked, fetcher };
};

it("finds stations by genre, else by name, in clean words", async () => {
	const bad = [row({ lastcheckok: 0 }), row({ url_resolved: "file:///etc/passwd" }), row({ name: "\u202e" })];
	const { asked, fetcher } = list([
		bad,
		[row({ name: "I\u001b[31mrie\u202e" }), row({}), row({ url_resolved: "http://c.d/" })],
	]);
	const found = await stations("Irie FM", 5, fetcher);
	assert.deepEqual(asked, ["tag", "name"]);
	assert.deepEqual(
		found.map(({ name, url }) => [name, url]),
		[
			["I [31mrie", "https://a.b/x"],
			["Irie", "http://c.d/"],
		],
	);
	await assert.rejects(stations("  ", 5, fetcher));
	await assert.rejects(stations("x", 5, list([{ no: 1 }]).fetcher), /unexpected/);
});

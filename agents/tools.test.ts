// What a tool takes before it does anything, and where an agent's radio may lead.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { PlayerNow, Target } from "../mac/player.ts";
import { assertPublicHost } from "../mac/score-fetch.ts";
import { callTool, tuneIn } from "./tools.ts";

it("says what is wrong with a value of another kind", async () => {
	for (const [name, args, said] of [
		["volume", { level: "80" }, /"level" must be a whole number/],
		["control", { action: "louder" }, /"action" must be one of pause, resume/],
		["play", { what: 5 }, /"what" must be a text/],
		["play", { what: "dub", add: "yes" }, /"add" must be true or false/],
		["seek", { to: Number.NaN }, /"to" must be a number/],
		["project_change", { set: [] }, /"set" must be an object/],
		["project_change", { remove: [5] }, /"remove" must be a list of strings/],
	] as const)
		await assert.rejects(callTool(name, args), said);
});

/** A directory with one station within the home, and a player that says what it was given. */
const radio = () => {
	const station = { name: "Irie", url: "http://192.168.1.5/live", country: "JM", codec: "MP3", kbps: "128", tags: "" };
	const played: string[] = [];
	const now = { status: "playing", title: "", artist: "", station: "Irie", live: true, position: 3, duration: 0 };
	const player = {
		play: async (targets: readonly Target[]) => void played.push(...targets.map(({ at }) => at)),
		now: { ...now, volume: 80, output: "auto", place: 1, count: 1, queue: [], problem: "" } as PlayerNow,
	};
	const follow = async (address: string) => {
		await assertPublicHost(address);
		return address;
	};
	return { played, by: { find: async () => [station], follow, player: () => player } };
};
it("plays an agent no station within the home, whatever the directory says", async () => {
	const { played, by } = radio();
	await assert.rejects(tuneIn({ query: "reggae" }, "/Music", "/Music", by), /public internet/);
	assert.deepEqual(played, []);
});
it("plays a person the station of the directory as it is", async () => {
	const { played, by } = radio();
	const { station } = (await tuneIn({ query: "reggae" }, undefined, undefined, by)) as { station: { name: string } };
	assert.equal(station.name, "Irie");
	assert.deepEqual(played, ["http://192.168.1.5/live"]);
});

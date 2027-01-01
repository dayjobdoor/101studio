import assert from "node:assert/strict";
import { createSocket } from "node:dgram";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, it, type TestContext } from "node:test";
import { focusriteDesk, readTags } from "./desk-focusrite.ts";
import { ask, controlOf, isOn, move, reads, serve, stripOf, told, until } from "./desk-made-up.ts";
import type { Control } from "./desks.ts";

const folder = mkdtempSync(join(tmpdir(), "101-desks-"));
after(() => rmSync(folder, { recursive: true, force: true }));

const framed = (xml: string) => `Length=${Buffer.byteLength(xml).toString(16).padStart(6, "0")} ${xml}`;
const ARRIVAL = `<?xml version="1.0"?><device-arrival><device id="4" model="Scarlett 18i8">
<mixer><inputs>
<input><source id="17"/><stereo id="18"/></input><input><source id="19"/><stereo id="20"/></input>
<input><source id="21"/><stereo id="22"/></input><input><source id="23"/><stereo id="24"/></input>
</inputs><mixes>
<mix id="53" name="Mix A" stereo-name="Mix A"><meter id="126"/>${[54, 58, 62, 66].map((id) => `<input><gain id="${id}"/><pan id="${id + 1}"/><mute id="${id + 2}"/><solo id="${id + 3}"/></input>`).join("")}</mix>
<mix id="127" name="Mix A" stereo-name="">${[128, 132, 136, 140].map((id) => `<input><gain id="${id}"/><mute id="${id + 2}"/></input>`).join("")}</mix>
<mix id="201" name="Mix B" stereo-name="Mix B">${[202, 206, 210, 214].map((id) => `<input><gain id="${id}"/></input>`).join("")}</mix>
</mixes></mixer>
<inputs><analogue id="794" name="Analogue 1" stereo-name="Analogue 1-2"><meter id="797"/><nickname id="795"/>
<mode id="798"><enum value="Line"/><enum value="Inst"/></mode><pad id="799"/><air id="790"/><phantom id="791"/></analogue>
<playback id="872" name="Playback 1" stereo-name="Playback 1-2"><meter id="875"/></playback>
<playback id="876" name="Playback 2" stereo-name=""><meter id="879"/></playback></inputs>
<outputs><analogue name="Line 1" stereo-name="Line &amp; 2"><available id="904"/><meter id="905"/><mute id="907"/><stereo id="909"/><gain id="912"/></analogue>
<analogue name="Line 2" stereo-name=""><available id="913"/><mute id="916"/><stereo id="918"/><gain id="921"/></analogue>
<adat name="ADAT 1"><available id="930"/><mute id="931"/></adat></outputs>
<monitoring><hardware-controls min-gain="-128" max-gain="0"><gain id="1127"/><mute id="1129"/><dim id="1130"/></hardware-controls></monitoring>
<clocking><clock-source id="973"><enum value="Internal"/><enum value="ADAT"/></clock-source></clocking></device></device-arrival>`;
// Slot 1 is one channel; 2 and 3 are not next to each other in Focusrite's own capture either.
const VALUES: Record<string, string> = {
	...{ 17: "872", 18: "true", 19: "794", 22: "true", 54: "-9.5", 58: "-20", 62: "-9.5", 202: "0", 206: "-3" },
	...{
		795: "Bass",
		797: "-40",
		798: "Inst",
		791: "true",
		875: "-30",
		879: "-18",
		904: "true",
		905: "-60",
		909: "true",
	},
	...{ 912: "-6", 913: "true", 1127: "-27", 973: "Internal" },
};

async function focusrite(t: TestContext) {
	const heard: string[] = [];
	const server = await serve(t, (line, bytes) => {
		for (const [, message = ""] of bytes.toString().matchAll(/Length=[0-9A-F]{6} (<.*?>)(?=Length=|$)/g)) {
			heard.push(message);
			// In pieces, as TCP may bring it.
			if (message.startsWith("<client-details")) {
				const all =
					framed('<client-details id="c1"/>') +
					framed('<approval id="other" authorised="true"/>') +
					framed(ARRIVAL);
				line.write(all.slice(0, 500));
				setImmediate(() => line.write(all.slice(500)));
			} else if (message.startsWith("<device-subscribe"))
				line.write(
					framed(
						`<set devid="4">${Object.entries(VALUES)
							.map(([id, value]) => `<item id="${id}" value="${value}"/>`)
							.join("")}</set>`,
					),
				);
		}
	});
	const announcer = createSocket("udp4");
	announcer.bind(0, "127.0.0.1");
	await once(announcer, "listening");
	announcer.on("message", (_, { port, address }) =>
		announcer.send(
			framed(`<server-announcement app='SAFFIRE-CONTROL' hostname='x' port='${server.port}'/>`),
			port,
			address,
		),
	);
	t.after(() => announcer.close());
	const tell = (xml: string) => {
		for (const line of server.lines) line.write(framed(xml));
	};
	const sets = () => heard.filter((one) => one.startsWith("<set "));
	return { ports: [announcer.address().port], heard, tell, sets, cut: server.cut };
}

it("waits until Focusrite Control allows the studio, then shows and works its mixer", async (t) => {
	const { ports, heard, tell, sets, cut } = await focusrite(t);
	const desk = focusriteDesk({ ports, folder, again: 0 });
	t.after(() => desk.close());
	await until(async () => (await desk.sync(ask())).status === "asking" && heard.length >= 2);
	await move(desk, { sends: [{ id: "item/1127", value: -10 }] });
	tell('<approval id="c1" authorised="true"/>');
	const now = await isOn(desk);
	assert.equal(now.name, "Scarlett 18i8");
	assert.deepEqual(
		now.strips?.map(({ side, name }) => `${side} ${name}`),
		["device Scarlett 18i8", "playback Playback 1-2", "input Bass", "output Monitor", "output Line & 2"],
	);
	assert.deepEqual(now.mixes, [
		{ id: "", name: "Mix A" },
		{ id: "201", name: "Mix B" },
	]);
	assert.deepEqual(
		(["level", "mute", "hiz", "pad", "colour", "phantom"] as const).map((what) => reads(now, "Bass", what)),
		[-20, 0, 1, 0, 0, 1],
	);
	assert.equal(controlOf(now, "Bass", "phantom").locked, true);
	assert.equal(told(now, stripOf(now, "Playback 1-2").meter), -18);
	assert.equal(reads(await desk.sync(ask({ mix: "201" })), "Bass", "level"), -3);
	await desk.sync(ask());
	assert.deepEqual(sets(), [], "nothing before it was allowed, nor by looking");

	const id = (name: string, what: Control["what"]) => controlOf(now, name, what).id;
	const send = (one: string, value: number) => move(desk, { sends: [{ id: one, value }] });
	await send(id("Playback 1-2", "level"), 50);
	await send(id("Bass", "hiz"), 0);
	await send(id("Bass", "phantom"), 0);
	await send(id("Monitor", "level"), 3);
	await send(id("Scarlett 18i8", "clock"), 1);
	const right = [
		// Both sides of the pair, the second being two channels further.
		'<set devid="4"><item id="54" value="6"/><item id="62" value="6"/></set>',
		'<set devid="4"><item id="798" value="Line"/></set>',
		'<set devid="4"><item id="1127" value="0"/></set>',
	];
	await until(() => sets().length >= right.length);
	assert.deepEqual(sets(), right);
	tell('<set devid="4"><item id="1127" value="-40"/><item id="1129" value="true"/></set>');
	await until(async () => reads(await desk.sync(ask()), "Monitor", "mute") === 1);
	const keys = () => heard.filter((one) => one.startsWith("<client-details"));
	cut();
	await until(async () => {
		await desk.sync(ask());
		return keys().length === 2;
	});
	assert.equal(keys()[0], keys()[1], "known by the same key, or it would have to be allowed again");
	assert.deepEqual(sets(), right);
});

it("reads tags whatever is wrong with them", () => {
	const names = (xml: string) => JSON.stringify(readTags(xml), (key, value) => (key === "has" ? [...value] : value));
	assert.match(
		names(`<a x="1 > 0" y='&lt;'><b/></a>`),
		/"has":\[\["x","1 > 0"\],\["y","<"\]\],"inner":\[\{"name":"b"/,
	);
	for (const bad of ["", "<", "<<<>>>", "</a></b>", '<a x="', "<a><b><c>", "<!-- x --><?y?>"]) names(bad);
	assert.ok(names("<a>".repeat(100_000)).length < 5e6);
	const began = performance.now();
	readTags('<a x="'.repeat(300_000));
	assert.ok(performance.now() - began < 1_000);
});

it("ends when Focusrite Control sends what can't be read, and says when it is not there", async (t) => {
	const { port } = await serve(
		t,
		() => {},
		(line) => line.write("Length=FFFFFF "),
	);
	const announcer = createSocket("udp4");
	announcer.bind(0, "127.0.0.1");
	await once(announcer, "listening");
	announcer.on("message", (_, from) =>
		announcer.send(framed(`<server-announcement port='${port}'/>`), from.port, from.address),
	);
	t.after(() => announcer.close());
	const desk = focusriteDesk({ ports: [announcer.address().port], folder });
	t.after(() => desk.close());
	const now = await until(async () => {
		const one = await desk.sync(ask());
		return one.status === "failed" && one;
	});
	assert.match(now.words, /too large/);
	const alone = focusriteDesk({ ports: [], folder });
	t.after(() => alone.close());
	await until(async () => (await alone.sync(ask())).status === "missing");
});

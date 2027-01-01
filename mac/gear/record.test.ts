import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, it } from "node:test";
import { fileURLToPath } from "node:url";

const folder = mkdtempSync(join(tmpdir(), "101-record-"));
after(() => rmSync(folder, { recursive: true, force: true }));
const tools =
	process.platform === "darwin" && spawnSync("/usr/bin/xcode-select", ["-p"], { stdio: "ignore" }).status === 0;

/** The sound of a control record whose needle moves as `place` says, in seconds: its waves louder and quieter by chance. */
function recordSound(rate: number, place: (t: number) => number, { noise = 0, hum = 0 } = {}) {
	let chance = 7;
	const random = () => {
		chance = (chance * 16807) % 2147483647;
		return chance / 2147483647;
	};
	const sizes = Float32Array.from({ length: 100_000 }, () => (random() < 0.5 ? 0.3 : 0.216));
	const out = new Float32Array(Math.round(rate * 1.2) * 2);
	for (let i = 0; i < out.length / 2; i++) {
		const wave = place(i / rate) * 1000;
		const size = sizes[Math.floor(wave)] ?? 0;
		const low = hum * Math.sin((2 * Math.PI * 50 * i) / rate);
		out[i * 2] = -size * Math.cos(2 * Math.PI * wave) + (random() - 0.5) * noise + low;
		out[i * 2 + 1] = size * Math.sin(2 * Math.PI * wave) + (random() - 0.5) * noise + low;
	}
	return out;
}

it("reads from a control record how it moves, both ways and through noise and hum", { skip: !tools }, () => {
	const program = join(folder, "gear");
	execFileSync("/usr/bin/swiftc", ["-O", fileURLToPath(new URL("./gear.swift", import.meta.url)), "-o", program]);
	const read = (rate: number, sound: Float32Array): { s: number; l: number }[] =>
		spawnSync(program, ["read-record", String(rate)], { input: Buffer.from(sound.buffer), maxBuffer: 1e8 })
			.stdout.toString()
			.trim()
			.split("\n")
			.map((line) => JSON.parse(line));
	const cases: [string, number, (t: number) => number, { noise?: number; hum?: number }?][] = [
		["at the pitch fader's +8%", 48_000, (t) => 20 + 1.08 * t],
		["backwards", 44_100, (t) => 20 - t],
		["scratched", 44_100, (t) => 20 + 0.4 * Math.sin(t * 8)],
		["dragged slowly", 44_100, (t) => 20 + 0.2 * t],
		["at 96 kHz", 96_000, (t) => 20 + t],
		["through noise", 44_100, (t) => 20 + t, { noise: 0.03 }],
		["through the hum of the mains", 44_100, (t) => 20 + t, { hum: 0.02 }],
	];
	for (const [name, rate, place, more] of cases) {
		const every = Math.floor(rate * 0.005) / rate;
		const reports = read(rate, recordSound(rate, place, more)).slice(40);
		assert.ok(reports.length > 190, name);
		let moved = 0;
		for (const [i, { s: speed, l: level }] of reports.entries()) {
			const t = (i + 41) * every;
			assert.ok(Math.abs(speed - (place(t) - place(t - every)) / every) < 0.09, `${name}: ${speed} at ${t}`);
			assert.ok(level > 0.01, `${name}: ${level}`);
			moved += speed * every;
		}
		// What is wrong in one report is made good in the next: the deck does not drift from the record.
		const whole = place((40 + reports.length) * every) - place(40 * every);
		assert.ok(Math.abs(moved - whole) < 0.001, `${name}: ${moved}, not ${whole}`);
	}
	assert.ok(
		read(44_100, new Float32Array(44_100)).every(({ s, l }) => s === 0 && l === 0),
		"a needle that is up",
	);
});

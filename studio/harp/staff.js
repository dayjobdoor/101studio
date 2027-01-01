// Draws a score as sheet music, with a line of tablature under it: an SVG text, and where each note ended up. The distance
// between two staff lines is 10; the first note of a file's text is "0:0" (bar:note), as in `score.js`.

/** Drawn for the studio, around the point where each sign sits on its line. */
const STAFF_GLYPHS = {
	clef: "M11.6,34.2Q11.9,33.9 11.6,33.5Q11.3,33.2 10.9,32.7Q10.6,32.3 10.4,31.8Q10.2,31.4 10.2,30.8Q10.2,30.2 10.3,29.5Q10.4,28.8 10.6,28.3Q10.9,27.7 11.3,27.3Q11.7,26.9 12.2,26.6Q12.8,26.2 13.3,26.1Q13.8,25.9 14.3,26Q14.9,26.1 15.5,26.4Q16.1,26.7 16.6,27Q17.1,27.4 17.5,27.9Q17.9,28.4 18.2,29.1Q18.6,29.8 18.7,30.5Q18.9,31.2 18.8,32Q18.7,32.8 18.3,33.8Q18,34.8 17.5,35.6Q17,36.4 16.3,37Q15.6,37.6 14.7,38.1Q13.8,38.5 12.8,38.7Q11.8,38.8 10.8,38.6Q9.8,38.3 8.7,37.8Q7.7,37.3 7,36.6Q6.2,36 5.7,35.1Q5.2,34.2 4.8,33.1Q4.4,32 4.2,30.9Q4,29.8 4,28.8Q4,27.8 4.2,26.7Q4.4,25.6 4.8,24.5Q5.1,23.4 5.8,22.2Q6.4,21 7.3,19.8Q8.2,18.6 9.1,17.4Q10,16.2 10.9,15.2Q11.7,14.2 12.7,13.2Q13.6,12.2 14.4,11.2Q15.2,10.1 15.9,9Q16.7,7.8 17.3,6.7Q17.9,5.5 18.3,4.2Q18.7,2.9 18.9,1.6Q19.1,0.2 19.1,-1.1Q19.1,-2.5 18.9,-3.8Q18.8,-5.1 18.4,-6.6Q18.1,-8 17.6,-9.3Q17.1,-10.7 16.5,-11.6Q16,-12.5 15.3,-12.8Q14.6,-13 13.8,-12.7Q13.1,-12.3 12.5,-11.7Q12,-11 11.5,-10Q11,-9 10.5,-7.7Q10.1,-6.4 9.8,-5.1Q9.6,-3.7 9.5,-2.5Q9.4,-1.2 9.5,0.1Q9.6,1.3 9.7,2.7Q9.9,4.1 10,5.6Q10.2,7.2 10.5,8.9Q10.7,10.5 11,12.3Q11.3,14.1 11.5,16Q11.8,18 12.1,20Q12.4,22 12.7,24.1Q13,26.1 13.2,28.2Q13.5,30.3 13.8,32.4Q14,34.5 14.2,36.3Q14.5,38.1 14.6,39.4Q14.8,40.7 14.9,41.7Q15,42.7 14.9,43.6Q14.9,44.5 14.6,45.5Q14.4,46.4 14.1,47.3Q13.8,48.2 13.3,48.8Q12.9,49.4 12.2,49.8Q11.6,50.2 10.8,50.5Q9.9,50.7 9.2,50.7Q8.6,50.7 8.1,50.5Q7.5,50.2 7,49.7Q6.5,49.1 6.2,48.7Q5.8,48.3 5.4,48.6Q5,48.9 5.3,49.4Q5.7,49.8 6.2,50.5Q6.7,51.2 7.5,51.6Q8.2,52.1 9.2,52.1Q10.1,52.1 11.1,51.9Q12.1,51.6 13,51.1Q13.9,50.6 14.5,49.7Q15.1,48.9 15.5,47.9Q15.9,46.8 16.1,45.8Q16.3,44.7 16.4,43.7Q16.4,42.7 16.4,41.6Q16.3,40.6 16.1,39.2Q15.9,37.9 15.7,36.1Q15.5,34.3 15.3,32.2Q15,30.1 14.7,28Q14.4,25.9 14.2,23.9Q13.9,21.8 13.6,19.8Q13.3,17.7 13,15.8Q12.7,13.9 12.5,12.1Q12.2,10.3 12,8.7Q11.7,7 11.5,5.5Q11.3,3.9 11.2,2.6Q11.1,1.2 11.1,0Q11.1,-1.2 11.2,-2.3Q11.2,-3.5 11.5,-4.7Q11.7,-6 12.1,-7.2Q12.5,-8.4 12.9,-9.3Q13.2,-10.2 13.6,-10.8Q14,-11.4 14.4,-11.7Q14.7,-12 15,-11.9Q15.2,-11.9 15.5,-11.1Q15.8,-10.2 16,-8.9Q16.2,-7.6 16.3,-6.2Q16.4,-4.9 16.4,-3.6Q16.4,-2.4 16.4,-1.2Q16.3,0 16.1,1.1Q15.9,2.3 15.6,3.4Q15.2,4.4 14.8,5.5Q14.3,6.6 13.7,7.7Q13.2,8.7 12.4,9.7Q11.7,10.6 10.8,11.6Q9.9,12.5 9,13.5Q8,14.6 7,15.7Q6,16.8 4.9,18Q3.8,19.2 3,20.5Q2.1,21.8 1.5,23.2Q0.9,24.5 0.5,25.9Q0.2,27.3 0.2,28.8Q0.2,30.2 0.5,31.7Q0.9,33.1 1.6,34.5Q2.3,35.8 3.2,36.9Q4.2,38 5.4,38.7Q6.6,39.4 7.9,39.8Q9.3,40.2 10.5,40.3Q11.8,40.4 13,40.2Q14.2,40.1 15.4,39.7Q16.5,39.3 17.6,38.6Q18.6,38 19.4,37Q20.2,36 20.8,34.9Q21.4,33.7 21.7,32.5Q21.9,31.2 21.8,30Q21.7,28.9 21.2,27.8Q20.7,26.7 20,25.9Q19.3,25 18.4,24.4Q17.5,23.8 16.5,23.6Q15.4,23.3 14.4,23.3Q13.4,23.3 12.5,23.6Q11.6,24 10.8,24.6Q10.1,25.2 9.5,25.9Q8.9,26.7 8.7,27.5Q8.4,28.4 8.4,29.3Q8.3,30.2 8.4,31Q8.6,31.8 9,32.5Q9.4,33.1 10,33.6Q10.5,34 10.9,34.3Q11.3,34.5 11.6,34.2ZM5.6,45.4a2.9,2.9 0 1 0 .02,0Z",
	sharp: "M2.3,-14.2h1.1v28h-1.1zM6,-15.4h1.1v28h-1.1zM0,-3.2L9.4,-6.4v3.6L0,.4zM0,6L9.4,2.8v3.6L0,9.6z",
	flat: "M0,-17.5h1.2v14.6C3,-4.8 7.6,-5.2 7.6,-1.2C7.6,2.6 3.6,4.6 0,7.6zM1.2,-.8v5.2C3.4,2.6 4.9,.9 4.9,-1.1C4.9,-3.4 2.6,-2.8 1.2,-.8z",
	natural: "M0,-14h1.1v8.6L6.8,-7v20.4h-1.1v-8.4L0,6.6zM1.1,-1.6v4.4L5.7,1.4v-4.4z",
	rest4: "M2.4,-14.6C4.6,-11.4 7,-8.6 8.8,-6.4C6.6,-3.8 5.4,-1.2 9.6,4.4C9.9,4.8 9.5,5.2 9.1,5C6.2,3.8 3.4,5 6.4,10.6C6.6,11 6.2,11.4 5.8,11.1C1.2,8.2 -1,3 4.9,3.2L.7,-2.2C3.8,-5.4 4.4,-8.2 1.9,-14.1C1.7,-14.7 2.1,-15 2.4,-14.6z",
	doubleSharp:
		"M-4.6,-4.6h3.2L0,-2.2L1.4,-4.6H4.6V-1.4L2.2,0L4.6,1.4V4.6H1.4L0,2.2L-1.4,4.6H-4.6V1.4L-2.2,0L-4.6,-1.4z",
	hook: "M2.7,-6.9a2.35,2.35 0 1 0 1.9,3.7C6,-3 7.4,-3.9 8.4,-5.4L9.2,-7.2C8,-5.2 6.4,-4.2 5,-4.4A2.35,2.35 0 0 0 2.7,-6.9z",
	flag: "M0,0C.9,6.2 9.2,9.4 9,18.2C8.9,21.4 7.9,24 6.6,26.4C8.1,19.2 4.4,13.4 0,12.2z",
	flags: "M0,0C.9,5 9,7.4 8.9,14.6C8.9,16 8.6,17.2 8.1,18.4C7.6,13.6 4,9.8 0,9z",
	whole: "M0,-5C4.4,-5 8,-2.9 8,0S4.4,5 0,5S-8,2.9 -8,0S-4.4,-5 0,-5zM-1,-4C-3.4,-4 -4,-2 -3.2,.2S-.2,4 1.4,4S4,2.2 3.2,-.2S.8,-4 -1,-4z",
	half: "M0,-4.6C3.6,-4.6 6.6,-2.6 6.6,0S3.6,4.6 0,4.6S-6.6,2.6 -6.6,0S-3.6,-4.6 0,-4.6zM0,-2.6C-3,-2.6 -5.7,-1.4 -5.7,0S-3,2.6 0,2.6S5.7,1.4 5.7,0S3,-2.6 0,-2.6z",
};
/** The signs before a note by how it is altered: `[glyph, where it stands before the head]`. */
const ACCIDENTALS = {
	2: [["doubleSharp", -14]],
	1: [["sharp", -18]],
	0: [["natural", -18]],
	"-1": [["flat", -18]],
	"-2": [
		["flat", -26],
		["flat", -18],
	],
};
const STAFF_BOTTOM = 30; // The bottom line is an E4 (see `staffStep`).
const staffY = (step) => 40 - (step - STAFF_BOTTOM) * 5;
/** Where the signs of a key stand, by their order. */
const SHARP_STEPS = [38, 35, 39, 36, 33, 37, 34];
const FLAT_STEPS = [34, 37, 33, 36, 32, 35, 31];

const inTenths = (value) => +value.toFixed(1);
const glyph = (name, x, y, more = "") =>
	`<path d="${STAFF_GLYPHS[name]}" fill-rule="${/clef|sharp/.test(name) ? "nonzero" : "evenodd"}" transform="translate(${inTenths(x)} ${inTenths(y)})${more}"/>`;
const staffBox = (x, y, width, height, more = "") =>
	`<rect x="${inTenths(x)}" y="${inTenths(y)}" width="${inTenths(width)}" height="${inTenths(height)}"${more}/>`;

/** What is drawn for a bar's notes: long or crooked lengths parted into tied ones. */
function staffElements(bar, i) {
	const parts = [];
	bar.notes.forEach((note, k) => {
		const by = note.tup ? note.tup[0] / note.tup[1] : 1;
		let at = note.at;
		let left = note.len;
		while (left > 0.5) {
			const whole = left * by;
			const length = writtenValue(whole) ? whole : (WRITTEN_LENGTHS.find((one) => one <= whole + 0.5) ?? whole);
			const value = writtenValue(length) ?? { type: 6, dots: 0 };
			left -= length / by;
			parts.push({
				...value,
				id: `${i}:${k}`,
				first: at === note.at,
				at,
				len: length / by,
				rest: note.midi == null,
				note,
				tup: note.tup,
				tie: note.midi != null && (left > 0.5 || !!note.tie),
			});
			at += length / by;
		}
	});
	const only = parts.length === 1 && parts[0].rest;
	if (only) Object.assign(parts[0], { type: 0, dots: 0, wholeBar: true });
	return parts;
}

/** Eighths and shorter notes that hang together, by the beats of the meter; the bar lacks its first `lead` ticks. */
function beamGroups(parts, meter, lead) {
	const beat = beatTicks(meter);
	const wide = beat === TICKS && meter[0] % 2 === 0 ? 2 * TICKS : beat;
	const groups = [];
	let group = null;
	const windowOf = (part, size) => Math.floor((part.at + lead + 0.5) / size);
	for (const part of parts) {
		if (part.rest || part.type < 3) {
			group = null;
			continue;
		}
		if (group && windowOf(group[0], beat) !== windowOf(part, beat)) {
			const last = group.at(-1);
			const calm = [...group, part].every((one) => one.type === 3 && !one.tup && !one.dots);
			const touches = Math.abs(last.at + last.len - part.at) < 1;
			if (!(calm && touches && windowOf(group[0], wide) === windowOf(part, wide))) group = null;
		}
		if (group) group.push(part);
		else groups.push((group = [part]));
	}
	return groups.filter((one) => one.length > 1);
}

const tabWidth = (text) =>
	[...text].reduce((sum, char) => sum + (/['.]/.test(char) ? 3.4 : /[吹吸]/.test(char) ? 13 : 8.2), 0);

/** Whether a note's tie goes over it: away from its stem, or from the middle of the staff where it has none. */
const isTieOver = (part) => (part.type === 0 ? part.y <= 20 : part.down);

/** Lays bars into lines of `room`, as evenly filled as they can be. Answers the first bar of each line. */
function breakStaffLines(widths, room) {
	const best = [{ cost: 0, from: 0 }];
	for (let end = 1; end <= widths.length; end++) {
		best[end] = { cost: Infinity, from: end - 1 };
		let sum = 0;
		for (let from = end - 1; from >= 0; from--) {
			sum += widths[from];
			const space = room(from);
			if (sum > space && from < end - 1) break;
			const loose = Math.max(0, (space - sum) / space);
			// The last line may stay short.
			const cost = best[from].cost + (end === widths.length ? loose * 0.3 : loose) ** 2 + 0.002;
			if (cost < best[end].cost) best[end] = { cost, from };
		}
	}
	const starts = [];
	for (let end = widths.length; end > 0; end = best[end].from) starts.unshift(best[end].from);
	return starts;
}

/**
 * The sheet as SVG. `width` in staff units; `tabs` and `names` give the texts under each note by its id. Answers
 * `{svg, height, notes: {id: {x, line}}, lines: [{top, bottom, left, right, bars: [{bar, x, width}]}]}`, all in the same
 * units; the notes are groups with `data-n`, the bars behind them have `data-b`. `print` adds a head and black on white.
 */
function drawStaff(score, { width = 800, tabs = {}, names = null, print = false, head = "" } = {}) {
	const bars = [];
	let fifths = score.fifths;
	const meters = barMeters(score);
	const leads = barLeads(score);
	let tiedStep = null;
	score.bars.forEach((bar, i) => {
		const keyBefore = fifths;
		fifths = bar.fifths ?? fifths;
		const parts = staffElements(bar, i);
		const shown = {};
		for (const part of parts) {
			if (part.rest) {
				tiedStep = null;
				continue;
			}
			const { note } = part;
			part.step = staffStep(note);
			part.y = staffY(part.step);
			const now = shown[part.step] ?? keyAlter(fifths, note.step);
			if (note.alter !== now && tiedStep !== part.step) part.accidental = ACCIDENTALS[note.alter];
			if (tiedStep !== part.step) shown[part.step] = note.alter;
			tiedStep = part.tie ? part.step : null;
		}
		const groups = beamGroups(parts, meters[i], leads[i]);
		for (const group of groups) for (const part of group) part.group = group;
		for (const part of parts) {
			const label = part.first && !part.rest ? (tabs[part.id] ?? "") : "";
			const name = part.first && !part.rest ? (names?.[part.id] ?? "") : "";
			part.label = label;
			part.name = name;
			part.before = part.accidental ? 11 + (part.accidental.length - 1) * 8 : 0;
			part.own = 11 + part.dots * 6 + (part.type >= 3 && !part.group && !part.rest ? 5 : 0);
			const spread = 23 * (part.len / 240) ** 0.55 + 4;
			part.natural = Math.max(spread, part.own + 3, tabWidth(label) + 6, tabWidth(name) * 0.85 + 6) + part.before;
			if (part.wholeBar) part.natural = 46;
		}
		const signs = bar.fifths != null ? Math.max(Math.abs(fifths), Math.abs(keyBefore)) * 9 + (bar.open ? 14 : 8) : 0;
		const lead = 9 + signs + (bar.meter ? 22 : 0) + (bar.open ? 10 : 0);
		const tail = 4 + (bar.close ? 10 : 0);
		bars.push({
			bar,
			i,
			parts,
			groups,
			fifths,
			keyBefore,
			lead,
			tail,
			natural: lead + tail + parts.reduce((sum, part) => sum + part.natural, 0),
		});
	});
	const margin = print ? 40 : 4;
	const across = width - margin * 2;
	const prefixOf = (first) => 36 + Math.abs(bars[first].fifths) * 9 + (first === 0 ? 24 : 0);
	const starts = bars.length
		? breakStaffLines(
				bars.map((one) => one.natural),
				(from) => across - prefixOf(from),
			)
		: [];
	const out = [];
	const placed = {};
	const lines = [];
	let top = print ? 110 : 6;
	if (print) {
		out.push(
			`<text x="${width / 2}" y="46" text-anchor="middle" font-size="22" font-weight="700">${xmlText(score.title)}</text>`,
			`<text x="${width - margin}" y="70" text-anchor="end" font-size="11">${xmlText(score.by)}</text>`,
			`<text x="${margin}" y="70" font-size="11">${xmlText(head)}</text>`,
		);
	}
	starts.forEach((first, lineIndex) => {
		const row = bars.slice(first, starts[lineIndex + 1] ?? bars.length);
		const prefix = prefixOf(first);
		const natural = row.reduce((sum, one) => sum + one.natural, 0);
		const isLast = lineIndex === starts.length - 1;
		const stretch = Math.min((across - prefix) / natural, isLast ? 1.35 : 3);
		const heights = row.flatMap((one) => one.parts.filter((part) => !part.rest).map((part) => part.y));
		const highest = Math.min(0, ...heights.map((y) => y - 4));
		const lowest = Math.max(40, ...heights.map((y) => y + 5));
		const draw = [];
		const under = [];
		let x = margin + prefix;
		const right = margin + prefix + natural * stretch;
		let peak = highest;
		let floor = lowest;
		// Stems and beams first, as they decide how much room the line takes.
		for (const one of row) {
			one.x = x;
			one.width = one.natural * stretch;
			let at = x + one.lead * Math.min(1.15, stretch);
			const spare = one.width - (one.lead + one.tail) * Math.min(1.15, stretch);
			const inner = one.parts.reduce((sum, part) => sum + part.natural, 0);
			for (const part of one.parts) {
				part.x = at + part.before + 6;
				at += (part.natural * spare) / inner;
				part.end = at;
				if (part.wholeBar) part.x = x + one.width / 2;
			}
			x += one.width;
			for (const part of one.parts) {
				if (part.rest || part.type === 0 || part.group) continue;
				part.down = part.y <= 20;
				const reach = 35 + Math.max(0, part.type - 4) * 7;
				part.stem = part.down ? Math.max(part.y + reach, 20) : Math.min(part.y - reach, 20);
				peak = Math.min(peak, part.stem);
				floor = Math.max(floor, part.stem);
			}
			for (const group of one.groups) {
				const far = group.reduce((most, part) => (Math.abs(part.y - 20) > Math.abs(most - 20) ? part.y : most), 20);
				const down = far <= 20;
				const [head1, tail1] = [group[0], group.at(-1)];
				const slope = clamp((tail1.y - head1.y) * 0.4, -9, 9) / Math.max(20, tail1.x - head1.x);
				const deep = Math.max(...group.map((part) => part.type)) - 3;
				const reach = 31 + deep * 6;
				const lineAt = (part) => slope * (part.x - head1.x);
				const base = down
					? Math.max(...group.map((part) => part.y + reach - lineAt(part)), 20 - Math.min(0, lineAt(tail1)))
					: Math.min(...group.map((part) => part.y - reach - lineAt(part)), 20 - Math.max(0, lineAt(tail1)));
				for (const part of group) {
					part.down = down;
					part.stem = base + lineAt(part);
					peak = Math.min(peak, part.stem);
					floor = Math.max(floor, part.stem);
				}
			}
			// Three notes in the time of two: the number stands where the beam is.
			one.tuplets = [];
			let run = null;
			for (const part of one.parts) {
				if (part.tup && run && run.length < run[0].tup[0] && run[0].tup.join() === part.tup.join()) {
					const filled = run.reduce((sum, each) => sum + each.len, 0);
					if (filled < smallestUnit(run) * run[0].tup[1] - 1) {
						run.push(part);
						continue;
					}
				}
				run = part.tup ? [part] : null;
				if (run) one.tuplets.push(run);
			}
			for (const each of one.tuplets) {
				const sounding = each.filter((part) => !part.rest);
				each.down = sounding.length ? sounding[0].down : false;
				const ends = sounding.map((part) => part.stem ?? part.y);
				each.y = each.down ? Math.max(40, ...ends) + 11 : Math.min(0, ...ends) - 5;
				peak = Math.min(peak, each.y - 9);
				floor = Math.max(floor, each.y + 2);
			}
		}
		const hasEnding = row.some((one) => one.bar.ending);
		if (hasEnding) peak -= 17;
		const hasTabs = row.some((one) => one.parts.some((part) => part.label));
		const hasNames = row.some((one) => one.parts.some((part) => part.name));
		const tabY = floor + 21;
		const nameY = tabY + (hasTabs ? 15 : 0);
		const bottom = (hasNames ? nameY : hasTabs ? tabY : floor) + 7;
		const staffTop = top - peak + 4;
		for (const y of [0, 10, 20, 30, 40]) under.push(staffBox(margin, y - 0.45, right - margin, 0.9, ' class="sl"'));
		draw.push(glyph("clef", margin + 5, 0));
		const keySigns = (sharps, left) => {
			for (let k = 0; k < Math.abs(sharps); k++)
				draw.push(
					glyph(sharps > 0 ? "sharp" : "flat", left + k * 9, staffY((sharps > 0 ? SHARP_STEPS : FLAT_STEPS)[k])),
				);
			return Math.abs(sharps) * 9;
		};
		const time = ([beats, unit], left) =>
			draw.push(
				`<g class="sm" text-anchor="middle"><text x="${inTenths(left)}" y="19.6">${beats}</text><text x="${inTenths(left)}" y="39.6">${unit}</text></g>`,
			);
		const keyWidth = keySigns(row[0].fifths, margin + 33);
		if (lineIndex === 0) time(score.meter, margin + 33 + keyWidth + 11);
		for (const one of row) {
			const { bar } = one;
			const wide = Math.min(1.15, stretch);
			const last = one.i === bars.length - 1;
			under.push(
				`<rect class="hb" data-b="${one.i}" x="${inTenths(one.x)}" y="${inTenths(peak - 2)}" width="${inTenths(one.width)}" height="${inTenths(bottom - peak + 2)}"/>`,
			);
			let inside = one.x + 5;
			// A key that changes with a new line stands at its head, like any other.
			if (bar.fifths != null && one !== row[0]) {
				const cancel = bar.fifths === 0 ? Math.abs(one.keyBefore) : 0;
				if (cancel) {
					for (let k = 0; k < cancel; k++)
						draw.push(
							glyph("natural", inside + k * 9, staffY((one.keyBefore > 0 ? SHARP_STEPS : FLAT_STEPS)[k])),
						);
					inside += cancel * 9 + 4;
				} else inside += keySigns(bar.fifths, inside) + (bar.open ? 10 : 4);
			}
			if (bar.meter) {
				time(bar.meter, inside + 9);
				inside += 20;
			}
			if (bar.open) {
				draw.push(staffBox(inside - 5, 0, 3, 40), staffBox(inside, 0, 1, 40));
				for (const y of [15, 25]) draw.push(`<circle cx="${inTenths(inside + 5)}" cy="${y}" r="1.9"/>`);
			}
			const end = one.x + one.width;
			if (bar.close) {
				draw.push(staffBox(end - 3, 0, 3, 40), staffBox(end - 6.4, 0, 1, 40));
				for (const y of [15, 25]) draw.push(`<circle cx="${inTenths(end - 10.5)}" cy="${y}" r="1.9"/>`);
			} else if (last) draw.push(staffBox(end - 3, 0, 3, 40), staffBox(end - 6.4, 0, 1, 40));
			else if (bar.double) draw.push(staffBox(end - 1, 0, 1, 40), staffBox(end - 4.4, 0, 1, 40));
			else draw.push(staffBox(end - 0.5, 0, 1, 40));
			if (bar.ending) {
				const starts1 =
					one.i === 0 || bars[one.i - 1].bar.ending?.join() !== bar.ending.join() || bars[one.i - 1].bar.close;
				const ends1 = bars[one.i + 1]?.bar.ending?.join() !== bar.ending.join() || bar.close;
				const y = peak + 5;
				draw.push(staffBox(one.x + 1, y, one.width - (ends1 ? 4 : 0), 1));
				if (starts1)
					draw.push(
						staffBox(one.x + 1, y, 1, 10),
						`<text x="${inTenths(one.x + 5)}" y="${inTenths(y + 11)}" font-size="10.5" font-weight="600">${bar.ending.join(", ")}.</text>`,
					);
				if (ends1 && bar.close) draw.push(staffBox(end - 4, y, 1, 10));
			}
			for (const group of one.groups) draw.push(staffBeams(group));
			for (const each of one.tuplets) {
				const [from, to] = [each[0], each.at(-1)];
				const middle = (from.x + to.x) / 2 + (each.down ? -6 : 6);
				const joined = from.group && from.group === to.group && from.group[0] === from && from.group.at(-1) === to;
				draw.push(
					`<text x="${inTenths(middle)}" y="${inTenths(each.y)}" text-anchor="middle" font-size="10.5" font-style="italic" font-weight="700">${each[0].tup[0]}</text>`,
				);
				if (!joined && each.length > 1) {
					const y = each.y - 4;
					const hook = each.down ? -4 : 4;
					draw.push(
						`<path class="ln" d="M${inTenths(from.x - 6)},${inTenths(y + hook)}V${inTenths(y)}H${inTenths(middle - 6)}M${inTenths(middle + 6)},${inTenths(y)}H${inTenths(to.x + 7)}V${inTenths(y + hook)}"/>`,
					);
				}
			}
			for (const part of one.parts) {
				const seen = placed[part.id];
				if (!seen) placed[part.id] = { x: part.x, end: part.end, line: lineIndex, y: part.y ?? 20 };

				draw.push(staffPart(part, tabY, nameY, peak, bottom, !print));
			}
		}
		// Ties run to the next head, or to the end of the line.
		const heads = row.flatMap((one) => one.parts);
		heads.forEach((part, k) => {
			if (!part.tie) return;
			const next = heads[k + 1];
			const over = isTieOver(part);
			const [from, to] = [part.x + 6, next ? next.x - 6 : right + 2];
			const y = part.y + (over ? -6 : 6);
			const bulge = (over ? -1 : 1) * Math.min(9, 4 + (to - from) * 0.09);
			draw.push(
				`<path d="M${inTenths(from)},${inTenths(y)}Q${inTenths((from + to) / 2)},${inTenths(y + bulge * 1.5)} ${inTenths(to)},${inTenths(y)}Q${inTenths((from + to) / 2)},${inTenths(y + bulge)} ${inTenths(from)},${inTenths(y)}z"/>`,
			);
		});
		const [head1] = row[0].parts;
		const before = bars[first - 1]?.parts.at(-1);
		if (before?.tie && head1 && !head1.rest) {
			const over = isTieOver(before);
			const y = head1.y + (over ? -6 : 6);
			const from = head1.x - 22;
			draw.push(
				`<path d="M${inTenths(from)},${inTenths(y)}q8,${over ? -7 : 7} 16,0q-8,${over ? -4.5 : 4.5} -16,0z"/>`,
			);
		}
		if (lineIndex) draw.push(`<text class="nr" x="${margin}" y="-13" font-size="9.5">${first + 1}</text>`);
		out.push(`<g transform="translate(0 ${inTenths(staffTop)})">${under.join("")}${draw.join("")}</g>`);
		lines.push({
			top,
			bottom: staffTop + bottom,
			staff: staffTop,
			left: margin + prefix,
			right,
			bars: row.map((one) => ({ bar: one.i, x: one.x, width: one.width })),
		});
		top = staffTop + bottom + (print ? 26 : 16);
	});
	const height = Math.ceil(top + (print ? 20 : -8));
	const style = `.sl{opacity:.45}.hb,.ht{fill:none}.ln{fill:none;stroke:currentColor;stroke-width:1}.sm{font:700 27px 'Bodoni 72',Didot,'Times New Roman',serif}.tx{font:700 13px Helvetica,Arial,'Hiragino Sans',sans-serif}.nx{font:500 11px 'Hiragino Sans',system-ui,sans-serif;opacity:.75}`;
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${inTenths(width)} ${height}" ${print ? `width="${width}" height="${height}" color="#000" font-family="'Hiragino Sans',Helvetica,Arial,sans-serif" ` : ""}fill="currentColor"><style>${print ? style : ""}</style>${print ? '<rect width="100%" height="100%" fill="#fff"/>' : ""}${out.join("")}</svg>`;
	return { svg, height, width, notes: placed, lines };
}

/** The shortest written length in a run of a tuplet, as it is played. */
const smallestUnit = (run) => Math.min(...run.map((part) => part.len)) * (run[0].tup[0] / run[0].tup[1]);

function staffBeams(group) {
	const down = group[0].down;
	const side = down ? -5.6 : 5.6;
	const thick = 4.6;
	const parts = [];
	const beam = (x1, y1, x2, y2, level) => {
		const y = (down ? -1 : 1) * level * 7;
		const low = (down ? -1 : 1) * thick;
		parts.push(
			`<path d="M${inTenths(x1)},${inTenths(y1 + y)}L${inTenths(x2)},${inTenths(y2 + y)}V${inTenths(y2 + y + low)}L${inTenths(x1)},${inTenths(y1 + y + low)}z"/>`,
		);
	};
	const [first, last] = [group[0], group.at(-1)];
	const slope = (last.stem - first.stem) / (last.x - first.x || 1);
	beam(first.x + side - 0.6, first.stem, last.x + side + 0.6, last.stem, 0);
	for (let level = 1; level <= 4; level++) {
		let from = null;
		group.forEach((part, k) => {
			const has = part.type >= 3 + level;
			if (has && from == null) from = k;
			const ends = from != null && (!has || k === group.length - 1);
			if (!ends) return;
			const to = has ? k : k - 1;
			if (to > from)
				beam(group[from].x + side - 0.6, group[from].stem, group[to].x + side + 0.6, group[to].stem, level);
			else {
				// A single short note has a stub, towards the note it belongs with.
				const own = group[from];
				const toLeft = from === group.length - 1 || (from > 0 && Math.round(own.at / own.len) % 2 === 1);
				const x = own.x + side;
				const reach = toLeft ? -8 : 8;
				beam(
					Math.min(x, x + reach),
					own.stem + (toLeft ? slope * reach : 0),
					Math.max(x, x + reach),
					own.stem + (toLeft ? 0 : slope * reach),
					level,
				);
			}
			from = null;
		});
	}
	return parts.join("");
}

function staffPart(part, tabY, nameY, peak, bottom, judged) {
	const { x, y } = part;
	const bits = [];
	if (part.rest) {
		const at = part.type;
		if (at === 0) bits.push(staffBox(x - 6, 10, 12, 5));
		else if (at === 1) bits.push(staffBox(x - 6, 15, 12, 5));
		else if (at === 2) bits.push(glyph("rest4", x - 5, 20));
		else {
			const count = Math.min(3, at - 2);
			for (let k = 0; k < count; k++)
				bits.push(glyph("hook", x - 5 - k * 2.6 + (count - 1) * 1.3, 20 + (count === 1 ? 0 : -5 + k * 10)));
			const start = count === 1 ? 20 : 15;
			const lean = (count - 1) * 2.6;
			bits.push(
				`<path d="M${inTenths(x + 4.2 + lean / 2)},${start - 7.2}h1.4L${inTenths(x + 0.8 - lean / 2)},${start + 9.6 + (count - 1) * 10}h-1.5z"/>`,
			);
		}
		for (let k = 0; k < part.dots; k++) bits.push(`<circle cx="${inTenths(x + 10 + k * 5)}" cy="15" r="1.8"/>`);
		return `<g class="hr">${bits.join("")}</g>`;
	}
	for (let line = 50; line <= y; line += 10) bits.push(staffBox(x - 10, line - 0.45, 20, 0.9, ' class="lg"'));
	for (let line = -10; line >= y; line -= 10) bits.push(staffBox(x - 10, line - 0.45, 20, 0.9, ' class="lg"'));
	for (const [name, off] of part.accidental ?? []) bits.push(glyph(name, x + off, y));
	if (part.type === 0) bits.push(glyph("whole", x, y));
	else if (part.type === 1) bits.push(glyph("half", x, y, " rotate(-24)"));
	else
		bits.push(
			`<ellipse cx="${inTenths(x)}" cy="${inTenths(y)}" rx="6.3" ry="4.5" transform="rotate(-22 ${inTenths(x)} ${inTenths(y)})"/>`,
		);
	if (part.type > 0) {
		const stemX = part.down ? x - 6.2 : x + 5;
		bits.push(staffBox(stemX, Math.min(part.stem, y), 1.2, Math.abs(part.stem - y)));
		if (part.type >= 3 && !part.group) {
			const count = part.type - 2;
			for (let k = 0; k < count; k++)
				bits.push(
					glyph(
						count > 1 ? "flags" : "flag",
						stemX + 0.6,
						part.stem + (part.down ? -1 : 1) * k * 7.5,
						part.down ? " scale(1 -1)" : "",
					),
				);
		}
	}
	const dotY = y % 10 === 0 ? y - 5 : y;
	for (let k = 0; k < part.dots; k++)
		bits.push(`<circle cx="${inTenths(x + 11 + k * 5)}" cy="${inTenths(dotY)}" r="1.8"/>`);
	if (part.label)
		bits.push(
			`<text class="tx" x="${inTenths(x)}" y="${inTenths(tabY)}" text-anchor="middle">${xmlText(part.label)}</text>`,
		);
	if (part.name)
		bits.push(
			`<text class="nx" x="${inTenths(x)}" y="${inTenths(nameY)}" text-anchor="middle">${xmlText(part.name)}</text>`,
		);
	// Shown by the page once the note was judged: a cross for a missed one, a triangle for one nearly right.
	if (judged && part.first) {
		const at = `transform="translate(${inTenths(x)} ${inTenths(tabY - 16)})"`;
		bits.push(
			`<path class="mk mx" ${at} d="M-3.5,-3.5L3.5,3.5M3.5,-3.5L-3.5,3.5"/><path class="mk mt" ${at} d="M0,-3.5L4,3.2H-4z"/>`,
		);
	}
	// Around the note and its tab, but never over the next one.
	const half = Math.max(15, tabWidth(part.label) / 2 + 5);
	const left = x - half - part.before;
	const touch = `<rect class="ht" x="${inTenths(left)}" y="${inTenths(peak)}" width="${inTenths(Math.max(18, Math.min(x + half, part.end + 2) - left))}" height="${inTenths(bottom - peak)}" rx="4"/>`;
	return `<g class="hn" data-n="${part.id}">${touch}${bits.join("")}</g>`;
}

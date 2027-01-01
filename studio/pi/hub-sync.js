// Reports the page's state to the plugin's server and runs the actions asked of it.

const PAGE_ID = createId();
let finishedAsks = [];
let lastReport = "";
let syncFails = 0;
const isSoundPlaying = () => deckA.playing || deckB.playing || daw.playing || mcState.on;

async function syncHub(wait) {
	const report = JSON.stringify(studioReport());
	const done = finishedAsks.splice(0);
	lastReport = report;
	let asks;
	try {
		asks = await pi.desk("airSync", {
			page: PAGE_ID,
			playing: !!isSoundPlaying(),
			shown: !document.hidden,
			report,
			done,
			wait,
		});
	} catch (error) {
		finishedAsks.unshift(...done);
		throw error;
	}
	for (const ask of asks || []) answerAsk(ask);
}

async function answerAsk({ id, action, args }) {
	try {
		if (!Object.hasOwn(REMOTE_ACTIONS, action)) throw new Error(`no action "${action}"`);
		const answer = await REMOTE_ACTIONS[action](JSON.parse(args));
		finishedAsks.push({ id, ok: true, value: JSON.stringify(answer ?? null) });
	} catch (error) {
		finishedAsks.push({ id, ok: false, value: String(error.message || error).slice(0, 1000) });
	}
	syncHub(false).catch(() => {});
}

async function runHubLoop() {
	if (!pi.desk) return;
	for (;;) {
		const startedAt = performance.now();
		try {
			await syncHub(true);
			syncFails = 0;
		} catch {
			syncFails++;
		}
		await new Promise((resolve) =>
			setTimeout(
				resolve,
				syncFails ? Math.min(60_000, 2000 * 2 ** syncFails) : Math.max(30, 1000 - (performance.now() - startedAt)),
			),
		);
	}
}

setInterval(() => {
	if (pi.desk && !syncFails && booted && JSON.stringify(studioReport()) !== lastReport) syncHub(false).catch(() => {});
}, 1500);

// Adapts the page to where it runs: within the plugin's view or the page that stands for it without Pi
// (`standalone/page.ts`), as an HTML widget, or alone in a test. Everything else talks only to `pi`: `state` ({ value, watch,
// change }) and, within one of the first two, files, saving, the microphone and the Mac.

const LANG = "ja";
const LOCALE = "ja-JP"; // The build also writes this page in English (`i18n/en.json`).
/** The studio runs by itself, without Pi around it (`standalone/`): which app the Mac lets listen. */
const ALONE = window.STUDIO_ALONE !== undefined;
const HOST_APP = ALONE ? "101 Studio" : "Pi Roam";
const IS_APP = ALONE && window.STUDIO_ALONE !== "browser";
/** What the Mac asks about the microphone: the page listens by the browser, the program for records by the terminal. */
const LISTENING_APP = window.STUDIO_ALONE === "browser" ? "ブラウザとターミナル" : HOST_APP;

if (!window.pi)
	window.pi = (() => {
		const plug = parent !== window;
		const CHANNEL = "hotmilk.dj";
		const watchers = [];
		const waits = new Map();
		let base = {};
		let rev = -1;
		let out = [];
		let value = {};
		let ids = 0;
		let opened;
		let hear = null;
		let does = null;
		let opens = null;
		const ready = new Promise((resolve) => (opened = resolve));
		const show = () => {
			let next = base;
			if (out.length) {
				next = { ...base };
				for (const pending of out)
					for (const { key, json } of pending.ops)
						if (json === undefined) delete next[key];
						else next[key] = JSON.parse(json);
			}
			value = next;
			for (const watcher of watchers)
				try {
					watcher(value);
				} catch (error) {
					console.error(error);
				}
		};
		const tell = (message, moved) => parent.postMessage({ ...message, channel: CHANNEL }, "*", moved);
		const ask = (message) =>
			new Promise((ok, no) => {
				const id = ++ids;
				waits.set(id, { ok, no });
				tell({ ...message, id });
			});
		if (plug) {
			addEventListener("message", (event) => {
				const message = event.data;
				if (event.source !== parent || message?.channel !== CHANNEL) return;
				if (message.kind === "project" && message.revision >= rev) {
					rev = message.revision;
					base = JSON.parse(message.text);
					out = out.filter((change) => !(change.rev <= rev));
					opened();
					show();
				}
				if (message.kind === "mic") hear?.(message.data, message.rate);
				if (message.kind === "do") does?.(message.action);
				if (message.kind === "open") opens?.(message.files);
				if (message.kind === "answer") {
					const waiter = waits.get(message.id);
					waits.delete(message.id);
					message.ok ? waiter?.ok(message.value) : waiter?.no(new Error(message.error));
				}
			});
			tell({ kind: "ready" });
		} else opened();
		const change = async (edit) => {
			const draft = structuredClone(value);
			edit(draft);
			const ops = [];
			for (const key of new Set([...Object.keys(value), ...Object.keys(draft)])) {
				const json = draft[key] === undefined ? undefined : JSON.stringify(draft[key]);
				if (json !== (value[key] === undefined ? undefined : JSON.stringify(value[key])))
					ops.push(json === undefined ? { key: key } : { key: key, json: json });
			}
			if (!ops.length) return;
			const pending = { ops, rev: Infinity };
			out.push(pending);
			show();
			if (!plug) {
				base = value;
				out = [];
				return;
			}
			try {
				pending.rev = await ask({ kind: "change", ops });
				if (pending.rev <= rev) {
					out = out.filter((x) => x !== pending);
					show();
				}
			} catch (error) {
				out = out.filter((x) => x !== pending);
				show();
				throw error;
			}
		};
		return {
			ready,
			state: {
				get value() {
					return value;
				},
				watch(watcher) {
					watchers.push(watcher);
					watcher(value);
				},
				change,
			},
			...(plug
				? {
						files: {
							list: () => ask({ kind: "files" }),
							put: (file, blob) => ask({ kind: "put", file, blob }),
							get: (file) => ask({ kind: "get", file }),
							remove: (file) => ask({ kind: "remove", file }),
						},
						save: (name, blob) => ask({ kind: "save", name, blob }),
						handOver: (text) => ask({ kind: "ask", text }),
						awake: (on) => ask({ kind: "awake", on }),
						now: (now, recording = false) => tell({ kind: "now", now, recording }),
						onDo: (watcher) => {
							does = watcher;
						},
						/** Files opened with the Mac app: in the Finder, on its icon in the Dock, or by its menu. */
						onOpen: (watcher) => {
							opens = watcher;
						},
						mic: (on, from = {}) => ask({ kind: "mic", on, ...from }),
						onMic: (watcher) => {
							hear = watcher;
						},
						music: {
							list: (path) => ask({ kind: "music-list", path }),
							read: (path) => ask({ kind: "music-read", path }),
							/** The folders outside Music that were chosen on the Mac: [{id, name, path, here}]. */
							given: () => ask({ kind: "folders" }),
							/** Has the Mac ask for one: "open", then "wait" for as long as it answers {state: "open"}; "stop". */
							choose: (step) => ask({ kind: "folder-choose", ask: step }),
							takeBack: (folder) => ask({ kind: "folder-back", folder }),
						},
						desk: (name, args = {}) => ask({ kind: "desk", name, args }),
						deskTake: (up, blob, at = 0) => ask({ kind: "desk-take", up, blob, at }),
						cast: (blob) => ask({ kind: "cast", blob }),
					}
				: {}),
		};
	})();

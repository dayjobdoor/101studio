// The saved project: flat keys in `pi.state`, with undo and redo.
// The keys are listed in `keys.js`. A clip's or a pad's `src` is one of {t:"hit",k}, {t:"part",track,part,duck},
// {t:"notes",sound,bars,notes:[[step,len,midi]]}, {t:"slice",track,a,b}, {t:"file",id}, {t:"seq",bars,swing,pads,steps},
// {t:"takes"} a recording of several passes and {t:"sing"} a melody that is sung.

let project = {};
const undoStack = [];
const redoStack = [];
const deepCopy = (value) => (value == null ? null : JSON.parse(JSON.stringify(value)));
const createId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
let pendingSaves = 0;
/** The last change on its way: true once it is saved, undefined when it was refused. */
let lastSaving = Promise.resolve(true);
/** How often this page changed the song in work. What another page changed is that page's to keep a version of. */
let songEdits = 0;
let savedNoteTimer = 0;

const reportSaveError = (error) => {
	showToast(
		error?.message && pi.files
			? `保存できませんでした。${error.message}`
			: "保存できませんでした。接続を確かめて、もう一度お試しください。",
		true,
	);
};

const showSaveStatus = (text) => {
	$("sv").textContent = text;
	clearTimeout(savedNoteTimer);
	if (text === "保存済み") savedNoteTimer = setTimeout(() => ($("sv").textContent = ""), 2500);
};

const previousValues = (changes) =>
	Object.fromEntries(Object.keys(changes).map((key) => [key, deepCopy(project[key])]));

const isSame = (before, after) =>
	Object.keys(after).every((key) => JSON.stringify(before[key]) === JSON.stringify(after[key] ?? null));

/** Which song is in work, by its id; one nothing was said of yet has none. */
const songInWorkId = () => project.proj?.id ?? "";

/**
 * What is known of a step: `order`, when it was made; `song`, the id of the song it changes (null when it changes none);
 * `name`, what it did, for whoever takes it back.
 */
const stepFacts = new WeakMap();
let stepsMade = 0;
const STEPS_KEPT = 160;
/** A step of another song waits until that one is in work again: undoing never leads from one song into another. */
const isStepHere = (step) => [null, songInWorkId()].includes(stepFacts.get(step).song);
/** Steps that could not be saved go back among the others by the order they were made in, whatever was undone meanwhile. */
const sortSteps = (stack) => {
	const newestLast = stack === undoStack ? 1 : -1;
	stack.sort((a, b) => newestLast * (stepFacts.get(a).order - stepFacts.get(b).order));
};

/** Takes the steps that can be redone here out of the stack, and answers them: a new step ends them. */
function dropRedoable() {
	const here = redoStack.filter(isStepHere);
	const elsewhere = redoStack.filter((step) => !here.includes(step));
	redoStack.splice(0, redoStack.length, ...elsewhere);
	return here;
}

/** Steps of a song that is known by another id now. */
function moveSteps(from, to) {
	for (const step of [...undoStack, ...redoStack]) {
		const facts = stepFacts.get(step);
		if (facts.song === from) facts.song = to;
	}
}

/** `keep`: whether undo takes this back; `name`: what the step is called, where its keys alone would not tell. */
function commit(changes, keep = true, name = "") {
	changes = withoutOldLoudness(changes);
	const before = previousValues(changes);
	const isChange = !isSame(before, changes);
	const isStep = keep && isChange;
	const isOfSong = Object.keys(changes).some((key) => SONG_KEYS.test(key));
	if (isChange && isOfSong) songEdits++;
	const redoable = isStep ? dropRedoable() : [];
	if (isStep) {
		undoStack.push(before);
		stepFacts.set(before, {
			order: ++stepsMade,
			song: isOfSong && !("proj" in changes) ? songInWorkId() : null,
			name: name || stepName(before, changes),
		});
		if (undoStack.length > STEPS_KEPT) undoStack.shift();
		tellUndo();
	}
	const firstId = !songInWorkId() && !isOfSong && changes.proj?.id;
	pendingSaves++;
	const slow = setTimeout(() => showSaveStatus("保存中…"), 400);
	const saving = pi.state.change((draft) => {
		for (const key in changes)
			if (changes[key] === null) delete draft[key];
			else draft[key] = deepCopy(changes[key]);
	});
	// The song that had no id until now has one, from this moment on: what was done to it goes with it.
	if (firstId) moveSteps("", firstId);
	lastSaving = saving
		.then(
			() => {
				if (keep) showSaveStatus("保存済み");
				return true;
			},
			(error) => {
				// What was refused is no step to undo, and what could be redone before it still can, unless more was done since.
				if (isStep && undoStack.at(-1) === before && !redoStack.some(isStepHere)) {
					redoStack.push(...redoable);
					sortSteps(redoStack);
				}
				if (isStep && undoStack.includes(before)) undoStack.splice(undoStack.indexOf(before), 1);
				if (firstId) moveSteps(firstId, "");
				tellUndo();
				reportSaveError(error);
			},
		)
		.finally(() => {
			clearTimeout(slow);
			pendingSaves--;
			if (!pendingSaves && $("sv").textContent === "保存中…") showSaveStatus("保存済み");
		});
	return lastSaving;
}

/** For whoever is told how a change went (an agent): one that was not saved fails. The person has seen why. */
async function commitOrFail(changes, keep = true) {
	if (!(await commit(changes, keep))) throw new Error("the change was not saved");
}

function applyHistory(from, to, none, done) {
	const place = from.findLastIndex(isStepHere);
	if (place < 0) {
		showToast(none);
		return;
	}
	const [step] = from.splice(place, 1);
	const back = previousValues(step);
	const { name } = stepFacts.get(step);
	stepFacts.set(back, stepFacts.get(step));
	to.push(back);
	showToast(done(name));
	tellUndo();
	return commit(step, false).then((saved) => {
		const place = to.indexOf(back);
		if (saved || place < 0) return;
		to.splice(place, 1);
		from.push(step);
		sortSteps(from);
		tellUndo();
	});
}

const undoChange = () =>
	applyHistory(undoStack, redoStack, "これ以上は戻せません。", (name) => `元に戻しました: ${name}`);
const redoChange = () =>
	applyHistory(redoStack, undoStack, "やり直せる操作はありません。", (name) => `やり直しました: ${name}`);

/** What the next undo or redo would do, in the titles of their buttons. */
function tellUndo() {
	const name = (stack) => {
		const step = stack.findLast(isStepHere);
		return step ? ": " + stepFacts.get(step).name : "";
	};
	const undo = `元に戻す${name(undoStack)} (⌘Z)`;
	const redo = `やり直す${name(redoStack)} (⌘⇧Z)`;
	for (const button of document.querySelectorAll('[data-e="undo"]')) button.title = undo;
	for (const button of document.querySelectorAll('[data-e="redo"]')) button.title = redo;
}

const projectKeysMatching = (pattern) =>
	Object.fromEntries(Object.entries(project).filter(([key]) => pattern.test(key)));

const entriesOf = (prefix) =>
	Object.entries(project)
		.filter(([key, value]) => key.startsWith(prefix) && value && typeof value === "object")
		.map(([key, value]) => ({ ...value, id: key.slice(prefix.length) }));

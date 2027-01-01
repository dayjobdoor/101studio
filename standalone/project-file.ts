// The project on this Mac, for the studio without Pi: one file, replaced whole, so that it is never found half written.
import { randomUUID } from "node:crypto";
import { copyFile, open, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { applyOps, EMPTY } from "../project.ts";
import { refusal } from "./words.ts";

type Project = typeof EMPTY;
type Op = Parameters<typeof applyOps>[1][number];

/** The project kept at `path`; an error without a code when what is there is no project. */
async function projectAt(path: string): Promise<Project> {
	const { revision, project } = JSON.parse(await readFile(path, "utf8")) as { revision: number; project: unknown };
	if (!Number.isInteger(revision) || typeof project !== "object" || project === null) throw new Error("no project");
	return { revision, text: JSON.stringify(project) };
}

export class ProjectFile {
	readonly #folder: string;
	readonly #me = randomUUID();
	readonly #watchers = new Set<(project: Project) => void>();
	#project: Project = EMPTY;
	/** What happened to the project when it was opened, for the person: it was unreadable, and what is here instead. */
	trouble: "earlier" | "empty" | undefined;
	#last: Promise<unknown> = Promise.resolve();
	private constructor(folder: string) {
		this.#folder = folder;
	}
	/**
	 * Reads the project in `folder`. One that can't be read is put aside under another name, not written over, and the copy
	 * made at the last good start takes its place.
	 */
	static async in(folder: string): Promise<ProjectFile> {
		const file = new ProjectFile(folder);
		const [path, copy] = [join(folder, "project.json"), join(folder, "project.json.bak")];
		try {
			file.#project = await projectAt(path);
			await copyFile(path, copy);
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === "ENOENT") return file;
			if ((error as NodeJS.ErrnoException).code !== undefined) throw error;
			await rename(path, join(folder, `project broken ${new Date().toISOString().replaceAll(":", "-")}.json`));
			const earlier = await projectAt(copy).catch(() => undefined);
			// At once, not with the first change: a start after a quit without one would find no project and begin empty.
			if (earlier !== undefined) await copyFile(copy, path);
			file.#project = earlier ?? EMPTY;
			file.trouble = earlier === undefined ? "empty" : "earlier";
			console.error(`101 Studio: the project could not be read and was put aside in ${folder}`);
		}
		return file;
	}
	/** Takes the folder. Another studio that still has it (one that hung, say) saves nothing from then on. */
	async own(): Promise<void> {
		await writeFile(join(this.#folder, "owner"), this.#me, { mode: 0o600 });
	}
	get now(): Project {
		return this.#project;
	}
	/** Applies `ops`, all or none, one change after the other; answers its revision once it is on the disk. */
	change(ops: readonly Op[]): Promise<number> {
		const done = this.#last.then(async () => {
			const next = applyOps(this.#project, ops as Op[]);
			await this.#write(next);
			this.#project = next;
			for (const watcher of this.#watchers) watcher(next);
			return next.revision;
		});
		this.#last = done.catch(() => {});
		return done;
	}
	watch(watcher: (project: Project) => void): () => void {
		this.#watchers.add(watcher);
		return () => void this.#watchers.delete(watcher);
	}
	/** Waits until everything asked for so far is written. */
	async settled(): Promise<void> {
		await this.#last;
	}
	async #write({ revision, text }: Project): Promise<void> {
		const path = join(this.#folder, "project.json");
		if ((await readFile(join(this.#folder, "owner"), "utf8").catch(() => "")) !== this.#me)
			throw refusal("another 101 Studio has opened this project: this one can't save any more", "aloneOwned");
		const file = await open(`${path}.new`, "w", 0o600);
		try {
			await file.writeFile(`{"revision":${revision},"project":${text}}`);
			await file.sync();
		} finally {
			await file.close();
		}
		await rename(`${path}.new`, path);
	}
}

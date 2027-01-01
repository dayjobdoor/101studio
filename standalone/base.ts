// What the studio uses of Pi Roam, for when it runs without it: the shapes values are checked against, the kind that names the
// methods, and errors in the reader's language. `start.mjs` and the page's import map put this file in the place of
// `@earendil-works/pi-roam/v1`; it answers as that does, but knows nothing of people, roles and things.

type Check = (value: unknown, at: string) => string | undefined;
/** A shape: tells what is wrong with a value, and where. */
export type Shape = { readonly check: Check };

const named = (value: unknown) =>
	value === null ? "null" : Array.isArray(value) ? "array" : Number.isNaN(value) ? "NaN" : typeof value;
const shape = (check: Check): Shape => ({ check });
const wrong = (at: string, expected: string, value: unknown) =>
	`${at || "/"}: expected ${expected}, got ${named(value)}`;

export const bool = (): Shape =>
	shape((value, at) => (typeof value === "boolean" ? undefined : wrong(at, "boolean", value)));
/** Characters as Pi counts them: an emoji or a rare kanji is one, though JavaScript's `length` says two. */
function charactersOf(text: string): number {
	let count = 0;
	for (const _ of text) count++;
	return count;
}
export const str = ({ min = 0, max = Number.POSITIVE_INFINITY }: { min?: number; max?: number } = {}): Shape =>
	shape((value, at) => {
		if (typeof value !== "string") return wrong(at, "string", value);
		// Never more than `length`: a text that fits by that is not counted, long as it may be.
		if (value.length > max && charactersOf(value) > max) return `${at}: expected at most ${max} characters`;
		return charactersOf(value.slice(0, 2 * min)) < min ? `${at}: expected at least ${min} characters` : undefined;
	});
const numberIn = (name: string, fits: (value: number) => boolean, { min = -Infinity, max = Infinity } = {}): Shape =>
	shape((value, at) => {
		if (typeof value !== "number" || !fits(value)) return wrong(at, name, value);
		return value < min || value > max ? `${at}: expected a number from ${min} to ${max}` : undefined;
	});
export const num = (range?: { min?: number; max?: number }): Shape => numberIn("number", Number.isFinite, range);
export const int = (range?: { min?: number; max?: number }): Shape => numberIn("integer", Number.isInteger, range);
export const oneOf = (...words: readonly unknown[]): Shape =>
	shape((value, at) =>
		words.includes(value)
			? undefined
			: `${at}: expected one of ${words.map((word) => JSON.stringify(word)).join(", ")}`,
	);
export const opt = (inner: Shape): Shape =>
	shape((value, at) => (value === undefined ? undefined : inner.check(value, at)));
export const arr = (
	inner: Shape,
	{ min = 0, max = Number.POSITIVE_INFINITY }: { min?: number; max?: number } = {},
): Shape =>
	shape((value, at) => {
		if (!Array.isArray(value)) return wrong(at, "array", value);
		if (value.length < min) return `${at}: expected at least ${min} items`;
		if (value.length > max) return `${at}: expected at most ${max} items`;
		for (const [i, one] of value.entries()) {
			const problem = inner.check(one, `${at}/${i}`);
			if (problem !== undefined) return problem;
		}
		return undefined;
	});
export const obj = (fields: Readonly<Record<string, Shape>>): Shape =>
	shape((value, at) => {
		if (typeof value !== "object" || value === null || Array.isArray(value)) return wrong(at, "object", value);
		const given = value as Record<string, unknown>;
		for (const key of Object.keys(given)) if (!Object.hasOwn(fields, key)) return `${at}/${key}: unknown field`;
		for (const [key, field] of Object.entries(fields)) {
			const problem = field.check(given[key], `${at}/${key}`);
			if (problem !== undefined) return problem;
		}
		return undefined;
	});

/** What is wrong with `value`; `undefined` when it has the shape. */
export const checkValue = (wanted: Shape, value: unknown): string | undefined => wanted.check(value, "");

/** A text of `messages.ts` with what is filled in, to be put into a language later. */
export type Told = { readonly key: string; readonly params: readonly unknown[] };
export type StudioError = Error & { told?: Told };
/** An error whose words for the person may be a text of `messages.ts`. */
export function invalid(_reason: string, message: string, { message: told }: { message?: Told } = {}): StudioError {
	return Object.assign(new Error(message), told === undefined ? {} : { told });
}

export type Method = { readonly input: Shape; readonly output: Shape };
export const method = (input: Shape, output: Shape): Method => ({ input, output });
/** Roles mean nothing here: whoever may open the studio on this Mac is its owner. */
export const [viewer, participant, admin] = ["viewer", "participant", "admin"];

type Evolving = {
	addMethod(name: string, input: Shape, output: Shape): Evolving;
	/** Another answer for a method there is. */
	result(name: string, output: Shape): Evolving;
	addTick(): Evolving;
	changeTick(): Evolving;
};
export type Kind = {
	/** Every method of every version, by its name. */
	readonly methods: ReadonlyMap<string, Method>;
	evolve(change: (step: Evolving) => unknown): Kind;
};
function kindOf(methods: ReadonlyMap<string, Method>): Kind {
	return {
		methods,
		evolve(change) {
			const all = new Map(methods);
			const step: Evolving = {
				addMethod(name, input, output) {
					all.set(name, { input, output });
					return step;
				},
				result(name, output) {
					const before = all.get(name);
					if (before === undefined) throw new Error(`no method ${name}`);
					all.set(name, { ...before, output });
					return step;
				},
				addTick: () => step,
				changeTick: () => step,
			};
			change(step);
			return kindOf(all);
		},
	};
}

type Texts = Readonly<Record<string, string | ((...params: never[]) => string)>>;
/** The studio as Pi's plugins are named; here only its texts, its methods and the paths of its page matter. */
export const plugin = (name: string) => ({
	name,
	view: (view: string) => `${name}.${view}`,
	route: (path: string) => `/${path}`,
	thing: (_name: string, { methods }: { methods: Readonly<Record<string, Method>> }) =>
		kindOf(new Map(Object.entries(methods))),
	messages: <Languages extends Readonly<Record<"en" | "ja", Texts>>>(languages: Languages) => ({
		message: (key: string, ...params: unknown[]): Told => ({ key, params }),
		/** The text of `told` in a language. */
		read: ({ key, params }: Told, language: "en" | "ja"): string => {
			const text = languages[language][key];
			return typeof text === "function" ? text(...(params as never[])) : (text ?? key);
		},
	}),
});

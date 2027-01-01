// The studio's tools in the form Pi's sessions take them: their fields as a schema, their answers as text and as data.
import {
	arr,
	bool,
	type Context,
	int,
	type JsonValue,
	num,
	obj,
	oneOf,
	opt,
	str,
	unknown,
} from "@earendil-works/pi-roam/v1";
import type * as Harness from "@earendil-works/pi-roam/v1/worker/harness";
import type { Field, Spec } from "./tool-list.ts";

function schemaOf({ type, enum: words, minimum: min, maximum: max }: Field) {
	const range = { ...(min === undefined ? {} : { min }), ...(max === undefined ? {} : { max }) };
	if (type === "string")
		return words === undefined ? str({ max: 20_000 }) : oneOf(...(words as [string, ...string[]]));
	if (type === "integer") return int(range);
	if (type === "number") return num(range);
	if (type === "boolean") return bool();
	return type === "array" ? arr(str({ max: 20_000 }), { max: 500 }) : unknown();
}

/** Runs the studio's tool `name` for a session's agent and answers its value. */
export type RunTool = (tool: { name: string; args: string; page: number }, context: Context) => Promise<JsonValue>;

/** A tool of the studio as Pi's sessions have it. */
export function kindTool({ name, description, fields, reads, page }: Spec, run: RunTool): Harness.KindTool {
	const parameters = Object.fromEntries(
		Object.entries(fields).map(([key, field]) => [key, field.optional ? opt(schemaOf(field)) : schemaOf(field)]),
	);
	const notes = Object.entries(fields).flatMap(([key, field]) =>
		field.description ? [`\`${key}\`: ${field.description}.`] : [],
	);
	return {
		// Pi requires kebab-case verbs; scripts see them with underscores.
		name: name.replaceAll("_", "-"),
		description: [description, ...notes].join(" "),
		parameters: obj(parameters),
		structuredOutputSchema: unknown(),
		...(reads ? { replay: "safe" as const } : {}),
		execute: async (args: object, _api: unknown, context: Context) => {
			const value = await run({ name, args: JSON.stringify(args), page: page ?? 60_000 }, context);
			return { output: [{ type: "text", text: JSON.stringify(value) }], structuredOutput: value };
		},
	} as Harness.KindTool;
}

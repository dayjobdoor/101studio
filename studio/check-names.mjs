// The page's scripts share one scope, which a per-file linter cannot see. This checks them together: every name is defined
// once, nothing refers to a name that does not exist, and no top-level name is left unused.
import { readFileSync } from "node:fs";
import { parse } from "acorn";
import { asScript, CORE, PAGE, SHARED } from "./parts.mjs";

const BROWSER = new Set(
	`AudioBuffer AudioContext HTMLInputElement IntersectionObserver MediaRecorder MediaStream MutationObserver OfflineAudioContext ResizeObserver VideoEncoder
	VideoFrame Worker addEventListener cancelAnimationFrame createImageBitmap devicePixelRatio document innerHeight innerWidth
	matchMedia parent pi requestAnimationFrame window arguments`.split(/\s+/),
);
/** What Node defines and a browser does not: the check runs in Node, and must not take these for granted. */
const NODE_ONLY = new Set([
	"process",
	"Buffer",
	"global",
	"require",
	"module",
	"exports",
	"setImmediate",
	"clearImmediate",
]);
/** Used only within the worker's source text (`audio/worker.js`). */
const IN_TEXT = new Set(["transferablesOf"]);

const boundBy = (pattern) => {
	switch (pattern?.type) {
		case "Identifier":
			return [pattern.name];
		case "ObjectPattern":
			return pattern.properties.flatMap((property) => boundBy(property.value ?? property.argument));
		case "ArrayPattern":
			return pattern.elements.flatMap(boundBy);
		case "AssignmentPattern":
			return boundBy(pattern.left);
		case "RestElement":
			return boundBy(pattern.argument);
		default:
			return [];
	}
};
const declaredIn = (statements) =>
	statements.flatMap((statement) => {
		if (statement?.type === "VariableDeclaration") return statement.declarations.flatMap(({ id }) => boundBy(id));
		return /^(Function|Class)Declaration$/.test(statement?.type) ? [statement.id.name] : [];
	});

function isScoped(scopes, name) {
	for (let i = scopes.length - 1; i >= 0; i--) if (scopes[i].has(name)) return true;
	return false;
}

/** Calls `found` with every name `node` uses that no scope within it declares. */
function freeNames(node, scopes, found) {
	if (node === null || typeof node !== "object") return;
	if (Array.isArray(node)) {
		for (let i = 0; i < node.length; i++) freeNames(node[i], scopes, found);
		return;
	}
	const pushScope = (names) => {
		if (names.length === 0) return false;
		scopes.push(new Set(names));
		return true;
	};
	switch (node.type) {
		case "Identifier":
			if (!isScoped(scopes, node.name)) found(node.name);
			return;
		case "MemberExpression":
			freeNames(node.object, scopes, found);
			if (node.computed) freeNames(node.property, scopes, found);
			return;
		case "Property":
		case "MethodDefinition":
		case "PropertyDefinition":
			if (node.computed) freeNames(node.key, scopes, found);
			freeNames(node.value, scopes, found);
			return;
		case "FunctionDeclaration":
		case "FunctionExpression":
		case "ArrowFunctionExpression": {
			const pushed = pushScope([...node.params.flatMap(boundBy), ...(node.id ? [node.id.name] : [])]);
			freeNames(node.params, scopes, found);
			freeNames(node.body, scopes, found);
			if (pushed) scopes.pop();
			return;
		}
		case "BlockStatement": {
			const pushed = pushScope(declaredIn(node.body));
			freeNames(node.body, scopes, found);
			if (pushed) scopes.pop();
			return;
		}
		case "SwitchStatement": {
			freeNames(node.discriminant, scopes, found);
			const pushed = pushScope(node.cases.flatMap(({ consequent }) => declaredIn(consequent)));
			freeNames(node.cases, scopes, found);
			if (pushed) scopes.pop();
			return;
		}
		case "ForStatement": {
			const pushed = pushScope(declaredIn([node.init]));
			freeNames(node.init, scopes, found);
			freeNames(node.test, scopes, found);
			freeNames(node.update, scopes, found);
			freeNames(node.body, scopes, found);
			if (pushed) scopes.pop();
			return;
		}
		case "ForInStatement":
		case "ForOfStatement": {
			const pushed = pushScope(declaredIn([node.left]));
			freeNames(node.left, scopes, found);
			freeNames(node.right, scopes, found);
			freeNames(node.body, scopes, found);
			if (pushed) scopes.pop();
			return;
		}
		case "CatchClause": {
			const pushed = pushScope(boundBy(node.param));
			freeNames(node.body, scopes, found);
			if (pushed) scopes.pop();
			return;
		}
		case "LabeledStatement":
			freeNames(node.body, scopes, found);
			return;
		case "BreakStatement":
		case "ContinueStatement":
			return;
		default:
			for (const key in node) {
				if (key === "type" || key === "start" || key === "end" || key === "loc" || key === "raw") continue;
				freeNames(node[key], scopes, found);
			}
	}
}

const problems = [];
const definedIn = new Map();
const usedIn = new Map();
for (const file of [...CORE, ...SHARED, ...PAGE]) {
	const source = readFileSync(new URL(file, import.meta.url), "utf8");
	const { body } = parse(SHARED.includes(file) ? asScript(source) : source, { ecmaVersion: "latest" });
	for (const name of declaredIn(body)) {
		if (definedIn.has(name)) problems.push(`${file}: "${name}" is already defined in ${definedIn.get(name)}`);
		definedIn.set(name, file);
	}
	for (const statement of body) {
		const own = new Set(declaredIn([statement]));
		freeNames(statement.type === "VariableDeclaration" ? statement.declarations : statement, [], (name) => {
			if (!own.has(name)) usedIn.set(name, usedIn.get(name) ?? file);
		});
	}
}
for (const [name, file] of usedIn)
	if (!definedIn.has(name) && !BROWSER.has(name) && (NODE_ONLY.has(name) || !(name in globalThis)))
		problems.push(`${file}: "${name}" is not defined anywhere`);
for (const [name, file] of definedIn)
	if (!usedIn.has(name) && !IN_TEXT.has(name)) problems.push(`${file}: "${name}" is never used`);
if (problems.length > 0) {
	console.error(problems.join("\n"));
	process.exitCode = 1;
}

// Where the studio's page is served and what it may do. It runs in a sandboxed frame with an opaque origin: no access to
// Pi's sign-in, storage or objects, and no network. It reaches the project, files and downloads only through `bridge.ts`.
import { djPlugin } from "../plugin.ts";

/** The paths of the studio's page, by the language it speaks. */
export const STUDIO_PATH = djPlugin.route("studio");
export const STUDIO_PATH_EN = djPlugin.route("studio-en");

/** What the page's sandbox allows: never `allow-same-origin`, which would give it the Pi's own origin. */
export const SANDBOX = "allow-scripts";

const CSP = [
	"default-src 'none'",
	"script-src 'unsafe-inline' blob:",
	"style-src 'unsafe-inline'",
	"img-src data: blob:",
	"media-src blob:",
	"worker-src blob:",
	"base-uri 'none'",
	"form-action 'none'",
	`sandbox ${SANDBOX}`,
].join("; ");

/** The headers of the studio's page, framed by the Pi's own page and by `framer` around it. */
export function frameHeaders(framer: string | undefined): Readonly<Record<string, string>> {
	return framer === undefined
		? { "Content-Security-Policy": `${CSP}; frame-ancestors 'self'`, "X-Frame-Options": "SAMEORIGIN" }
		: { "Content-Security-Policy": `${CSP}; frame-ancestors 'self' ${framer}` };
}

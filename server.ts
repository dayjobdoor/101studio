// The server facet: the stored project, the kind's methods, and the routes that serve the studio's page.
import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { Http, thingServer } from "@earendil-works/pi-roam/v1/server";
import { keepSocketOpen } from "./agents/socket.ts";
import { toolRun, toolWait } from "./agents/tools.ts";
import { Project, StudioKind } from "./contract.ts";
import { macMethods } from "./mac/methods.ts";
import { djPlugin } from "./plugin.ts";
import { applyOps, EMPTY } from "./project.ts";
import { STUDIO_HTML, STUDIO_HTML_EN } from "./studio.generated.ts";
import { frameHeaders, STUDIO_PATH, STUDIO_PATH_EN } from "./view/frame.ts";

/** A studio's project: empty until first changed. */
const ProjectValue = djPlugin.thingValue(StudioKind, "project", { version: 1, schema: Project, empty: EMPTY });

export default defineFacet((host) => {
	keepSocketOpen();
	thingServer(host, StudioKind, {
		values: [ProjectValue],
		implement: ({ thing, self }) => {
			const project = ProjectValue.at(self, thing);
			return {
				project: () => project.value,
				change: async ({ ops }, ctx) => {
					let revision = 0;
					await project.update((now) => {
						const next = applyOps(now, ops);
						revision = next.revision;
						return next;
					}, ctx);
					return revision;
				},
				...macMethods,
				toolRun: ({ name, args }) => toolRun(name, args),
				toolWait: ({ run }) => toolWait(run),
			};
		},
	});
	contribute(host, djPlugin.id("page"), (self) => {
		self.contribute(Http, {
			csp: { "frame-src": ["'self'"] },
			routes: {
				// Public: the same page for everyone, with no project and nothing of a person in it. The Mac app's page sends
				// no sign-in with a frame's request; the project comes from the view, by its own hold.
				[`GET ${STUDIO_PATH}`]: {
					public: true,
					handler: async (request) => ({
						kind: "html",
						body: STUDIO_HTML,
						headers: frameHeaders(request.framer),
					}),
				},
				[`GET ${STUDIO_PATH_EN}`]: {
					public: true,
					handler: async (request) => ({
						kind: "html",
						body: STUDIO_HTML_EN,
						headers: frameHeaders(request.framer),
					}),
				},
			},
		});
	});
});

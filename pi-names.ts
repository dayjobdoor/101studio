// Registries and tokens of Pi's own plugins, declared by name instead of imported. Pi's build rejects API files that it
// copies into plugins (`v1/web/chrome`, `v1/worker/harness`, ...) on Macs whose data folder is named "pi" on disk while Pi
// looks for "Pi". Registries are identified by name and version, so these are the same ones. The types are imported from
// Pi, and `agents/pi-session.test.ts` compares the names with the real ones.
import { obj, plugin, ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import type * as MentionNames from "@earendil-works/pi-roam/v1/mentions";
import type * as Files from "@earendil-works/pi-roam/v1/web/files";
import type * as Mentions from "@earendil-works/pi-roam/v1/web/mentions";
import type * as Transcript from "@earendil-works/pi-roam/v1/web/transcript";
import { StudioKind } from "./contract.ts";

export const MentionTypes: typeof Mentions.MentionTypes = plugin("pi.mentions").registry("types", { version: 1 });
export const ToolCards: typeof Transcript.ToolCards = plugin("pi.transcript").registry("tool-cards", { version: 1 });
export const ComposerParts: typeof Transcript.ComposerParts = plugin("pi.transcript").registry("composer-parts", {
	version: 1,
});
export const FileViewers: typeof Files.FileViewers = plugin("pi.files").registry("viewers", { version: 1 });

/** The mention type of `@101 Studio`, as Pi defines it for things. */
export const StudioMention = {
	name: StudioKind.name as string as MentionNames.MentionTypeName,
	subject: obj({ workspace: WorkspaceId, thing: ThingId }),
};

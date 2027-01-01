// `@earendil-works/chord/plugins` for when the studio runs without Pi: where a file of the studio lies.
import { fileURLToPath } from "node:url";

export const pluginFile = (path: string): string => fileURLToPath(new URL(`../${path}`, import.meta.url));

// Searches internet radio stations in the public directory radio-browser.info. Station names are untrusted text and are
// cleaned before use.
import { checkValue, obj, type Static, str } from "@earendil-works/pi-roam/v1";
import { plainText } from "./programs.ts";

export const Station = obj({
	name: str(),
	url: str(),
	country: str(),
	codec: str(),
	kbps: str(),
	tags: str(),
});
export type StationRow = Static<typeof Station>;

const LIST = "https://all.api.radio-browser.info/json/stations/search";
const words = (value: unknown, max: number) => (typeof value === "string" ? plainText(value).slice(0, max) : "");

/** Working stations for `query`, the most listened to first: by genre when any fits, else by name. */
export async function stations(query: string, limit = 24, fetcher: typeof fetch = fetch): Promise<StationRow[]> {
	const asked = plainText(query).toLowerCase();
	// An empty query would return the world's most popular stations.
	if (asked === "") throw new Error("a genre or a station's name is needed");
	for (const field of ["tag", "name"] as const) {
		const url = new URL(LIST);
		url.search = new URLSearchParams({
			[field]: asked,
			order: "clickcount",
			reverse: "true",
			hidebroken: "true",
			limit: String(limit),
		}).toString();
		const answer = await fetcher(url, {
			headers: { "User-Agent": "101studio" },
			signal: AbortSignal.timeout(12_000),
		});
		if (!answer.ok) throw new Error(`radio-browser.info answered ${answer.status}`);
		const rows: unknown = await answer.json();
		if (!Array.isArray(rows)) throw new Error("radio-browser.info sent an unexpected answer");
		const seen = new Set<string>();
		const found = (rows as Record<string, unknown>[]).flatMap((row) => {
			const at = words(row?.url_resolved, 1_000);
			if (row?.lastcheckok !== 1 || !/^https?:\/\//i.test(at) || seen.has(at)) return [];
			seen.add(at);
			const station = {
				name: words(row.name, 200),
				url: at,
				country: words(row.countrycode, 10),
				codec: words(row.codec, 20),
				kbps: typeof row.bitrate === "number" && row.bitrate > 0 ? String(row.bitrate) : "",
				tags: words(row.tags, 200),
			};
			return station.name === "" || checkValue(Station, station) !== undefined ? [] : [station];
		});
		if (found.length > 0) return found;
	}
	return [];
}

// The desks of `desks.ts` by name, one of each for the process: newer code closes the lines of the older before it opens its own.
import { focusriteDesk } from "./desk-focusrite.ts";
import { macDesk } from "./desk-mac.ts";
import { motuDesk } from "./desk-motu.ts";
import { uaDesk } from "./desk-ua.ts";
import type { Desk, DeskAsk, DeskName, DeskNow } from "./desks.ts";

const KEY = Symbol.for("hotmilk.dj.mixers");
const kept = globalThis as unknown as Record<symbol, Record<DeskName, Desk> | undefined>;
for (const desk of Object.values(kept[KEY] ?? {})) desk.close();
kept[KEY] = { mac: macDesk(), ua: uaDesk(), motu: motuDesk(), focusrite: focusriteDesk() };

export const syncMixer = (desk: DeskName, ask: DeskAsk): Promise<DeskNow> =>
	(kept[KEY] as Record<DeskName, Desk>)[desk].sync(ask);

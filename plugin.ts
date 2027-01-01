// The plugin's name, from which all its other names are made. It imports nothing of the plugin, so that every file can import
// it without a cycle.

import { plugin } from "@earendil-works/pi-roam/v1";

export const djPlugin = plugin("hotmilk.dj");

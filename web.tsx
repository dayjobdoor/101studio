// The web facet: the kind's title, icon and view, and the integration with the rest of Pi.
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { PluginTexts, thingPage } from "@earendil-works/pi-roam/v1/web";
import { StudioKind, StudioView } from "./contract.ts";
import { messages } from "./messages.ts";
import { djPlugin } from "./plugin.ts";
import { StudioIcon } from "./view/icons.tsx";
import { contributeToPi } from "./view/pi-integration.tsx";
import { StudioScreen } from "./view/studio-view.tsx";

const DESCRIPTION_JA =
	"DJ、作曲、サンプラー、歌と作詞、MC 付きのラジオ番組、映像を1つの画面でつなぐ音楽スタジオ。Pi が一緒に操作でき、ほかの作業をしている間も音楽は止まりません。";

export default defineFacet((_host, self) => {
	thingPage(self, StudioKind, {
		title: messages.message("kindTitle"),
		icon: StudioIcon,
		views: [
			{
				id: StudioView,
				title: messages.message("view"),
				area: "main",
				component: StudioScreen,
				// Keeps the frame's place while another tab covers it.
				keepMounted: true,
			},
		],
	});
	contributeToPi(self);
	self.contribute(PluginTexts, [{ locale: "ja", plugins: { [djPlugin.name]: { description: DESCRIPTION_JA } } }]);
	self.contribute(Translations, messages.translations);
});

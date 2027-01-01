// Makes `dist/101 Studio.app`: the window (`main.swift`), the studio's files and the Node.js that runs this script.
// It is signed for this Mac only: to hand it to others, sign it with a Developer ID and have Apple notarize it.
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const app = join(root, "dist/101 Studio.app");
// The app takes this Node.js along. Homebrew's is a small program that needs its libraries beside it, and would leave an app
// that ends as it starts: tried on its own, it says so now.
const alone = mkdtempSync(join(tmpdir(), "101-node-"));
cpSync(process.execPath, join(alone, "node"));
const { status } = spawnSync(join(alone, "node"), ["-e", "0"], { env: {} });
rmSync(alone, { recursive: true });
if (status !== 0) {
	console.error(
		`This Node.js (${process.execPath}) runs only where it is installed, as Homebrew's does, and can't go into an app.\nInstall the one from https://nodejs.org, or with mise, fnm or nvm, and run this again with it.`,
	);
	process.exit(1);
}
const [programs, resources] = [join(app, "Contents/MacOS"), join(app, "Contents/Resources")];
const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
rmSync(app, { recursive: true, force: true });
mkdirSync(programs, { recursive: true });
mkdirSync(resources, { recursive: true });

const inner = join(resources, "studio");
for (const name of readdirSync(root))
	if (
		/^(agents|assets|bin|mac|standalone|view|LICENSE|THIRD_PARTY_NOTICES\.md|package\.json)$|(?<!\.test|\.d)\.ts$/.test(
			name,
		)
	)
		cpSync(join(root, name), join(inner, name), {
			recursive: true,
			filter: (path) => !/\.test\.(m?ts|tsx|mjs)$|\/standalone\/(app|fake-pi\.mjs)$/.test(path),
		});
cpSync(process.execPath, join(resources, "node"));

const text = (key, value) => `<key>${key}</key><string>${value}</string>`;
writeFileSync(
	join(app, "Contents/Info.plist"),
	`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
${text("CFBundleIdentifier", "com.dayjobdoor.101studio")}
${text("CFBundleName", "101 Studio")}
${text("CFBundleExecutable", "101 Studio")}
${text("CFBundleIconFile", "icon")}
${text("CFBundlePackageType", "APPL")}
${text("CFBundleShortVersionString", version)}
${text("CFBundleVersion", version)}
${text("LSMinimumSystemVersion", "15.0")}
${text("LSApplicationCategoryType", "public.app-category.music")}
${text("NSMicrophoneUsageDescription", "Records your voice and instruments, reads control vinyl. 声や楽器の録音と、コントロールバイナルに使います。")}
${["RemovableVolumes", "NetworkVolumes", "DesktopFolder", "DocumentsFolder", "DownloadsFolder"]
	.map((place) =>
		text(
			`NS${place}UsageDescription`,
			"Plays songs from the folder you chose. 選んだフォルダの曲を流すのに使います。",
		),
	)
	.join("\n")}
<key>CFBundleDocumentTypes</key><array><dict>
${text("CFBundleTypeName", "Audio")}
${text("CFBundleTypeRole", "Viewer")}
${text("LSHandlerRank", "Alternate")}
<key>LSItemContentTypes</key><array><string>public.audio</string></array>
</dict></array>
<key>NSHighResolutionCapable</key><true/>
<key>CFBundleLocalizations</key><array><string>ja</string><string>en</string></array>
<key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
</dict></plist>
`,
);
const run = (program, ...args) => execFileSync(program, args, { stdio: ["ignore", "inherit", "inherit"] });
const swift = fileURLToPath(new URL("main.swift", import.meta.url));
run(
	"swiftc",
	"-O",
	"-target",
	`${process.arch === "arm64" ? "arm64" : "x86_64"}-apple-macos15.0`,
	"-o",
	join(programs, "101 Studio"),
	swift,
);
const icons = join(root, "dist/icon.iconset");
rmSync(icons, { recursive: true, force: true });
mkdirSync(icons);
run("swift", fileURLToPath(new URL("icon.swift", import.meta.url)), icons);
run("iconutil", "-c", "icns", "-o", join(resources, "icon.icns"), icons);
rmSync(icons, { recursive: true });
run("codesign", "--force", "--sign", "-", join(resources, "node"));
run("codesign", "--force", "--sign", "-", app);
console.log(app);

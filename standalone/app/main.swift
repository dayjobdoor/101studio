// 101 Studio as a Mac app, without Pi Roam: a window for the studio's page, and the studio's server while the window is open.
// `build.mjs` compiles it and puts the server and Node.js into the app beside it.
import AVFoundation
import AppKit
import CryptoKit
import WebKit

let japanese = Locale.preferredLanguages.first?.hasPrefix("ja") ?? false
func say(_ ja: String, _ en: String) -> String { japanese ? ja : en }

final class Studio: NSObject, NSApplicationDelegate, WKUIDelegate, WKNavigationDelegate, WKDownloadDelegate {
	private var window: NSWindow!
	private var web: WKWebView!
	private var server = Process()
	/** Held open: when this app is gone, however it went, the server hears its end and quits. */
	private var leash = Pipe()
	private var home: URL?
	private var leaving = false
	private var titled: NSKeyValueObservation?
	private var awake: NSObjectProtocol?

	func applicationDidFinishLaunching(_: Notification) {
		NSApp.mainMenu = menu()
		let settings = WKWebViewConfiguration()
		settings.mediaTypesRequiringUserActionForPlayback = []
		settings.preferences.isElementFullscreenEnabled = true
		// The music goes on while another window covers this one.
		settings.preferences.inactiveSchedulingPolicy = .none
		web = WKWebView(frame: .zero, configuration: settings)
		web.uiDelegate = self
		web.navigationDelegate = self
		web.isInspectable = true
		web.underPageBackgroundColor = NSColor(red: 0.06, green: 0.067, blue: 0.078, alpha: 1)
		window = NSWindow(
			contentRect: NSRect(x: 0, y: 0, width: 1360, height: 860),
			styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
		window.title = "101 Studio"
		// Closing it asks first while music plays, and "Cancel" shows it again: it must outlive its close.
		window.isReleasedWhenClosed = false
		window.contentView = web
		window.contentMinSize = NSSize(width: 480, height: 480)
		window.center()
		window.setFrameAutosaveName("studio")
		window.makeKeyAndOrderFront(nil)
		titled = web.observe(\.title) { [weak self] web, _ in
			self?.window.title = web.title.flatMap { $0.isEmpty ? nil : $0 } ?? "101 Studio"
		}
		awake = ProcessInfo.processInfo.beginActivity(
			options: [.userInitiatedAllowingIdleSystemSleep, .latencyCritical], reason: "Music")
		NSApp.activate()
		startServer()
	}

	private func startServer() {
		server = Process()
		leash = Pipe()
		home = nil
		let inside = Bundle.main.resourceURL!
		server.executableURL = inside.appending(path: "node")
		server.arguments = [
			"--disable-warning=ExperimentalWarning", inside.appending(path: "studio/standalone/start.mjs").path, "--app",
		]
		let said = Pipe()
		let trouble = Pipe()
		server.standardInput = leash
		server.standardOutput = said
		server.standardError = trouble
		var words = Data()
		// A handler is called without pause once the server has ended, unless it is taken away: no data means the end.
		said.fileHandleForReading.readabilityHandler = { [weak self] handle in
			let more = handle.availableData
			if more.isEmpty { return handle.readabilityHandler = nil }
			words.append(more)
			// Only whole lines: the last piece is one that has not ended yet.
			guard let line = String(data: words, encoding: .utf8)?.components(separatedBy: "\n").dropLast()
				.first(where: { $0.hasPrefix("studio ") }),
				let address = URL(string: String(line.dropFirst("studio ".count)))
			else { return }
			// What it says later must still be read, or it would come to wait for that.
			handle.readabilityHandler = { if $0.availableData.isEmpty { $0.readabilityHandler = nil } }
			DispatchQueue.main.async {
				self?.home = address
				self?.web.load(URLRequest(url: address))
			}
		}
		var last = Data()
		trouble.fileHandleForReading.readabilityHandler = { handle in
			let more = handle.availableData
			if more.isEmpty { return handle.readabilityHandler = nil }
			FileHandle.standardError.write(more)
			last = (last + more).suffix(2_000)
		}
		server.terminationHandler = { [weak self] ended in
			// Its last words may still be on their way.
			DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) {
				guard let self, !self.leaving else { return }
				// Ending well after telling an address: another studio runs already, and this window shows that one.
				if ended.terminationStatus == 0, self.home != nil { return self.watchTheOther() }
				let alert = NSAlert()
				alert.messageText = say("101 Studio の本体が止まりました", "101 Studio has stopped")
				alert.informativeText = String(data: last, encoding: .utf8) ?? ""
				alert.runModal()
				self.leaving = true
				NSApp.terminate(nil)
			}
		}
		do { try server.run() } catch {
			NSAlert(error: error).runModal()
			leaving = true
			NSApp.terminate(nil)
		}
	}

	/**
	 * Starts a studio of its own once the one a terminal had started is gone. One that was started anew there has a new
	 * key and no longer proves the old one: the start then finds it and this window shows it.
	 */
	private func watchTheOther() {
		DispatchQueue.main.asyncAfter(deadline: .now() + 3) { [weak self] in
			guard let self, !self.leaving, let home = self.home, let key = home.fragment?.dropFirst("key=".count),
				var proof = URLComponents(url: home, resolvingAgainstBaseURL: false)
			else { return }
			let of = UUID().uuidString
			proof.path = "/proof"
			proof.fragment = nil
			proof.queryItems = [URLQueryItem(name: "of", value: of)]
			// As `proofOf` in `server.ts`.
			let wanted = HMAC<SHA256>.authenticationCode(for: Data(of.utf8), using: SymmetricKey(data: Data(key.utf8)))
				.map { String(format: "%02x", $0) }.joined()
			URLSession.shared.dataTask(with: proof.url!) { said, _, _ in
				let isThere = said.flatMap { String(data: $0, encoding: .utf8) } == wanted
				DispatchQueue.main.async { isThere ? self.watchTheOther() : self.startServer() }
			}.resume()
		}
	}

	func applicationShouldTerminateAfterLastWindowClosed(_: NSApplication) -> Bool { true }
	func applicationSupportsSecureRestorableState(_: NSApplication) -> Bool { true }

	/**
	 * The page's title begins with ▶ while music plays, and has ● while the page or the Mac records, or a file is written
	 * (`page.ts`): a slip of the hand must not end a party or cut a recording.
	 */
	private func mayEnd(reload: Bool = false) -> Bool {
		let title = web.title ?? ""
		let working = title.hasPrefix("●") || title.hasPrefix("▶ ●")
		guard !leaving, working || title.hasPrefix("▶") else { return true }
		let alert = NSAlert()
		let why =
			working
			? say("録音、配信、書き出しのどれかが途中です。", "A recording, a stream or an export is running. ")
			: say("音楽が流れています。", "Music is playing. ")
		alert.messageText = why + (reload ? say("読み込み直しますか？", "Reload?") : say("終了しますか？", "Quit?"))
		alert.addButton(withTitle: reload ? say("読み込み直す", "Reload") : say("終了", "Quit"))
		alert.addButton(withTitle: say("キャンセル", "Cancel"))
		return alert.runModal() == .alertFirstButtonReturn
	}
	func applicationShouldTerminate(_: NSApplication) -> NSApplication.TerminateReply {
		guard mayEnd() else {
			// Closing the window asks too: it comes back.
			window.makeKeyAndOrderFront(nil)
			return .terminateCancel
		}
		leaving = true
		return .terminateNow
	}
	func applicationWillTerminate(_: Notification) {
		try? leash.fileHandleForWriting.close()
		// It writes what was changed last and the end of a recording, then ends.
		if server.isRunning { server.waitUntilExit() }
	}

	// The page may use the microphone and ask for files; the Mac itself asks the person the first time.
	func webView(
		_: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame _: WKFrameInfo,
		type: WKMediaCaptureType, decisionHandler: @escaping @MainActor (WKPermissionDecision) -> Void
	) {
		decisionHandler(origin.host == "127.0.0.1" && type == .microphone ? .grant : .deny)
	}
	func webView(
		_: WKWebView, runOpenPanelWith options: WKOpenPanelParameters, initiatedByFrame _: WKFrameInfo,
		completionHandler: @escaping @MainActor ([URL]?) -> Void
	) {
		let panel = NSOpenPanel()
		panel.allowsMultipleSelection = options.allowsMultipleSelection
		panel.canChooseDirectories = options.allowsDirectories
		panel.beginSheetModal(for: window) { completionHandler($0 == .OK ? panel.urls : nil) }
	}

	// Only the studio itself is shown here; a link to anywhere else goes to the person's browser.
	func webView(
		_: WKWebView, decidePolicyFor action: WKNavigationAction, preferences: WKWebpagePreferences,
		decisionHandler: @escaping @MainActor (WKNavigationActionPolicy, WKWebpagePreferences) -> Void
	) {
		guard let url = action.request.url else { return decisionHandler(.cancel, preferences) }
		if action.shouldPerformDownload { return decisionHandler(.download, preferences) }
		let own = url.host() == home?.host() && url.port == home?.port
		if own || ["blob", "about"].contains(url.scheme) { return decisionHandler(.allow, preferences) }
		if ["https", "http"].contains(url.scheme), action.navigationType == .linkActivated { NSWorkspace.shared.open(url) }
		decisionHandler(.cancel, preferences)
	}
	func webView(
		_: WKWebView, createWebViewWith _: WKWebViewConfiguration, for action: WKNavigationAction,
		windowFeatures _: WKWindowFeatures
	) -> WKWebView? {
		if let url = action.request.url, ["https", "http"].contains(url.scheme) { NSWorkspace.shared.open(url) }
		return nil
	}
	func webViewWebContentProcessDidTerminate(_ web: WKWebView) {
		web.reload()
	}

	func webView(_: WKWebView, navigationAction _: WKNavigationAction, didBecome download: WKDownload) {
		download.delegate = self
	}
	/** Into Downloads, under a name that is free: nothing there is written over. */
	func download(
		_: WKDownload, decideDestinationUsing _: URLResponse, suggestedFilename name: String,
		completionHandler: @escaping @MainActor (URL?) -> Void
	) {
		let folder = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask)[0]
		let whole = name as NSString
		var place = folder.appending(path: name)
		var number = 2
		while FileManager.default.fileExists(atPath: place.path) {
			let free = "\(whole.deletingPathExtension) \(number)"
			place = folder.appending(path: whole.pathExtension.isEmpty ? free : "\(free).\(whole.pathExtension)")
			number += 1
		}
		completionHandler(place)
	}
	func download(_: WKDownload, didFailWithError error: Error, resumeData _: Data?) {
		NSAlert(error: error).runModal()
	}

	@objc private func reload() { if mayEnd(reload: true) { web.reload() } }
	private func menu() -> NSMenu {
		let bar = NSMenu()
		func add(_ title: String, _ items: [NSMenuItem]) {
			let menu = NSMenu(title: title)
			items.forEach(menu.addItem)
			let item = NSMenuItem()
			item.submenu = menu
			bar.addItem(item)
		}
		func item(_ title: String, _ action: Selector, _ key: String, _ more: NSEvent.ModifierFlags = []) -> NSMenuItem {
			let item = NSMenuItem(title: title, action: action, keyEquivalent: key)
			item.keyEquivalentModifierMask = more.union(.command)
			return item
		}
		add("101 Studio", [
			item(say("101 Studio について", "About 101 Studio"), #selector(NSApplication.orderFrontStandardAboutPanel(_:)), ""),
			.separator(),
			item(say("101 Studio を隠す", "Hide 101 Studio"), #selector(NSApplication.hide(_:)), "h"),
			item(say("101 Studio を終了", "Quit 101 Studio"), #selector(NSApplication.terminate(_:)), "q"),
		])
		add(say("編集", "Edit"), [
			item(say("取り消す", "Undo"), Selector(("undo:")), "z"),
			item(say("やり直す", "Redo"), Selector(("redo:")), "z", .shift),
			.separator(),
			item(say("カット", "Cut"), #selector(NSText.cut(_:)), "x"),
			item(say("コピー", "Copy"), #selector(NSText.copy(_:)), "c"),
			item(say("ペースト", "Paste"), #selector(NSText.paste(_:)), "v"),
			item(say("すべてを選択", "Select All"), #selector(NSText.selectAll(_:)), "a"),
		])
		let again = item(say("読み込み直す", "Reload"), #selector(reload), "r")
		again.target = self
		add(say("ウインドウ", "Window"), [
			again,
			item(say("しまう", "Minimize"), #selector(NSWindow.performMiniaturize(_:)), "m"),
			item(say("フルスクリーン", "Full Screen"), #selector(NSWindow.toggleFullScreen(_:)), "f", .control),
			item(say("閉じる", "Close"), #selector(NSWindow.performClose(_:)), "w"),
		])
		return bar
	}
}

let studio = Studio()
NSApplication.shared.delegate = studio
NSApplication.shared.setActivationPolicy(.regular)
NSApplication.shared.run()

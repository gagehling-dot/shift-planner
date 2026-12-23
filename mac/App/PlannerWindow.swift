import AppKit
import UniformTypeIdentifiers
import WebKit

/// The planner's window: shows the live planner (so new versions arrive by themselves) and adds what a bare
/// web view lacks: messages, choosing and saving files, and links that belong in the browser.
@MainActor final class PlannerWindow: NSObject, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate, WKScriptMessageHandler {
    /// The planner's address. The sign-in helper only answers to the live one.
    /// For testing: open "Shift Planner.app" --args -site http://localhost:5317/
    static let site: URL = {
        if let test = UserDefaults.standard.string(forKey: "site").flatMap(URL.init), test.host == "localhost" || test.host == "127.0.0.1" { return test }
        return URL(string: "https://gagehling-dot.github.io/shift-planner/")!
    }()

    private let window: NSWindow
    private let web: WKWebView
    private var loaded = false, ready = false, failed = false // asked for; there; no connection
    private var waiting: [() -> Void] = []
    /// The next plans, sent by the planner after every change (js/macbridge.js).
    var onPlans: ((String) -> Void)?

    override init() {
        let config = WKWebViewConfiguration()
        config.applicationNameForUserAgent = "ShiftPlannerMac/2" // the planner recognises the app by this (js/signin.js); /2: its page leaves room at the top (html.mac)
        config.preferences.inactiveSchedulingPolicy = .none // the menu bar panel asks the page while its window is closed
        web = WKWebView(frame: NSRect(x: 0, y: 0, width: 1280, height: 820), configuration: config)
        window = NSWindow(contentRect: web.frame, styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView], backing: .buffered, defer: false)
        super.init()
        web.navigationDelegate = self
        web.uiDelegate = self
        config.userContentController.add(self, name: "planner")
        web.isInspectable = Self.site.scheme == "http"
        web.underPageBackgroundColor = Self.back
        window.title = "Shift Planner"
        window.titleVisibility = .hidden // the planner's sidebar says it
        window.titlebarAppearsTransparent = true
        window.backgroundColor = Self.back
        window.isReleasedWhenClosed = false
        window.contentMinSize = NSSize(width: 900, height: 620) // narrower or lower would switch to the phone's layout
        // The page reaches up under the window's buttons. This strip on top of it moves the window.
        let content = NSView(frame: web.frame), strip = DragStrip(frame: NSRect(x: 0, y: web.frame.height - 26, width: web.frame.width, height: 26))
        web.autoresizingMask = [.width, .height]
        strip.autoresizingMask = [.width, .minYMargin]
        content.addSubview(web)
        content.addSubview(strip)
        window.contentView = content
        window.center()
        window.setFrameAutosaveName("planner")
    }
    /// The page's own background, light and dark (--bg in css/styles.css).
    private static let back = NSColor(name: nil) { look in
        look.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua
            ? NSColor(srgbRed: 0x20 / 255, green: 0x26 / 255, blue: 0x2f / 255, alpha: 1) : NSColor(srgbRed: 0xfb / 255, green: 0xfa / 255, blue: 0xf7 / 255, alpha: 1)
    }

    /// Brings the window to the front; `place` is a planner address such as "week" or "day/2026-12-24".
    func show(_ place: String? = nil) {
        if !loaded {
            load(place ?? "overview")
        } else if let place {
            web.evaluateJavaScript("location.hash = '#\(place)'")
        }
        NSApp.activate(ignoringOtherApps: true)
        window.makeKeyAndOrderFront(nil)
        window.makeFirstResponder(web)
    }

    /// Loads the planner without showing its window (at login, and for the menu bar panel).
    func load(_ place: String = "overview") {
        if loaded { return }
        loaded = true
        web.load(URLRequest(url: URL(string: "#" + place, relativeTo: Self.site)!.absoluteURL))
    }

    /// Loads it if it isn't there: never opened, or there was no connection.
    func wake() { if failed { reload() } else { load() } }

    /// Asks the planner something (window.plannerApp in js/macbridge.js). nil: no answer, for example without a connection.
    func ask(_ what: String, _ text: String = "", _ kind: String? = nil) async -> String? {
        guard ready else { return nil }
        let answer = try? await web.callAsyncJavaScript("return window.plannerApp?.[what]?.(text, kind)", arguments: ["what": what, "text": text, "kind": kind ?? NSNull()], contentWorld: .page)
        return answer as? String ?? (answer as? Bool).map { $0 ? "yes" : "" }
    }

    /// File → Quick Add…: the box in the planner's window.
    func quickAdd() {
        show()
        whenReady { Task { _ = await self.ask("quickAdd") } }
    }
    func whenReady(_ todo: @escaping () -> Void) { if ready { todo() } else { waiting.append(todo) } }

    func webView(_ v: WKWebView, didCommit n: WKNavigation!) { ready = false }
    func webView(_ v: WKWebView, didFinish n: WKNavigation!) {
        guard let url = web.url, isPlanner(url) else { return }
        ready = true
        failed = false
        waiting.forEach { $0() }
        waiting = []
    }
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
        guard m.frameInfo.isMainFrame, let url = web.url, isPlanner(url), let text = m.body as? String else { return }
        onPlans?(text)
    }

    func reload() {
        if let url = web.url, isPlanner(url) { web.reloadFromOrigin() } else { web.load(URLRequest(url: Self.site)) }
    }

    /// Edit → Undo: the planner's own undo (after a delete) if it has one to offer, else undoes typing.
    func undo() {
        let typing = { _ = NSApp.sendAction(Selector(("undo:")), to: nil, from: nil) }
        guard NSApp.keyWindow == nil || window.isKeyWindow, window.attachedSheet == nil else { return typing() }
        web.evaluateJavaScript("!window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', metaKey: true, cancelable: true }))") { done, _ in
            if done as? Bool != true { typing() }
        }
    }

    /// Back from Google's page in the browser (shiftplanner://signin?…): the planner takes the one-time code from its address.
    func finishSignIn(_ link: URL) {
        let known = URLComponents(url: link, resolvingAgainstBaseURL: false)?.percentEncodedQueryItems?.filter { ["code", "state", "error"].contains($0.name) } ?? []
        var address = URLComponents(url: Self.site, resolvingAgainstBaseURL: false)!
        address.percentEncodedQueryItems = known
        guard known.contains(where: { $0.name == "state" }), let url = address.url else { return show() }
        loaded = true
        web.load(URLRequest(url: url))
        show()
    }

    // MARK: what opens where

    private func isPlanner(_ url: URL) -> Bool {
        url.scheme == Self.site.scheme && url.host == Self.site.host && url.port == Self.site.port && url.path.hasPrefix(Self.site.path)
            || Self.site.path == url.path + "/" && url.host == Self.site.host
    }
    private func openOutside(_ url: URL) {
        if ["https", "http", "mailto"].contains(url.scheme) { NSWorkspace.shared.open(url) }
    }

    func webView(_ v: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping @MainActor (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { return decisionHandler(.cancel) }
        if action.shouldPerformDownload { return decisionHandler(.download) }
        if isPlanner(url) || url.scheme == "about" { return decisionHandler(action.targetFrame == nil ? .cancel : .allow) }
        decisionHandler(.cancel)
        if action.targetFrame?.isMainFrame ?? true { openOutside(url) } // Google's sign-in page, Maps, your Google account
    }
    // Links that ask for a new tab.
    func webView(_ v: WKWebView, createWebViewWith c: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url { openOutside(url) }
        return nil
    }

    // MARK: no connection

    func webView(_ v: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError error: Error) {
        let e = error as NSError
        // Stopped on purpose: a newer load, or a link that went to the browser.
        if e.code == NSURLErrorCancelled || e.domain == "WebKitErrorDomain" { return }
        failed = true
        web.loadHTMLString("""
        <meta charset="utf-8"><meta name="color-scheme" content="light dark"><body style="margin:0;height:100vh;display:grid;place-content:center;justify-items:center;gap:14px;background:light-dark(#fbfaf7,#20262f);color:light-dark(#26302c,#f3f5f8);font:16px system-ui">
        <div>Can’t reach the planner. Are you online?</div>
        <a href="\(Self.site.absoluteString)" style="background:light-dark(#3f7a5e,#8fc3a8);color:light-dark(#fff,#14201a);text-decoration:none;border-radius:8px;padding:8px 16px">Try again</a>
        """, baseURL: nil)
    }
    func webViewWebContentProcessDidTerminate(_ v: WKWebView) { reload() }

    // MARK: messages and files

    private func alert(_ text: String, cancel: Bool, done: @escaping (Bool) -> Void) {
        let a = NSAlert()
        a.messageText = text
        a.addButton(withTitle: "OK")
        if cancel { a.addButton(withTitle: "Cancel") }
        a.beginSheetModal(for: window) { done($0 == .alertFirstButtonReturn) }
    }
    func webView(_ v: WKWebView, runJavaScriptAlertPanelWithMessage text: String, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping @MainActor () -> Void) {
        alert(text, cancel: false) { _ in completionHandler() }
    }
    func webView(_ v: WKWebView, runJavaScriptConfirmPanelWithMessage text: String, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping @MainActor (Bool) -> Void) {
        alert(text, cancel: true, done: completionHandler)
    }
    func webView(_ v: WKWebView, runOpenPanelWith p: WKOpenPanelParameters, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping @MainActor ([URL]?) -> Void) {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = p.allowsMultipleSelection
        panel.beginSheetModal(for: window) { completionHandler($0 == .OK ? panel.urls : nil) }
    }
    func webView(_ v: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) { download.delegate = self }
    func download(_ d: WKDownload, decideDestinationUsing r: URLResponse, suggestedFilename name: String, completionHandler: @escaping @MainActor (URL?) -> Void) {
        let panel = NSSavePanel()
        panel.nameFieldStringValue = name
        panel.beginSheetModal(for: window) { answer in
            guard answer == .OK, let url = panel.url else { return completionHandler(nil) }
            try? FileManager.default.removeItem(at: url) // the panel has already asked about replacing it
            completionHandler(url)
        }
    }
    func download(_ d: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        if (error as NSError).code != NSURLErrorCancelled { alert("The file couldn’t be saved: \(error.localizedDescription)", cancel: false) { _ in } }
    }
}

/// The window's title bar is part of the page, and a web view keeps the mouse to itself. So this strip takes over the title bar's job.
private final class DragStrip: NSView {
    override var mouseDownCanMoveWindow: Bool { false }
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
    override func mouseDown(with event: NSEvent) {
        guard event.clickCount == 2 else { window?.performDrag(with: event); return }
        // What a double-click on a title bar does is a choice in System Settings.
        switch UserDefaults.standard.string(forKey: "AppleActionOnDoubleClick") {
        case "Minimize": window?.performMiniaturize(nil)
        case "None": break
        default: window?.performZoom(nil)
        }
    }
}

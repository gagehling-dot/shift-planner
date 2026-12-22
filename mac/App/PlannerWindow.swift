import AppKit
import UniformTypeIdentifiers
import WebKit

/// The planner's window: shows the live planner (so new versions arrive by themselves) and adds what a bare
/// web view lacks: messages, choosing and saving files, and links that belong in the browser.
@MainActor final class PlannerWindow: NSObject, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
    /// The planner's address. The sign-in helper only answers to the live one.
    /// For testing: open "Shift Planner.app" --args -site http://localhost:5317/
    static let site: URL = {
        if let test = UserDefaults.standard.string(forKey: "site").flatMap(URL.init), test.host == "localhost" || test.host == "127.0.0.1" { return test }
        return URL(string: "https://gagehling-dot.github.io/shift-planner/")!
    }()

    private let window: NSWindow
    private let web: WKWebView
    private var loaded = false

    override init() {
        let config = WKWebViewConfiguration()
        config.applicationNameForUserAgent = "ShiftPlannerMac" // the planner recognises the app by this (js/signin.js)
        web = WKWebView(frame: NSRect(x: 0, y: 0, width: 1280, height: 820), configuration: config)
        window = NSWindow(contentRect: web.frame, styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        super.init()
        web.navigationDelegate = self
        web.uiDelegate = self
        web.isInspectable = Self.site.scheme == "http"
        web.underPageBackgroundColor = Self.sand
        window.title = "Shift Planner"
        window.titleVisibility = .hidden // the planner's own header says it
        window.titlebarAppearsTransparent = true
        window.backgroundColor = Self.sand
        window.appearance = NSAppearance(named: .aqua) // the planner has no dark mode yet
        window.isReleasedWhenClosed = false
        window.contentMinSize = NSSize(width: 900, height: 620) // narrower or lower would switch to the phone's layout
        window.contentView = web
        window.center()
        window.setFrameAutosaveName("planner")
    }
    private static let sand = NSColor(srgbRed: 0xf4 / 255, green: 0xf2 / 255, blue: 0xee / 255, alpha: 1)

    /// Brings the window to the front; `place` is a planner address such as "week" or "day/2026-12-24".
    func show(_ place: String? = nil) {
        if !loaded {
            loaded = true
            web.load(URLRequest(url: URL(string: "#" + (place ?? "week"), relativeTo: Self.site)!.absoluteURL))
        } else if let place {
            web.evaluateJavaScript("location.hash = '#\(place)'")
        }
        NSApp.activate(ignoringOtherApps: true)
        window.makeKeyAndOrderFront(nil)
        window.makeFirstResponder(web)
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
        web.loadHTMLString("""
        <meta charset="utf-8"><body style="margin:0;height:100vh;display:grid;place-content:center;justify-items:center;gap:14px;background:#f4f2ee;color:#2f3633;font:16px 'Avenir Next',system-ui">
        <div>Can’t reach the planner. Are you online?</div>
        <a href="\(Self.site.absoluteString)" style="background:#2f3633;color:#fff;text-decoration:none;border-radius:8px;padding:8px 16px">Try again</a>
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

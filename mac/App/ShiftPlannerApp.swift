import EventKit
import SwiftUI
import WidgetKit

/// The Mac app: the planner in its own window (PlannerWindow.swift), plus a small window about the widget's calendar access.
/// Clicks in the widget and the way back from Google's sign-in page come in as shiftplanner:// links.
@main struct ShiftPlannerApp {
    @MainActor static func main() {
        let app = NSApplication.shared, delegate = Delegate()
        app.delegate = delegate
        withExtendedLifetime(delegate) { app.run() }
    }
}

@MainActor final class Delegate: NSObject, NSApplicationDelegate, NSMenuDelegate {
    private lazy var planner = PlannerWindow()
    private var setup: NSWindow?
    private var linked = false
    private var menuBar: MenuBar?
    private var calendars: CalendarWatch?
    private let atLogin = NSMenuItem(title: "Open at Login", action: #selector(openAtLogin), keyEquivalent: "")

    func applicationWillFinishLaunching(_ n: Notification) { NSApp.mainMenu = menus() }
    func applicationDidFinishLaunching(_ n: Notification) {
        menuBar = MenuBar(planner)
        calendars = CalendarWatch()
        let panel = planner.onPlans
        planner.onPlans = { [weak self] in panel?($0); self?.calendars?.plansChanged() }
        if AtLogin.started { return planner.load() } // quietly: only the icon in the menu bar
        // A moment later, so a link that started the app decides what to show.
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { if !self.linked { self.planner.show() } }
    }
    func application(_ app: NSApplication, open urls: [URL]) {
        guard let url = urls.first, url.scheme == "shiftplanner" else { return }
        linked = true
        if url.host == "signin" { return planner.finishSignIn(url) }
        let day = url.lastPathComponent
        if day == "help" { return showSetup() }
        let known = day.range(of: #"^\d{4}-\d\d-\d\d$"#, options: .regularExpression) != nil
        planner.show("day/" + (known ? day : "today"))
    }
    func applicationShouldHandleReopen(_ app: NSApplication, hasVisibleWindows: Bool) -> Bool { planner.show(); return false }
    func applicationShouldTerminateAfterLastWindowClosed(_ app: NSApplication) -> Bool { false }

    @objc private func showSetup() {
        if setup == nil {
            let w = NSWindow(contentViewController: NSHostingController(rootView: SetupView()))
            w.title = "Shift Planner widget"
            w.styleMask = [.titled, .closable]
            w.isReleasedWhenClosed = false
            w.center()
            setup = w
        }
        NSApp.activate(ignoringOtherApps: true)
        setup?.makeKeyAndOrderFront(nil)
    }
    @objc private func go(_ item: NSMenuItem) { planner.show(item.representedObject as? String) }
    @objc private func quickAdd() { planner.quickAdd() }
    @objc private func openAtLogin() { AtLogin.toggle() }
    func menuNeedsUpdate(_ menu: NSMenu) { atLogin.state = AtLogin.on ? .on : .off } // it can also be changed in System Settings
    @objc private func undo() { planner.undo() }
    @objc private func reload() { planner.show(); planner.reload() }

    private func menus() -> NSMenu {
        func menu(_ title: String, _ items: [NSMenuItem]) -> NSMenuItem {
            let top = NSMenuItem(), m = NSMenu(title: title)
            m.items = items
            top.submenu = m
            return top
        }
        func item(_ title: String, _ action: Selector, _ key: String = "", _ extra: NSEvent.ModifierFlags = []) -> NSMenuItem {
            let i = NSMenuItem(title: title, action: action, keyEquivalent: key)
            i.keyEquivalentModifierMask = extra.union(.command)
            return i
        }
        func own(_ title: String, _ action: Selector, _ key: String = "", to place: String? = nil) -> NSMenuItem {
            let i = item(title, action, key)
            i.target = self
            i.representedObject = place
            return i
        }
        let line = NSMenuItem.separator
        let windows = menu("Window", [
            item("Minimize", #selector(NSWindow.performMiniaturize), "m"), item("Zoom", #selector(NSWindow.performZoom)),
            line(), own("Shift Planner", #selector(go), "0")])
        NSApp.windowsMenu = windows.submenu
        let bar = NSMenu()
        bar.items = [
            menu("Shift Planner", [
                item("About Shift Planner", #selector(NSApplication.orderFrontStandardAboutPanel(_:))),
                line(), own("Settings…", #selector(go), ",", to: "settings"), own("Widget Setup…", #selector(showSetup)), atLogin,
                line(), item("Hide Shift Planner", #selector(NSApplication.hide), "h"),
                item("Hide Others", #selector(NSApplication.hideOtherApplications), "h", .option), item("Show All", #selector(NSApplication.unhideAllApplications)),
                line(), item("Quit Shift Planner", #selector(NSApplication.terminate), "q")]),
            menu("File", [own("Quick Add…", #selector(quickAdd), "k"), line(), item("Close Window", #selector(NSWindow.performClose), "w")]),
            menu("Edit", [
                own("Undo", #selector(undo), "z"), item("Redo", Selector(("redo:")), "z", .shift),
                line(), item("Cut", #selector(NSText.cut), "x"), item("Copy", #selector(NSText.copy(_:)), "c"),
                item("Paste", #selector(NSText.paste), "v"), item("Select All", #selector(NSText.selectAll), "a")]),
            menu("View", [
                own("Overview", #selector(go), "1", to: "overview"), own("Week", #selector(go), "2", to: "week"), own("Month", #selector(go), "3", to: "month"),
                own("Rhythm", #selector(go), "5", to: "rhythm"),
                own("Stats", #selector(go), "4", to: "stats"),
                line(), own("Today", #selector(go), "t", to: "week/today"),
                line(), own("Reload", #selector(reload), "r"),
                item("Enter Full Screen", #selector(NSWindow.toggleFullScreen), "f", .control)]),
            windows,
        ]
        atLogin.target = self
        bar.items[0].submenu?.delegate = self
        return bar
    }
}

struct SetupView: View {
    @State private var access = EKEventStore.authorizationStatus(for: .event) == .fullAccess
    @State private var found: [String] = []
    @State private var list: HiddenList?
    @State private var asked = false

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            line(access, "Can read your calendar", "Allow it in System Settings → Privacy & Security → Calendars.")
            line(found.contains(PlannerData.calendar), "“Shift Planner” calendar found", "Add your Google account in System Settings → Internet Accounts, and tick the calendar in the Calendar app.")
            line(list != nil, "Normal days and colours found", "In the planner: Settings → Sync, switch on normal days for the widget. Then tick “\(PlannerData.listCalendar)” in the Calendar app.")
            Text("Add the widget: right-click the desktop → Edit Widgets → Shift Planner.").foregroundStyle(.secondary)
            HStack {
                Spacer()
                Button("Check again") { Task { await check() } }.keyboardShortcut(.defaultAction)
            }
        }
        .padding(20).frame(width: 440)
        .task { await check() }
    }

    private func line(_ ok: Bool, _ title: String, _ help: String) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Image(systemName: ok ? "checkmark.circle.fill" : "exclamationmark.circle").foregroundStyle(ok ? .green : .orange)
            VStack(alignment: .leading, spacing: 2) {
                Text(title).fontWeight(.medium)
                if !ok && asked { Text(help).font(.callout).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true) }
            }
        }
    }

    private func check() async {
        #if BENCH
        WidgetCenter.shared.reloadAllTimelines(); return
        #else
        let store = EKEventStore()
        access = (try? await store.requestFullAccessToEvents()) ?? false
        let all = access ? store.calendars(for: .event) : []
        found = all.map(\.title)
        let hidden = all.filter { $0.title == PlannerData.listCalendar }
        list = hidden.isEmpty ? nil : PlannerData.readList(store, hidden)
        asked = true
        WidgetCenter.shared.reloadAllTimelines()
        #endif
    }
}

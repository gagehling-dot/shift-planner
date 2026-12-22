import EventKit
import SwiftUI
import WidgetKit

/// The app around the widget. A click in the widget comes here and goes on to the planner in the browser;
/// opened by hand, it shows a small window about calendar access.
@main struct ShiftPlannerApp {
    static let site = "https://gagehling-dot.github.io/shift-planner/"
    @MainActor static func main() {
        let app = NSApplication.shared, delegate = Delegate()
        app.delegate = delegate
        withExtendedLifetime(delegate) { app.run() }
    }
}

@MainActor final class Delegate: NSObject, NSApplicationDelegate {
    private var window: NSWindow?
    private var linked = false

    func application(_ app: NSApplication, open urls: [URL]) {
        guard let url = urls.first, url.scheme == "shiftplanner" else { return }
        let day = url.lastPathComponent
        if day == "help" { show(); return }
        linked = true
        let known = day.range(of: #"^\d{4}-\d\d-\d\d$"#, options: .regularExpression) != nil
        NSWorkspace.shared.open(URL(string: ShiftPlannerApp.site + "#day/" + (known ? day : "today"))!)
        if window == nil { DispatchQueue.main.asyncAfter(deadline: .now() + 1) { app.terminate(nil) } }
    }
    func applicationDidFinishLaunching(_ n: Notification) {
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { if !self.linked { self.show() } }
    }
    func applicationShouldHandleReopen(_ app: NSApplication, hasVisibleWindows: Bool) -> Bool { show(); return false }
    func applicationShouldTerminateAfterLastWindowClosed(_ app: NSApplication) -> Bool { true }

    private func show() {
        if window == nil {
            let w = NSWindow(contentViewController: NSHostingController(rootView: SetupView()))
            w.title = "Shift Planner widget"
            w.styleMask = [.titled, .closable]
            w.isReleasedWhenClosed = false
            w.center()
            window = w
        }
        NSApp.activate(ignoringOtherApps: true)
        window?.makeKeyAndOrderFront(nil)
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
                Button("Open the planner") { NSWorkspace.shared.open(URL(string: ShiftPlannerApp.site)!) }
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

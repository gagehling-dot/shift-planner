import AppKit
import EventKit
import WidgetKit
import os

/// Keeps the widget up to date while the app runs: asks macOS to fetch the calendars from Google, and redraws the widget when its plans changed.
/// Left alone, the Calendar app fetches rarely and the widget reads its copy only now and then.
@MainActor final class CalendarWatch {
    private let log = Logger(subsystem: "app.shiftplanner.mac", category: "calendar")
    private var store: EKEventStore?
    private var timer: Timer?
    private var watches: [NSObjectProtocol] = []
    private var asking: [DispatchWorkItem] = [], checking: Task<Void, Never>?
    private var shown: Int? // what the widget was last drawn with

    init() {
        let t = Timer(timeInterval: 300, repeats: true) { [weak self] _ in MainActor.assumeIsolated { self?.ask() } }
        t.tolerance = 30
        RunLoop.main.add(t, forMode: .common)
        timer = t
        watches.append(NotificationCenter.default.addObserver(forName: .EKEventStoreChanged, object: nil, queue: .main) { [weak self] _ in MainActor.assumeIsolated { self?.check() } })
        watches.append(NSWorkspace.shared.notificationCenter.addObserver(forName: NSWorkspace.didWakeNotification, object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { self?.askSoon([10]) } // the network needs a moment
        })
        // Access may have just been given in the setup window: start right away.
        watches.append(NotificationCenter.default.addObserver(forName: NSApplication.didBecomeActiveNotification, object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { if self?.store == nil { self?.ask(); self?.check() } }
        })
        ask()
        check()
    }

    /// After a change in the planner: it first has to reach Google. The second try is for a slow connection.
    func plansChanged() { askSoon([5, 30]) }

    private func askSoon(_ seconds: [Double]) {
        asking.forEach { $0.cancel() }
        asking = seconds.map { s in
            let item = DispatchWorkItem { [weak self] in MainActor.assumeIsolated { self?.ask() } }
            DispatchQueue.main.asyncAfter(deadline: .now() + s, execute: item)
            return item
        }
    }

    private func ask() {
        // Never asks for access itself: that's the setup window's job.
        guard EKEventStore.authorizationStatus(for: .event) == .fullAccess else { store = nil; log.info("no calendar access"); return }
        let s = store ?? EKEventStore()
        store = s
        s.refreshSourcesIfNecessary()
        log.info("asked for fresh calendars")
    }

    /// A sync reports many small changes: wait until it's quiet, then compare. macOS limits how often a widget is redrawn, so other calendars' changes don't count.
    private func check() {
        checking?.cancel()
        checking = Task { [weak self] in
            try? await Task.sleep(for: .seconds(2))
            if Task.isCancelled { return }
            let now = await Task.detached { Self.plans() }.value
            guard let self, !Task.isCancelled, let now, now != self.shown else { return }
            self.shown = now
            WidgetCenter.shared.reloadAllTimelines()
            self.log.info("plans changed, widget redrawn")
        }
    }

    /// The widget's plans as one number. nil: can't be read.
    nonisolated private static func plans() -> Int? {
        let today = Day.start(.now), d = PlannerData.load(from: Day.add(today, -31), to: Day.add(today, 190))
        if d.problem != nil { return nil }
        var h = Hasher()
        for i in d.items { h.combine("\(i.title)|\(i.place)|\(i.begin.timeIntervalSince1970)|\(i.end.timeIntervalSince1970)|\(i.allDay)|\(i.shift)|\(i.busy)|\(i.color)") }
        h.combine(d.holidays)
        h.combine(d.codes)
        h.combine([d.freeStart, d.freeEnd, d.minGap])
        for k in d.kinds { h.combine("\(k.name)|\(k.color)") }
        return h.finalize()
    }
}

import AppKit
import ServiceManagement
import SwiftUI

/// The icon at the top right of the screen and its panel: free time left today, the next plans and a Quick add line.
/// What it shows comes from the planner page (js/macbridge.js), which also reads and adds what is typed.
@MainActor final class MenuBar: NSObject, NSWindowDelegate {
    private let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
    private let model: PanelModel
    private var panel: NSPanel?
    private var sizeWatch: NSKeyValueObservation?
    private var closedAt = Date.distantPast

    init(_ planner: PlannerWindow) {
        model = PanelModel(planner)
        super.init()
        let icon = NSImage(systemSymbolName: "calendar", accessibilityDescription: "Shift Planner")
        icon?.isTemplate = true
        item.button?.image = icon
        item.button?.toolTip = "Shift Planner"
        item.button?.target = self
        item.button?.action = #selector(toggle)
        model.close = { [weak self] in self?.panel?.orderOut(nil) }
    }

    @objc private func toggle() {
        // A click on the icon while the panel is open closes it first (it's a click outside).
        if panel?.isVisible == true || Date.now.timeIntervalSince(closedAt) < 0.25 { panel?.orderOut(nil); return }
        let p = panel ?? make()
        panel = p
        model.opened()
        place(p)
        p.makeKeyAndOrderFront(nil)
        item.button?.highlight(true)
    }

    /// A panel that takes typing without bringing the planner's window to the front.
    private func make() -> NSPanel {
        let host = NSHostingController(rootView: PanelView(model: model))
        host.sizingOptions = [.preferredContentSize]
        let p = KeyPanel(contentRect: .zero, styleMask: [.nonactivatingPanel, .borderless], backing: .buffered, defer: false)
        p.contentViewController = host
        p.isOpaque = false
        p.backgroundColor = .clear
        p.hasShadow = true
        p.level = .popUpMenu
        p.isReleasedWhenClosed = false
        p.collectionBehavior = [.moveToActiveSpace, .fullScreenAuxiliary]
        p.setAccessibilityTitle("Shift Planner")
        p.delegate = self
        sizeWatch = host.observe(\.preferredContentSize) { [weak self, weak p] _, _ in
            DispatchQueue.main.async { if let p { self?.place(p) } }
        }
        return p
    }
    /// Right below the icon, within the screen. The top stays where it is when the panel grows.
    private func place(_ p: NSPanel) {
        guard let button = item.button, let bar = button.window, let size = p.contentViewController?.preferredContentSize, size.height > 0 else { return }
        let icon = bar.convertToScreen(button.convert(button.bounds, to: nil)), screen = (bar.screen ?? NSScreen.main)?.visibleFrame ?? .infinite
        let x = min(max(icon.midX - size.width / 2, screen.minX + 8), screen.maxX - size.width - 8)
        p.setFrame(NSRect(x: x, y: icon.minY - 6 - size.height, width: size.width, height: size.height), display: true)
        p.invalidateShadow()
    }
    func windowDidResignKey(_ n: Notification) { panel?.orderOut(nil); closedAt = .now; item.button?.highlight(false) }
}

private final class KeyPanel: NSPanel {
    override var canBecomeKey: Bool { true }
    override func cancelOperation(_ sender: Any?) { orderOut(nil) } // Esc
}

/// Whether macOS starts the app at login. macOS keeps the answer (System Settings → General → Login Items), so it's asked each time.
@MainActor enum AtLogin {
    static var on: Bool { SMAppService.mainApp.status == .enabled }
    static func toggle() {
        do { if on { try SMAppService.mainApp.unregister() } else { try SMAppService.mainApp.register() } } catch { NSLog("Open at Login: \(error)") }
        if !on && SMAppService.mainApp.status == .requiresApproval { SMAppService.openSystemSettingsLoginItems() } // switched off there before
    }
    /// True if macOS started the app at login, not the user.
    static var started: Bool {
        guard let e = NSAppleEventManager.shared().currentAppleEvent, e.eventID == kAEOpenApplication else { return false }
        return e.paramDescriptor(forKeyword: keyAEPropData)?.enumCodeValue == keyAELaunchedAsLogInItem
    }
}

@MainActor @Observable final class PanelModel {
    struct Kind: Decodable, Identifiable { var id, name, color: String }
    struct Preview: Decodable { var title, when, color, kind, note, problem, typeId: String?; var warn, ok: Bool? }

    var data = PlannerData()
    var kinds: [Kind] = []
    var known = false
    var now = Date.now
    var text = ""
    var picked: String?
    var preview: Preview?
    var added: String?
    var offline = false
    var atLogin = false
    var opens = 0 // each time the panel opens, so the line gets the cursor
    @ObservationIgnored var close: () -> Void = {}
    @ObservationIgnored let planner: PlannerWindow
    @ObservationIgnored private var asking: Task<Void, Never>?
    private static let kept = "plans" // the last ones, for when the page isn't there yet

    init(_ planner: PlannerWindow) {
        self.planner = planner
        if let old = UserDefaults.standard.string(forKey: Self.kept) { take(old) }
        planner.onPlans = { [weak self] in
            self?.take($0)
            UserDefaults.standard.set($0, forKey: Self.kept)
        }
    }

    func opened() {
        now = .now; added = nil; atLogin = AtLogin.on; opens += 1
        planner.wake()
        planner.whenReady { self.typed(); Task { _ = await self.planner.ask("refresh") } } // the page may still be loading
    }

    /// Asks the planner what the line means.
    func typed() {
        asking?.cancel()
        if text.trimmingCharacters(in: .whitespaces).isEmpty { preview = nil; picked = nil; offline = false; return }
        added = nil
        asking = Task {
            let answer = await planner.ask("read", text, picked)
            if Task.isCancelled { return }
            offline = answer == nil
            preview = answer.flatMap { try? JSONDecoder().decode(Preview.self, from: Data($0.utf8)) }
        }
    }
    func add() {
        let line = text
        Task {
            // Asked again: the preview may be a letter behind.
            guard let note = await planner.ask("add", line, picked) else { offline = true; return }
            if note.isEmpty { return }
            text = ""; picked = nil; preview = nil; added = note
        }
    }
    func undo() { Task { _ = await planner.ask("undo"); added = nil } }
    func open(_ place: String?) { close(); planner.show(place) }

    private struct Plans: Decodable {
        struct One: Decodable { var day, title, place, color: String; var last: String?; var from, to: Int; var shift, normal: Bool }
        var items: [One], free: [Int], kinds: [Kind]
    }
    private func take(_ json: String) {
        guard let p = try? JSONDecoder().decode(Plans.self, from: Data(json.utf8)), p.free.count == 3 else { return }
        var d = PlannerData()
        (d.freeStart, d.freeEnd, d.minGap) = (p.free[0], p.free[1], p.free[2])
        for x in p.items {
            guard let day = Day.parse(x.day), let color = RGB(x.color) ?? Optional(PlannerData.grey) else { continue }
            if let last = x.last.flatMap(Day.parse) {
                d.items.append(Item(title: x.title, begin: day, end: Day.add(last, 1), allDay: true, busy: false, color: color))
            } else {
                d.items.append(Item(title: x.title, place: x.place, begin: Day.at(day, x.from), end: x.to >= 1440 ? Day.at(Day.add(day, 1), x.to - 1440) : Day.at(day, x.to),
                    shift: x.shift, normal: x.normal, color: color))
            }
        }
        d.sort()
        data = d; kinds = p.kinds; known = true; now = .now
    }
}

struct PanelView: View {
    @Bindable var model: PanelModel
    @Environment(\.colorScheme) private var scheme
    @FocusState private var typing: Bool

    var body: some View {
        let look = Look(dark: scheme == .dark, mono: false)
        VStack(alignment: .leading, spacing: 10) {
            head(look)
            line(look)
            plans(look)
            Rectangle().fill(look.line).frame(height: 1)
            foot(look)
        }
        .font(.system(size: 13)).foregroundStyle(look.ink)
        .padding(14).frame(width: 316)
        .background(look.card, in: RoundedRectangle(cornerRadius: 14))
        .overlay(RoundedRectangle(cornerRadius: 14).strokeBorder(look.edge, lineWidth: 1))
        .onChange(of: model.opens, initial: true) { typing = true }
    }

    private func head(_ look: Look) -> some View {
        let left = model.data.free(Day.start(model.now), now: model.now)
        return HStack(alignment: .firstTextBaseline) {
            Text(Day.text(model.now, "EEE d MMM")).font(.system(size: 15, weight: .semibold))
            Spacer()
            if model.known { Text(left < 15 ? "No free time left today" : "\(PlannerData.half(left))h free left today").foregroundStyle(look.accent).fontWeight(.medium) }
        }
    }

    private func line(_ look: Look) -> some View {
        VStack(alignment: .leading, spacing: 7) {
            HStack(spacing: 7) {
                Image(systemName: "plus").foregroundStyle(look.muted)
                TextField("Quick add", text: $model.text, prompt: Text("Climbing tomorrow 14-16").foregroundStyle(look.muted))
                    .textFieldStyle(.plain).focused($typing).onSubmit { model.add() }
                    .onChange(of: model.text) { model.typed() }
            }
            .padding(.horizontal, 9).frame(height: 32).background(look.fill, in: RoundedRectangle(cornerRadius: 9))
            .overlay(RoundedRectangle(cornerRadius: 9).strokeBorder(typing ? look.ring : look.edge, lineWidth: 1))
            if model.offline { note("The planner can’t be reached. Are you online?", look) }
            else if let p = model.preview {
                if let title = p.title, let when = p.when { found(p, title, when, look) } else if let problem = p.problem { note(problem, look) }
            } else if let added = model.added {
                HStack { note(added, look); Spacer(); Button("Undo") { model.undo() }.buttonStyle(.plain).foregroundStyle(look.accent).fontWeight(.semibold) }
            }
        }
    }
    private func note(_ text: String, _ look: Look) -> some View {
        Text(text).font(.system(size: 12)).foregroundStyle(look.muted).fixedSize(horizontal: false, vertical: true)
    }
    private func found(_ p: PanelModel.Preview, _ title: String, _ when: String, _ look: Look) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Row(title: title, details: when, count: "", box: look.box(p.color.flatMap { RGB($0) } ?? PlannerData.grey, shift: p.kind == "Shift"), look: look, whole: true)
            HStack(spacing: 8) {
                if p.typeId != nil {
                    Menu {
                        ForEach(model.kinds) { k in Button(k.name) { model.picked = k.id; model.typed() } }
                    } label: { Text(model.kinds.first { $0.id == p.typeId }?.name ?? "No category") }
                    .menuStyle(.borderlessButton).fixedSize().accessibilityLabel("Category")
                } else { note(p.kind ?? "", look) }
                Spacer()
                Button("Add ↩") { model.add() }.buttonStyle(.plain).fontWeight(.semibold).foregroundStyle(p.ok == true ? look.accent : look.pale).disabled(p.ok != true)
            }
            if let n = p.note, !n.isEmpty { Text(n).font(.system(size: 12)).foregroundStyle(p.warn == true ? look.now : look.muted).fixedSize(horizontal: false, vertical: true) }
        }
    }

    @ViewBuilder private func plans(_ look: Look) -> some View {
        let rows = Array(model.data.next(model.now).prefix(4))
        VStack(alignment: .leading, spacing: 5) {
            ForEach(Array(rows.enumerated()), id: \.offset) { i, r in
                if i == 0 || rows[i - 1].day != r.day {
                    Text(title(r.day)).font(.system(size: 12, weight: .semibold)).foregroundStyle(look.muted).padding(.top, i == 0 ? 0 : 3)
                }
                Button { model.open("week/" + Day.key(r.day)) } label: {
                    Row(title: r.item.title, details: r.details + (r.item.place.isEmpty ? "" : " · " + r.item.place), count: r.count, box: look.box(r.item.color, shift: r.item.shift), look: look)
                }
                .buttonStyle(.plain).help("Open this day in Week")
            }
            if rows.isEmpty { note(model.known ? "Nothing planned in the next 30 days." : "Loading your plans…", look) }
        }
    }
    private func title(_ d: Date) -> String {
        switch Day.between(model.now, d) { case 0: "Today"; case 1: "Tomorrow"; default: Day.text(d, "EEE d MMM") }
    }

    private func foot(_ look: Look) -> some View {
        HStack {
            Button("Open Shift Planner") { model.open(nil) }.buttonStyle(.plain).foregroundStyle(look.accent).fontWeight(.medium)
            Spacer()
            Menu {
                Toggle("Open at Login", isOn: Binding(get: { model.atLogin }, set: { _ in AtLogin.toggle(); model.atLogin = AtLogin.on }))
                Divider()
                Button("Quit Shift Planner") { NSApp.terminate(nil) }
            } label: { Image(systemName: "ellipsis") }
            .menuStyle(.borderlessButton).menuIndicator(.hidden).fixedSize().accessibilityLabel("More")
        }
    }

    /// A plan, as in the widget's Next list.
    private struct Row: View {
        let title, details, count: String, box: Look.Box, look: Look
        var whole = false // may take several lines
        var body: some View {
            HStack(spacing: 0) {
                Rectangle().fill(box.edge).frame(width: 3)
                VStack(alignment: .leading, spacing: 1) {
                    Text(title).font(.system(size: 13, weight: .semibold)).foregroundStyle(box.name)
                    Text(details).font(.system(size: 11.5)).foregroundStyle(box.detail)
                }
                .lineLimit(whole ? 3 : 1).padding(.leading, 8).padding(.vertical, 4)
                Spacer(minLength: 6)
                if !count.isEmpty {
                    Text(count).font(.system(size: 11, weight: .semibold)).foregroundStyle(look.accent).fixedSize()
                        .padding(.horizontal, 7).frame(height: 18).background(look.tab, in: Capsule()).padding(.trailing, 7)
                }
            }
            .fixedSize(horizontal: false, vertical: true).background(box.back).clipShape(RoundedRectangle(cornerRadius: 9)).contentShape(Rectangle())
        }
    }
}

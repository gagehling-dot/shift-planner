import SwiftUI
import WidgetKit

struct Entry: TimelineEntry { let date: Date; let data: PlannerData; let shown: Shown }

struct Provider: TimelineProvider {
    func size(_ c: Context) -> String { c.family == .systemExtraLarge ? "xl" : "large" }

    func read(_ size: String, _ now: Date) -> Entry {
        let s = Shown.read(size, now), today = Day.start(now)
        let from = min(Day.add(s.month, -8), Day.add(s.from, -1), Day.add(today, -1)), to = max(Day.add(Day.addMonths(s.month, 1), 7), Day.add(s.from, 6), Day.add(today, 60))
        return Entry(date: now, data: Self.data(from, to, now), shown: s)
    }

    // What was read last, with some months to spare: a click on an arrow needn't read the calendar again.
    private static let lock = NSLock()
    nonisolated(unsafe) private static var kept: (data: PlannerData, from: Date, to: Date, at: Date)?
    static func data(_ from: Date, _ to: Date, _ now: Date) -> PlannerData {
        #if BENCH
        return .sample(now)
        #else
        lock.lock(); defer { lock.unlock() }
        // Two sizes asking at the same moment share one reading, too.
        if let k = kept, k.data.problem == nil, k.from <= from, k.to >= to, now.timeIntervalSince(k.at) < (Clicks.justNow ? 900 : 5) { return k.data }
        let a = Day.addMonths(from, -2), b = Day.addMonths(to, 4), data = PlannerData.load(from: a, to: b)
        kept = (data, a, b, now)
        return data
        #endif
    }

    func placeholder(in c: Context) -> Entry { Entry(date: .now, data: .sample(.now), shown: Shown(from: Day.start(.now), month: Day.month(.now))) }
    func getSnapshot(in c: Context, completion: @escaping (Entry) -> Void) {
        let e = read(size(c), .now)
        completion(c.isPreview && e.data.problem != nil ? placeholder(in: c) : e)
    }
    // Calendar read about every half hour, and when the app says so (CalendarWatch.swift); a new picture every 15 minutes moves the now line and countdowns.
    func getTimeline(in c: Context, completion: @escaping (Timeline<Entry>) -> Void) {
        let now = Date.now, first = read(size(c), now)
        let quarter = Date(timeIntervalSinceReferenceDate: (now.timeIntervalSinceReferenceDate / 900).rounded(.down) * 900 + 900)
        // After a click only the picture for now, so it's there quickly; the others follow at the next quarter hour.
        if Clicks.justNow { completion(Timeline(entries: [first], policy: .after(quarter))); return }
        let later = (0..<4).map { quarter.addingTimeInterval(Double($0) * 900) }.map { Entry(date: $0, data: first.data, shown: Shown.read(size(c), $0)) }
        completion(Timeline(entries: [first] + later, policy: .after(quarter.addingTimeInterval(900))))
    }
}

struct Frame: View {
    @Environment(\.widgetFamily) var family
    @Environment(\.colorScheme) var scheme
    @Environment(\.widgetRenderingMode) var mode
    let entry: Entry
    var freeTime = false, oldLarge = false

    var body: some View {
        let look = Look(dark: scheme == .dark, mono: mode != .fullColor)
        Group {
            switch family {
            case .systemExtraLarge: ExtraLarge(e: entry, look: look)
            case .systemLarge:
                if oldLarge { Message(text: "For this size, add “Shift Planner with tabs”", look: look).padding(16) } else { Large(e: entry, look: look) }
            case .systemMedium: Medium(e: entry, look: look)
            default: if freeTime { SmallFree(e: entry, look: look) } else { SmallShift(e: entry, look: look) }
            }
        }
        // Show a click at once, without macOS's soft fade.
        .contentTransition(.identity)
        .transaction { $0.animation = nil; $0.disablesAnimations = true }
        .containerBackground(look.card, for: .widget)
        // Small and medium open the planner wherever they're clicked. The larger ones have buttons, so there only plans in Next and ↗ do.
        .widgetURL(entry.data.problem != nil ? planner("help") : family == .systemLarge || family == .systemExtraLarge ? nil : planner("today"))
    }
}

// Sizes with buttons are widgets of their own: a click redraws every placed size of a widget, and if one fails, macOS shows none.
// So never take a size away from a kind that's in use. "shifts" once had a large size and macOS still asks for it:
// it stays, as a short note that takes no time to draw.
struct WideWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "shifts", provider: Provider()) { Frame(entry: $0, oldLarge: true) }
            .configurationDisplayName("Shift Planner")
            .description("Your next plans, 5 days and the month side by side (extra large).")
            .supportedFamilies([.systemExtraLarge, .systemLarge])
            .contentMarginsDisabled()
    }
}
struct NextWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "next", provider: Provider()) { Frame(entry: $0) }
            .configurationDisplayName("Next shift")
            .description("Your next shift or your next three plans.")
            .supportedFamilies([.systemSmall, .systemMedium])
            .contentMarginsDisabled()
    }
}
struct TabsWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "tabs", provider: Provider()) { Frame(entry: $0) }
            .configurationDisplayName("Shift Planner with tabs")
            .description("Next, 5 days and Month, one at a time.")
            .supportedFamilies([.systemLarge])
            .contentMarginsDisabled()
    }
}
struct FreeWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "free", provider: Provider()) { Frame(entry: $0, freeTime: true) }
            .configurationDisplayName("Free time")
            .description("How much free time is left today.")
            .supportedFamilies([.systemSmall])
            .contentMarginsDisabled()
    }
}
@main struct Widgets: WidgetBundle {
    var body: some Widget { WideWidget(); TabsWidget(); NextWidget(); FreeWidget() }
}

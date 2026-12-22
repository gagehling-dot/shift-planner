import SwiftUI
import WidgetKit

struct Entry: TimelineEntry { let date: Date; let data: PlannerData; let shown: Shown }

struct Provider: TimelineProvider {
    func size(_ c: Context) -> String { c.family == .systemExtraLarge ? "xl" : "large" }

    func read(_ size: String, _ now: Date) -> Entry {
        let s = Shown.read(size, now), today = Day.start(now), last = Day.add(Day.addMonths(s.month, 1), 7)
        let data = PlannerData.load(from: min(Day.add(s.month, -8), Day.add(today, -1), Day.add(s.from, -1)), to: max(last, Day.add(today, 60), Day.add(s.from, 6)))
        return Entry(date: now, data: data, shown: s)
    }

    func placeholder(in c: Context) -> Entry { Entry(date: .now, data: .sample(.now), shown: Shown(from: Day.start(.now), month: Day.month(.now))) }
    func getSnapshot(in c: Context, completion: @escaping (Entry) -> Void) {
        let e = read(size(c), .now)
        completion(c.isPreview && e.data.problem != nil ? placeholder(in: c) : e)
    }
    // Calendar read about once an hour; a new picture every 15 minutes moves the now line and countdowns.
    func getTimeline(in c: Context, completion: @escaping (Timeline<Entry>) -> Void) {
        let now = Date.now, first = read(size(c), now)
        let quarter = Date(timeIntervalSinceReferenceDate: (now.timeIntervalSinceReferenceDate / 900).rounded(.down) * 900 + 900)
        let later = (0..<5).map { quarter.addingTimeInterval(Double($0) * 900) }.map { Entry(date: $0, data: first.data, shown: Shown.read(size(c), $0)) }
        completion(Timeline(entries: [first] + later, policy: .after(quarter.addingTimeInterval(2700))))
    }
}

struct Frame: View {
    @Environment(\.widgetFamily) var family
    @Environment(\.colorScheme) var scheme
    @Environment(\.widgetRenderingMode) var mode
    let entry: Entry
    var freeTime = false

    var body: some View {
        let look = Look(dark: scheme == .dark, mono: mode != .fullColor)
        Group {
            switch family {
            case .systemExtraLarge: ExtraLarge(e: entry, look: look)
            case .systemLarge: Large(e: entry, look: look)
            case .systemMedium: Medium(e: entry, look: look)
            default: if freeTime { SmallFree(e: entry, look: look) } else { SmallShift(e: entry, look: look) }
            }
        }
        .containerBackground(look.card, for: .widget)
        .widgetURL(planner(entry.data.problem == nil ? "today" : "help"))
    }
}

struct ShiftWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "shifts", provider: Provider()) { Frame(entry: $0) }
            .configurationDisplayName("Shift Planner")
            .description("Your next shifts and plans, the coming days and the month.")
            .supportedFamilies([.systemSmall, .systemMedium, .systemLarge, .systemExtraLarge])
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
    var body: some Widget { ShiftWidget(); FreeWidget() }
}

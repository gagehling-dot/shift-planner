// Draws the widget's sizes with example data as PNGs: mac/build.sh test
import AppKit
import SwiftUI

@main struct Render {
    @MainActor static func main() throws {
        let dir = CommandLine.arguments[1], now = Day.at(Day.parse("2026-12-22")!, 14 * 60)
        var data = PlannerData.sample(now)
        data.holidays = ["2026-12-25", "2026-12-26"]
        data.items.append(Item(title: "Dentist", begin: Day.at(Day.add(Day.start(now), 6), 600), end: Day.at(Day.add(Day.start(now), 6), 660), color: RGB(0xea580c)))
        data.items.append(Item(title: "🌴 Urlaub", begin: Day.add(Day.start(now), 8), end: Day.add(Day.start(now), 10), allDay: true, busy: false, color: PlannerData.sage))
        // November has six weeks: the tightest month. With two shifts in a day, home office, and many events.
        let nov = Day.parse("2026-11-09")!, blue = RGB(0x33466e)
        for (n, title, a, b, shift, c) in [(0, "Frühdienst", 7, 13, true, blue), (0, "Nachtdienst", 20, 32, true, blue), (0, "Gym", 15, 16, false, RGB(0x16a34a)), (1, "Normal", 9, 15, true, blue),
            (1, "Gym", 16, 17, false, RGB(0x16a34a)), (1, "Dinner", 18, 19, false, RGB(0xdb2777)), (1, "Shop", 19, 20, false, RGB(0xea580c)), (1, "Call", 20, 21, false, RGB(0xea580c)), (2, "Normal", 9, 15, true, blue)] {
            data.items.append(Item(title: title, begin: Day.at(Day.add(nov, n), a * 60), end: Day.at(Day.add(nov, n + b / 24), b % 24 * 60), shift: shift, color: c))
        }
        for n in [1, 3] { data.items.append(Item(title: "🏠 Home office", begin: Day.add(nov, n), end: Day.add(nov, n + 1), allDay: true, busy: false, color: PlannerData.sage)) }
        data.sort()
        for (name, dark, mono) in [("light", false, false), ("dark", true, false), ("mono", true, true)] {
            let look = Look(dark: dark, mono: mono), today = Day.start(now)
            func entry(_ tab: String, _ n: Int = 0) -> Entry { Entry(date: now, data: data, shown: Shown(tab: tab, from: Day.add(today, n), month: Day.month(n < 0 ? nov : now))) }
            func card(_ v: some View, _ w: CGFloat, _ h: CGFloat) -> some View {
                v.frame(width: w, height: h).background(mono ? Color.white.opacity(0.08) : look.card).clipShape(RoundedRectangle(cornerRadius: 22))
            }
            let sheet = VStack(alignment: .leading, spacing: 14) {
                card(ExtraLarge(e: entry(""), look: look), 704, 344)
                card(ExtraLarge(e: entry("", 5), look: look), 704, 344)
                HStack(spacing: 14) { card(Large(e: entry("Next"), look: look), 344, 344); card(Large(e: entry("Month"), look: look), 344, 344) }
                HStack(spacing: 14) { card(Large(e: entry("5 days"), look: look), 344, 344); card(Large(e: entry("5 days", 5), look: look), 344, 344) }
                HStack(spacing: 14) { card(MonthGrid(e: entry("", -43), look: look, size: "xl", moves: true).padding(15), 202, 344); card(Large(e: entry("Month", -43), look: look), 344, 344) }
                HStack(spacing: 14) {
                    card(Medium(e: entry(""), look: look), 344, 164)
                    card(SmallShift(e: entry(""), look: look), 164, 164); card(SmallFree(e: entry(""), look: look), 164, 164)
                }
            }
            .padding(20).background(Color(RGB(mono ? 0x33514c : dark ? 0x24443f : 0xa9c2b8))).environment(\.colorScheme, dark ? .dark : .light)
            let r = ImageRenderer(content: sheet)
            r.scale = 1.6
            let png = NSBitmapImageRep(cgImage: r.cgImage!).representation(using: .png, properties: [:])!
            try png.write(to: URL(fileURLWithPath: "\(dir)/\(name).png"))
        }
    }
}
struct Entry { let date: Date; let data: PlannerData; let shown: Shown }
/// Pictures can't show real links, so this stands in for them here.
struct Link<Label: View>: View {
    let destination: URL
    @ViewBuilder let label: () -> Label
    var body: some View { label() }
}

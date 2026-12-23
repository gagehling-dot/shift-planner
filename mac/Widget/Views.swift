import AppIntents
import SwiftUI

/// The planner on a day ("2026-12-24"), "today", or "help" for the small window. The Mac app passes it on to the browser.
func planner(_ day: String) -> URL { URL(string: "shiftplanner://day/\(day)")! }

private func sys(_ size: CGFloat, _ weight: Font.Weight = .regular) -> Font { .system(size: size, weight: weight) }

struct Message: View {
    let text: String, look: Look
    var body: some View {
        Text(text).font(sys(12)).foregroundStyle(look.muted).multilineTextAlignment(.center).frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

struct DateHead: View {
    let now: Date, look: Look
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(Day.text(now, "EEEE")).font(sys(11, .semibold)).foregroundStyle(look.accent)
            Text(Day.text(now, "d")).font(sys(30)).foregroundStyle(look.ink)
        }
    }
}

/// Lies behind the larger sizes: a click that misses a button does nothing (macOS would open the app).
struct Backstop: View {
    let size: String
    var body: some View {
        Button(intent: ShowIntent(size, "", "")) { Color.white.opacity(0.001).contentShape(Rectangle()) }.buttonStyle(.plain).accessibilityHidden(true)
    }
}

// ---------- Next ----------
struct RowView: View {
    let row: PlannerData.Row, look: Look
    var prefix = ""
    static let height: CGFloat = 33
    var body: some View {
        let b = look.box(row.item.color, shift: row.item.shift)
        Link(destination: planner(Day.key(row.day))) {
            HStack(spacing: 5) {
                Capsule().fill(b.bar).frame(width: 3).padding(.vertical, 5)
                VStack(alignment: .leading, spacing: 0) {
                    HStack(spacing: 4) {
                        Text(row.item.title).font(sys(12, .semibold)).foregroundStyle(b.name)
                        Spacer(minLength: 0)
                        Text(row.count).font(sys(11, .semibold)).foregroundStyle(b.name).fixedSize()
                    }
                    Text(prefix + row.details).font(sys(11)).monospacedDigit().foregroundStyle(b.detail)
                }
                .lineLimit(1)
            }
            .padding(.leading, 5).padding(.trailing, 7)
            .frame(height: Self.height)
            .background(b.back, in: RoundedRectangle(cornerRadius: 7))
        }
    }
}

func dayTitle(_ d: Date, _ now: Date) -> String {
    switch Day.between(now, d) { case 0: "Today"; case 1: "Tomorrow"; default: Day.text(d, "EEE d MMM") }
}

struct NextList: View {
    let e: Entry, look: Look, room: CGFloat
    /// As many whole rows as fit, each new day with its title.
    private var rows: [(row: PlannerData.Row, title: String?)] {
        var left = room + 4, last: Date?, out: [(PlannerData.Row, String?)] = []
        for r in e.data.next(e.date) {
            let title = r.day != last
            left -= RowView.height + 4 + (title ? 18 + (last == nil ? 0 : 3) : 0)
            if left < 0 { break }
            out.append((r, title ? dayTitle(r.day, e.date) : nil))
            last = r.day
        }
        return out
    }
    var body: some View {
        let rows = rows
        VStack(alignment: .leading, spacing: 4) {
            if rows.isEmpty { Text("Nothing planned").font(sys(12)).foregroundStyle(look.muted) }
            ForEach(rows.indices, id: \.self) { n in
                if let t = rows[n].title { Text(t).font(sys(11, .semibold)).foregroundStyle(look.muted).frame(height: 14).padding(.top, n == 0 ? 0 : 3) }
                RowView(row: rows[n].row, look: look)
            }
            Spacer(minLength: 0)
        }
    }
}

// ---------- 5 days ----------
struct NavButton: View {
    let text: String, name: String, intent: ShowIntent, look: Look
    var body: some View {
        Button(intent: intent) {
            Text(text).font(sys(11, .medium)).foregroundStyle(look.ink).padding(.horizontal, 10).frame(height: 22).background(look.fill, in: Capsule()).contentShape(Rectangle())
        }
        .buttonStyle(.plain).accessibilityLabel(name)
    }
}

struct FiveDays: View {
    let e: Entry, look: Look, size: String
    private var days: [Date] { (0..<5).map { Day.add(e.shown.from, $0) } }
    private var title: String {
        let a = days[0], b = days[4]
        return Day.text(a, Day.month(a) == Day.month(b) ? "d" : "d MMM") + " – " + Day.text(b, "d MMM")
    }
    private func move(_ n: Int) -> ShowIntent { ShowIntent(size, "from", Day.key(Day.add(e.shown.from, n))) }

    var body: some View {
        VStack(spacing: 5) {
            HStack(spacing: 4) {
                Text(title).font(sys(13, .semibold)).foregroundStyle(look.ink)
                Link(destination: planner(Day.key(days[0]))) {
                    Image(systemName: "arrow.up.right").font(sys(9, .semibold)).foregroundStyle(look.muted).frame(width: 20, height: 20).contentShape(Rectangle())
                }
                .accessibilityLabel("Open these days in the planner")
                Spacer(minLength: 0)
                NavButton(text: "‹", name: "Earlier", intent: move(-5), look: look)
                NavButton(text: "Today", name: "Today", intent: ShowIntent(size, "from", Day.key(e.date)), look: look)
                NavButton(text: "›", name: "Later", intent: move(5), look: look)
            }
            HStack(spacing: 4) {
                Color.clear.frame(width: 16, height: 1)
                ForEach(0..<5, id: \.self) { n in let d = days[n]; head(d) }
            }
            GeometryReader { g in
                HStack(spacing: 4) {
                    ZStack(alignment: .topTrailing) {
                        ForEach([9, 12, 15, 18, 21], id: \.self) { h in
                            Text("\(h)").font(sys(10)).foregroundStyle(look.muted).frame(width: 16, height: 12, alignment: .trailing)
                                .offset(y: DayColumn.y(h * 60, g.size.height) - 6)
                        }
                    }
                    .frame(width: 16, height: g.size.height, alignment: .topTrailing)
                    ForEach(0..<5, id: \.self) { n in let d = days[n];
                        DayColumn(e: e, look: look, day: d, width: (g.size.width - 36) / 5, height: g.size.height)
                    }
                }
            }
            HStack(spacing: 4) {
                Color.clear.frame(width: 16, height: 1)
                ForEach(0..<5, id: \.self) { n in let d = days[n];
                    Text(PlannerData.half(e.data.free(d, now: e.date)) + "h").font(sys(11, .semibold)).foregroundStyle(look.accent).frame(maxWidth: .infinity)
                        .accessibilityLabel(PlannerData.half(e.data.free(d, now: e.date)) + " hours free")
                }
            }
        }
    }

    private func head(_ d: Date) -> some View {
        let today = d == Day.start(e.date)
        return VStack(spacing: 1) {
            Text(Day.text(d, "EEE")).font(sys(11)).foregroundStyle(look.muted)
            DayNumber(day: d, today: today, size: 22, text: 14, look: look)
        }
        .frame(maxWidth: .infinity)
    }
}

/// The number of a day; today in a filled circle.
struct DayNumber: View {
    let day: Date, today: Bool, size: CGFloat, text: CGFloat, look: Look
    var body: some View {
        Text("\(Day.number(day))").font(sys(text, today ? .semibold : .regular)).lineLimit(1).fixedSize()
            .foregroundStyle(!today || look.mono ? look.ink : look.dark ? Color(RGB(0x14201a)) : .white)
            .frame(width: size, height: size)
            .background { if today { Circle().fill(look.mono ? .white.opacity(0.3) : look.accent) } }
    }
}

struct DayColumn: View {
    let e: Entry, look: Look, day: Date, width, height: CGFloat
    static let first = 6 * 60, last = 24 * 60
    static func y(_ minute: Int, _ height: CGFloat) -> CGFloat { height * CGFloat(minute - first) / CGFloat(last - first) }

    struct Placed { var item: Item; var start, end: Int; var lane = 0, lanes = 1 }

    // Side by side when plans overlap. Shifts and events are placed apart: events lie on top of shifts.
    private func place(_ shifts: Bool) -> [Placed] {
        let least = shifts ? 15 : Int((14 / height * CGFloat(Self.last - Self.first)).rounded(.up)) // tall enough for a name
        var out: [Placed] = [], ends: [Int] = [], groupStart = 0
        func close() { for k in groupStart..<out.count { out[k].lanes = max(1, ends.count) }; groupStart = out.count; ends = [] }
        for i in e.data.on(day) where i.shift == shifts && PlannerData.minute(day, i.end) > Self.first {
            let a = min(max(PlannerData.minute(day, i.begin), Self.first), Self.last - least), b = max(PlannerData.minute(day, i.end), a + least)
            if a >= (ends.max() ?? 0) { close() }
            let lane = ends.firstIndex { $0 <= a } ?? ends.count
            if lane == ends.count { ends.append(b) } else { ends[lane] = b }
            out.append(Placed(item: i, start: a, end: b, lane: lane))
        }
        close()
        return out
    }

    var body: some View {
        let shifts = place(true), events = place(false), isToday = day == Day.start(e.date), now = PlannerData.minute(day, e.date)
        let label = e.data.label(day)
        ZStack(alignment: .topLeading) {
            Rectangle().fill(isToday ? look.today : look.fill)
            ForEach([12, 18], id: \.self) { h in Rectangle().fill(look.line).frame(height: 1).offset(y: Self.y(h * 60, height)) }
            if !label.isEmpty, !(shifts + events).contains(where: { $0.start < Self.first + 75 }) {
                Text(label).font(sys(10)).foregroundStyle(look.muted).lineLimit(1).frame(width: width - 4).offset(x: 2, y: 4)
            }
            ForEach(shifts.indices, id: \.self) { n in box(shifts[n], 2, below: events.filter { $0.start > shifts[n].start }.map(\.start).min()) }
            ForEach(events.indices, id: \.self) { n in box(events[n], shifts.contains { $0.start < events[n].end && $0.end > events[n].start } ? 7 : 2) }
            if isToday, now >= Self.first {
                Rectangle().fill(look.now).frame(height: 1.5).overlay(alignment: .leading) { Circle().fill(look.now).frame(width: 6, height: 6) }
                    .offset(y: Self.y(now, height) - 0.75)
            }
        }
        .frame(width: width, height: height)
        .clipShape(RoundedRectangle(cornerRadius: 8))
    }

    private func box(_ p: Placed, _ inset: CGFloat, below: Int? = nil) -> some View {
        let b = look.box(p.item.color, shift: p.item.shift), w = (width - 2 - inset) / CGFloat(p.lanes)
        let top = Self.y(p.start, height), tall = max(Self.y(p.end, height) - top - 1, 4)
        let early = p.item.begin < day, late = p.item.end > Day.add(day, 1)
        // A shift's text stays above an event lying on it.
        let room = below.map { min(tall, Self.y($0, height) - top) } ?? tall
        let shape = UnevenRoundedRectangle(topLeadingRadius: early ? 0 : 6, bottomLeadingRadius: late ? 0 : 6, bottomTrailingRadius: late ? 0 : 6, topTrailingRadius: early ? 0 : 6)
        return Group {
            HStack(alignment: .top, spacing: 3) {
                Capsule().fill(b.bar).frame(width: 2.5).padding(.vertical, 3)
                VStack(alignment: .leading, spacing: 0) {
                    if room >= 11 { Text(short(p.item)).font(sys(11, .semibold)).lineLimit(room >= 46 && short(p.item).contains(" ") ? 2 : 1).minimumScaleFactor(0.75).foregroundStyle(b.name) }
                    if room >= 32 { Text(when(p.item, early, late)).font(sys(10)).lineLimit(1).minimumScaleFactor(0.8).foregroundStyle(b.detail) }
                }
                .frame(maxWidth: .infinity, maxHeight: room < 32 ? min(room, tall) : nil, alignment: .leading).padding(.top, room < 32 ? 0 : 3)
            }
            .padding(.leading, 3).padding(.trailing, 1)
            .frame(width: max(w - (p.lanes > 1 ? 1 : 0), 4), height: tall, alignment: .topLeading)
            .background { ZStack { if inset > 2 && !look.mono { shape.fill(look.card).padding(-1) }; shape.fill(b.back) } }
            .clipShape(shape.inset(by: -1))
        }
        .offset(x: inset + CGFloat(p.lane) * w, y: top)
    }

    // "Nachtdienst" → "Nacht": the columns are narrow.
    private func short(_ i: Item) -> String { i.shift && i.title.count > 8 && i.title.hasSuffix("dienst") ? String(i.title.dropLast(6)) : i.title }
    private func clock(_ t: Date) -> String { Day.text(t, Day.cal.component(.minute, from: t) == 0 ? "H" : "H:mm") }
    private func when(_ i: Item, _ early: Bool, _ late: Bool) -> String {
        early ? "to \(clock(i.end))" : late ? "from \(clock(i.begin))" : "\(clock(i.begin))–\(clock(i.end))"
    }
}

// ---------- Month ----------
struct MonthGrid: View {
    let e: Entry, look: Look, size: String
    let moves: Bool // the 5 days are next to it (extra large): show which days they are

    var body: some View {
        let m = e.shown.month, first = Day.monday(m), weeks = Day.between(first, Day.add(Day.addMonths(m, 1), -1)) / 7 + 1
        VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 4) {
                Text(Day.text(m, Day.cal.component(.year, from: m) == Day.cal.component(.year, from: e.date) ? "MMMM" : "MMM yyyy")).font(sys(13, .semibold)).foregroundStyle(look.ink)
                Spacer(minLength: 0)
                NavButton(text: "‹", name: "Month before", intent: ShowIntent(size, "month", Day.key(Day.addMonths(m, -1))), look: look)
                NavButton(text: "›", name: "Next month", intent: ShowIntent(size, "month", Day.key(Day.addMonths(m, 1))), look: look)
            }
            GeometryReader { g in days(m, first, weeks, g.size) }
            if !e.data.kinds.isEmpty { legend }
        }
    }

    private var legend: some View {
        // Only as many categories as fit on one line (about 5 points a letter).
        var room = moves ? 172.0 : 314.0
        let shown = e.data.kinds.prefix { room -= Double($0.name.count) * 5.4 + 16; return room > -8 }
        return HStack(spacing: 8) {
            ForEach(Array(shown.enumerated()), id: \.offset) { _, k in
                HStack(spacing: 3) {
                    Circle().fill(look.dot(k.color)).frame(width: 5, height: 5)
                    Text(k.name).font(sys(10)).foregroundStyle(look.muted).lineLimit(1).fixedSize()
                }
            }
        }
        .opacity(look.mono ? 0 : 1)
    }

    // Like the month in the app: a box for each day, the date at the top, shifts as a bar at the bottom, a dot for each event.
    // Everything has a fixed place: with stacks, working out 42 days took most of the time after a click.
    private func days(_ m: Date, _ first: Date, _ weeks: Int, _ size: CGSize) -> some View {
        let gap: CGFloat = 3, w = (size.width - gap * 6) / 7, top: CGFloat = 15, h = (size.height - top - CGFloat(weeks - 1) * gap) / CGFloat(weeks)
        func place(_ n: Int) -> CGRect { CGRect(x: CGFloat(n % 7) * (w + gap), y: top + CGFloat(n / 7) * (h + gap), width: w, height: h) }
        // All boxes of a kind are one shape, which is quicker than one for each day.
        func boxes(_ which: (Date) -> Bool) -> Path {
            Path { p in
                for n in 0..<weeks * 7 where which(Day.add(first, n)) {
                    p.addRoundedRect(in: place(n).insetBy(dx: 0.5, dy: 0.5), cornerSize: CGSize(width: 6, height: 6), style: .continuous)
                }
            }
        }
        let now = Day.start(e.date), inMonth = { (d: Date) in Day.month(d) == m }
        let shown = { (d: Date) in moves && d >= e.shown.from && d < Day.add(e.shown.from, 5) }
        return ZStack(alignment: .topLeading) {
            boxes(inMonth).fill(look.day)
            boxes { inMonth($0) && e.data.holidays.contains(Day.key($0)) }.fill(look.today)
            boxes(shown).fill(look.shown)
            boxes(inMonth).stroke(look.edge, lineWidth: 1)
            boxes { inMonth($0) && $0 == now }.stroke(look.accent, lineWidth: 2)
            ForEach(0..<7, id: \.self) { n in
                Text(String(Array("MTWTFSS")[n])).font(sys(10, .semibold)).foregroundStyle(look.muted).frame(width: w, height: 12).offset(x: CGFloat(n) * (w + gap))
            }
            ForEach(0..<weeks * 7, id: \.self) { n in
                cell(Day.add(first, n), m, w, h).frame(width: w, height: h, alignment: .topLeading).offset(x: place(n).minX, y: place(n).minY)
            }
            // Each button costs time to draw, so there are two a week: Mon–Wed shows Monday to Friday, Thu–Sun shows
            // Wednesday to Sunday. The clicked day is always among the 5.
            ForEach(0..<weeks * 2, id: \.self) { n in
                let late = n % 2 == 1, from = Day.add(first, n / 2 * 7 + (late ? 2 : 0))
                Button(intent: ShowIntent(self.size, moves ? "from" : "day", Day.key(from))) {
                    Color.white.opacity(0.001).frame(width: (w + gap) * (late ? 4 : 3), height: h + gap).contentShape(Rectangle())
                }
                .buttonStyle(.plain).accessibilityLabel("Show 5 days from " + Day.text(from, "d MMMM"))
                .offset(x: late ? (w + gap) * 3 : 0, y: top + CGFloat(n / 2) * (h + gap))
            }
        }
        .frame(width: size.width, height: size.height, alignment: .topLeading)
    }

    private func cell(_ d: Date, _ m: Date, _ w: CGFloat, _ h: CGFloat) -> some View {
        // Only what starts on this day: a night shift belongs to its first day.
        let out = Day.month(d) != m, starts = out ? [] : e.data.on(d).filter { $0.begin >= d }, shifts = starts.filter(\.shift), urlaub = !out && e.data.isUrlaub(d)
        let today = d == Day.start(e.date), home = !out && e.data.isHome(d)
        let bars = urlaub ? [("🌴", PlannerData.urlaub)] : shifts.prefix(2).map { (e.data.code($0), $0.color) }
        // Large: dots beside the date, two shifts side by side. Extra large is narrow: dots below the date, two shifts below each other.
        let wide = w > 34, two = bars.count > 1
        // Home office: a house in the shift's bar, or in its place without a shift; with no room there, before the dots.
        let inBar = home && (bars.isEmpty || wide && !two), house = home && !inBar && (wide || !two)
        let dots = Array(starts.filter { !$0.shift }.prefix(!wide && two ? 0 : house ? 1 : 3))
        let marks = dots.count + (house ? 1 : 0), left = wide ? w - 4 - CGFloat(marks * 7 - 2) : (w - CGFloat(marks * 7 - 2)) / 2, low: CGFloat = wide ? 7 : 17
        let barH: CGFloat = two && !wide ? min(13, (h - 19) / 2) : 15, barW = two && wide ? (w - 7) / 2 : w - 5
        return ZStack(alignment: .topLeading) {
            Text("\(Day.number(d))").font(sys(11, today ? .bold : .medium)).foregroundStyle(out ? look.muted : today ? look.accent : look.ink).lineLimit(1).fixedSize()
                .frame(width: wide ? nil : w, height: 13).offset(x: wide ? 5 : 0, y: 3)
            ForEach(bars.indices, id: \.self) { n in
                bar(bars[n].0, bars[n].1, barW, barH, home: inBar)
                    .offset(x: 2.5 + (wide ? CGFloat(n) * (barW + 2) : 0), y: h - 2.5 - barH - (wide ? 0 : CGFloat(bars.count - 1 - n) * (barH + 1)))
            }
            if inBar && bars.isEmpty { Image(systemName: "house.fill").font(sys(9)).foregroundStyle(look.muted).frame(width: barW, height: barH).offset(x: 2.5, y: h - 2.5 - barH) }
            if house { Image(systemName: "house.fill").font(sys(7)).foregroundStyle(look.muted).frame(width: 6, height: 6).offset(x: left - 1, y: low) }
            ForEach(dots.indices, id: \.self) { n in
                Circle().fill(look.dot(dots[n].color)).frame(width: 5, height: 5).offset(x: left + CGFloat(n + marks - dots.count) * 7, y: low)
            }
        }
        .accessibilityElement(children: .ignore).accessibilityLabel(([Day.text(d, "d MMMM")] + (urlaub ? ["Urlaub"] : []) + (home ? ["Home office"] : []) + starts.map(\.title)).joined(separator: ", "))
    }

    private func bar(_ s: String, _ c: RGB, _ w: CGFloat, _ h: CGFloat, home: Bool) -> some View {
        let b = look.box(c, shift: true), text = home ? Text("\(Image(systemName: "house.fill")) ").font(sys(7.5)) : Text("")
        return Text("\(text)\(Text(s).font(sys(s.count > 2 ? 8 : h < 13 ? 9 : 10.5, .semibold)))").lineLimit(1).foregroundStyle(b.name).frame(width: w, height: h).background(b.back, in: RoundedRectangle(cornerRadius: 4))
    }
}

// ---------- the sizes ----------
struct ExtraLarge: View {
    let e: Entry, look: Look
    var body: some View {
        if let p = e.data.problem { Message(text: p, look: look).padding(16) } else {
            GeometryReader { g in
                HStack(alignment: .top, spacing: 18) {
                    VStack(alignment: .leading, spacing: 9) {
                        HStack(alignment: .bottom, spacing: 9) {
                            DateHead(now: e.date, look: look)
                            VStack(alignment: .leading, spacing: 0) {
                                Text(PlannerData.half(e.data.free(Day.start(e.date), now: e.date)) + "h free").font(sys(11, .semibold)).foregroundStyle(look.ink)
                                Text("left today").font(sys(11)).foregroundStyle(look.muted)
                            }
                            .padding(.bottom, 4)
                        }
                        .frame(height: 50)
                        NextList(e: e, look: look, room: g.size.height - 59)
                    }
                    .frame(width: g.size.width * 0.245)
                    FiveDays(e: e, look: look, size: "xl")
                    MonthGrid(e: e, look: look, size: "xl", moves: true).frame(width: g.size.width * 0.255)
                }
            }
            .padding(15).background { Backstop(size: "xl") }
        }
    }
}

struct Large: View {
    let e: Entry, look: Look
    var body: some View {
        if let p = e.data.problem { Message(text: p, look: look).padding(16) } else {
            VStack(spacing: 9) {
                HStack(spacing: 0) {
                    ForEach(["Next", "5 days", "Month"], id: \.self) { t in
                        let on = t == e.shown.tab
                        Button(intent: ShowIntent("large", "tab", t)) {
                            Text(t).font(sys(12, on ? .semibold : .medium)).foregroundStyle(look.ink).frame(maxWidth: .infinity).frame(height: 22)
                                .background { if on { RoundedRectangle(cornerRadius: 7).fill(look.tab) } }.contentShape(Rectangle())
                        }
                        .buttonStyle(.plain).accessibilityAddTraits(on ? .isSelected : [])
                    }
                }
                .padding(2).background(look.fill, in: RoundedRectangle(cornerRadius: 9))
                switch e.shown.tab {
                case "Next": GeometryReader { g in NextList(e: e, look: look, room: g.size.height) }
                case "Month": MonthGrid(e: e, look: look, size: "large", moves: false)
                default: FiveDays(e: e, look: look, size: "large")
                }
            }
            .transition(.identity)
            .padding(15).background { Backstop(size: "large") }
        }
    }
}

struct Medium: View {
    let e: Entry, look: Look
    var body: some View {
        if let p = e.data.problem { Message(text: p, look: look).padding(16) } else {
            let rows = Array(e.data.next(e.date).prefix(3))
            HStack(spacing: 14) {
                VStack(alignment: .leading, spacing: 0) {
                    DateHead(now: e.date, look: look)
                    Spacer(minLength: 0)
                    Text(PlannerData.half(e.data.free(Day.start(e.date), now: e.date)) + "h free").font(sys(13, .semibold)).foregroundStyle(look.ink)
                    Text("left today").font(sys(11)).foregroundStyle(look.muted)
                }
                .frame(width: 84, alignment: .leading)
                VStack(spacing: 5) {
                    if rows.isEmpty { Text("Nothing planned").font(sys(12)).foregroundStyle(look.muted) }
                    ForEach(rows.indices, id: \.self) { n in RowView(row: rows[n], look: look, prefix: dayTitle(rows[n].day, e.date) + " · ") }
                }
                .frame(maxWidth: .infinity)
            }
            .padding(15)
        }
    }
}

struct Huge: View {
    let title: String, value: String, unit: String, look: Look
    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title).font(sys(11, .semibold)).foregroundStyle(look.accent)
            HStack(alignment: .firstTextBaseline, spacing: 4) {
                Text(value).font(sys(36, .medium))
                Text(unit).font(sys(16, .medium))
            }
            .foregroundStyle(look.ink).lineLimit(1).minimumScaleFactor(0.7)
        }
    }
}

struct SmallShift: View {
    let e: Entry, look: Look
    private func wait(_ t: Date) -> (String, String) {
        let m = Int((t.timeIntervalSince(e.date) / 60).rounded())
        if m < 60 { return ("\(m)", "min") }
        if m < 48 * 60 { return ("\(Int((Double(m) / 60).rounded()))", "h") }
        return ("\(Day.between(e.date, t))", "days")
    }
    var body: some View {
        if let p = e.data.problem { Message(text: p, look: look).padding(14) } else {
            VStack(alignment: .leading, spacing: 0) {
                if let s = e.data.nextShift(e.date) {
                    let w = wait(s.begin), b = look.box(s.color, shift: true)
                    Huge(title: "Next shift", value: w.0, unit: w.1, look: look)
                    Spacer(minLength: 0)
                    HStack(spacing: 5) {
                        Capsule().fill(b.bar).frame(width: 3).padding(.vertical, 5)
                        VStack(alignment: .leading, spacing: 0) {
                            Text(s.title).font(sys(12, .semibold)).foregroundStyle(b.name)
                            Text("\(dayTitle(Day.start(s.begin), e.date)) \(Day.text(s.begin, "HH:mm"))").font(sys(11)).foregroundStyle(b.detail)
                            if !s.place.isEmpty { Text(s.place).font(sys(11)).foregroundStyle(b.detail) }
                        }
                        .lineLimit(1).minimumScaleFactor(0.8).frame(maxWidth: .infinity, alignment: .leading)
                    }
                    .padding(.horizontal, 5).frame(height: 50).background(b.back, in: RoundedRectangle(cornerRadius: 8))
                } else {
                    Huge(title: "Next shift", value: "None", unit: "", look: look)
                    Spacer(minLength: 0)
                    Text("No shift in the next weeks").font(sys(11)).foregroundStyle(look.muted)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading).padding(15)
        }
    }
}

struct SmallFree: View {
    let e: Entry, look: Look
    var body: some View {
        if let p = e.data.problem { Message(text: p, look: look).padding(14) } else {
            let today = Day.start(e.date), next = e.data.next(e.date).first { !$0.item.allDay && $0.item.begin > e.date }
            VStack(alignment: .leading, spacing: 0) {
                Huge(title: "Free today", value: PlannerData.half(e.data.free(today, now: e.date)), unit: "h left", look: look)
                Spacer(minLength: 0)
                GeometryReader { g in
                    let x = { (m: Int) in g.size.width * CGFloat(max(m, 360) - 360) / 1080 }
                    ZStack(alignment: .leading) {
                        look.fill
                        ForEach(Array(e.data.on(today).enumerated()), id: \.offset) { _, i in
                            let a = x(PlannerData.minute(today, i.begin)), b = x(PlannerData.minute(today, i.end))
                            Rectangle().fill(look.mono ? .white.opacity(i.shift ? 0.7 : 0.4) : look.dot(i.color).opacity(0.8)).frame(width: max(b - a, 0)).offset(x: a)
                        }
                        Rectangle().fill(look.now).frame(width: 2).offset(x: x(PlannerData.minute(today, e.date)))
                    }
                }
                .frame(height: 14).clipShape(RoundedRectangle(cornerRadius: 5))
                HStack { Text("6"); Spacer(); Text("12"); Spacer(); Text("18"); Spacer(); Text("24") }.font(sys(10)).foregroundStyle(look.muted).padding(.top, 2)
                Group {
                    if let next {
                        Text("\(Text(next.item.title).fontWeight(.semibold).foregroundStyle(look.ink)) \(Text(next.day == today ? "at \(Day.text(next.item.begin, "HH:mm"))" : dayTitle(next.day, e.date)).foregroundStyle(look.muted))")
                    } else { Text("Nothing planned").foregroundStyle(look.muted) }
                }
                .font(sys(11)).lineLimit(1).padding(.top, 6)
            }
            .frame(maxWidth: .infinity, alignment: .leading).padding(15)
        }
    }
}

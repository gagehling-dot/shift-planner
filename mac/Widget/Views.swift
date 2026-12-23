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
    var prefix = "", time = false // time: when it begins in a column of its own, and the place
    static let height: CGFloat = 35
    var body: some View {
        let b = look.box(row.item.color, shift: row.item.shift)
        Link(destination: planner(Day.key(row.day))) {
            HStack(spacing: 7) {
                if time { Text(row.item.allDay ? "" : Day.text(row.item.begin, "HH:mm")).font(sys(11)).monospacedDigit().foregroundStyle(look.muted).frame(width: 32, alignment: .trailing) }
                HStack(spacing: 0) {
                    Rectangle().fill(b.edge).frame(width: row.item.shift ? 0 : 3)
                    VStack(alignment: .leading, spacing: 0) {
                        Text(row.item.title).font(sys(12.5, .semibold)).foregroundStyle(b.name)
                        Text(prefix + row.details + (time && !row.item.place.isEmpty ? " · " + row.item.place : "")).font(sys(11)).foregroundStyle(b.detail)
                    }
                    .lineLimit(1).padding(.leading, 8)
                    Spacer(minLength: 4)
                    if !row.count.isEmpty {
                        Text(row.count).font(sys(11, .semibold)).foregroundStyle(look.accent).lineLimit(1).fixedSize()
                            .padding(.horizontal, 7).frame(height: 18).background(look.tab, in: Capsule()).padding(.trailing, 7)
                    }
                }
                .frame(height: Self.height).background(b.back).clipShape(RoundedRectangle(cornerRadius: 9))
            }
        }
    }
}

func dayTitle(_ d: Date, _ now: Date) -> String {
    switch Day.between(now, d) { case 0: "Today"; case 1: "Tomorrow"; default: Day.text(d, "EEE d MMM") }
}

struct NextList: View {
    let e: Entry, look: Look, room: CGFloat
    var time = false
    /// As many whole rows as fit, each new day with its title.
    private var rows: [(row: PlannerData.Row, title: String?)] {
        var left = room + 4, last: Date?, out: [(PlannerData.Row, String?)] = []
        for r in e.data.next(e.date) {
            let title = r.day != last
            left -= RowView.height + 4 + (title ? 18 + (last == nil ? 0 : 3) : 0)
            if left < 0 { break }
            out.append((r, title ? name(r.day) : nil))
            last = r.day
        }
        return out
    }
    private func name(_ d: Date) -> String {
        (Day.between(e.date, d) < 2 ? dayTitle(d, e.date) + " · " : "") + Day.text(d, "EEE d MMM") + (e.data.isHome(d) ? "  🏠" : "")
    }
    var body: some View {
        let rows = rows
        VStack(alignment: .leading, spacing: 4) {
            if rows.isEmpty { Text("Nothing planned").font(sys(12)).foregroundStyle(look.muted) }
            ForEach(rows.indices, id: \.self) { n in
                if let t = rows[n].title { Text(t).font(sys(11, .semibold)).foregroundStyle(look.muted).lineLimit(1).frame(height: 14).padding(.top, n == 0 ? 0 : 3) }
                RowView(row: rows[n].row, look: look, time: time)
            }
            Spacer(minLength: 0)
        }
    }
}

// ---------- below 5 days and Month: a note, Today (only when you've moved away) and the arrows ----------
struct Footer<Note: View>: View {
    let look: Look, today: ShowIntent?, back, on: ShowIntent
    let names: (String, String)
    @ViewBuilder let note: () -> Note
    static var height: CGFloat { 24 }
    var body: some View {
        HStack(spacing: 2) {
            note()
            Spacer(minLength: 0)
            if let today {
                Button(intent: today) {
                    Text("Today").font(sys(11, .semibold)).foregroundStyle(look.accent).fixedSize().padding(.horizontal, 10).frame(height: 21).background(look.sage, in: Capsule()).contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
            arrow("‹", names.0, back)
            arrow("›", names.1, on)
        }
        .frame(height: Self.height)
    }
    private func arrow(_ s: String, _ name: String, _ intent: ShowIntent) -> some View {
        Button(intent: intent) { Text(s).font(sys(18)).foregroundStyle(look.ink.opacity(0.85)).frame(width: 28, height: Self.height).contentShape(Rectangle()) }
            .buttonStyle(.plain).accessibilityLabel(name)
    }
}

// ---------- 5 days ----------
struct FiveDays: View {
    let e: Entry, look: Look, size: String
    private var days: [Date] { (0..<5).map { Day.add(e.shown.from, $0) } }
    private func move(_ n: Int) -> ShowIntent { ShowIntent(size, "from", Day.key(Day.add(e.shown.from, n))) }

    var body: some View {
        let days = days, now = Day.start(e.date), labels = days.map { e.data.label($0) }
        VStack(spacing: 4) {
            HStack(spacing: 4) {
                Color.clear.frame(width: 14, height: 1)
                ForEach(0..<5, id: \.self) { n in
                    let today = days[n] == now
                    VStack(spacing: 0) {
                        Text(Day.text(days[n], "EEE")).font(sys(11, today ? .semibold : .regular)).foregroundStyle(today ? look.accent : look.muted)
                        Text("\(Day.number(days[n]))").font(sys(15, .semibold)).foregroundStyle(today ? look.accent : look.ink)
                        // One line for Urlaub, holidays and so on, if any of the 5 days has one.
                        if labels.contains(where: { !$0.isEmpty }) { Text(labels[n]).font(sys(10)).foregroundStyle(look.muted).lineLimit(1).minimumScaleFactor(0.85).frame(height: 13) }
                    }
                    .frame(maxWidth: .infinity)
                }
            }
            GeometryReader { g in
                HStack(spacing: 4) {
                    ZStack(alignment: .topTrailing) {
                        ForEach([9, 12, 15, 18, 21], id: \.self) { h in
                            Text("\(h)").font(sys(10)).foregroundStyle(look.muted).frame(width: 14, height: 12, alignment: .trailing)
                                .offset(y: DayColumn.y(h * 60, g.size.height) - 6)
                        }
                    }
                    .frame(width: 14, height: g.size.height, alignment: .topTrailing)
                    ForEach(0..<5, id: \.self) { n in
                        DayColumn(e: e, look: look, day: days[n], width: (g.size.width - 34) / 5, height: g.size.height)
                    }
                }
            }
            HStack(spacing: 4) {
                Color.clear.frame(width: 14, height: 1)
                ForEach(0..<5, id: \.self) { n in
                    let free = PlannerData.half(e.data.free(days[n], now: e.date))
                    Text(free + "h").font(sys(11, .semibold)).foregroundStyle(look.accent).frame(maxWidth: .infinity).accessibilityLabel(free + " hours free")
                }
            }
            Footer(look: look, today: days[0] == now ? nil : ShowIntent(size, "from", Day.key(now)), back: move(-5), on: move(5), names: ("Earlier", "Later")) {
                Link(destination: planner(Day.key(days[0]))) {
                    HStack(spacing: 5) {
                        Text("free hours per day").font(sys(10.5))
                        Image(systemName: "arrow.up.right").font(sys(9, .semibold))
                    }
                    .foregroundStyle(look.muted).frame(height: 24).contentShape(Rectangle())
                }
                .accessibilityLabel("Open these days in the planner")
            }
        }
    }
}

struct DayColumn: View {
    let e: Entry, look: Look, day: Date, width, height: CGFloat
    static let first = 6 * 60, last = 24 * 60
    static func y(_ minute: Int, _ height: CGFloat) -> CGFloat { height * CGFloat(minute - first) / CGFloat(last - first) }

    struct Placed { var item: Item; var start, end: Int; var lane = 0, lanes = 1; var top: CGFloat = 0, bottom: CGFloat = 0 }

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
            out.append(Placed(item: i, start: a, end: b, lane: lane, top: Self.y(a, height) + 0.5, bottom: Self.y(b, height) - 0.5))
        }
        close()
        return out
    }

    var body: some View {
        let shifts = place(true), events = place(false), isToday = day == Day.start(e.date), now = PlannerData.minute(day, e.date)
        ZStack(alignment: .topLeading) {
            Rectangle().fill(isToday ? look.today : look.fill)
            ForEach([12, 18], id: \.self) { h in Rectangle().fill(look.line).frame(height: 1).offset(y: Self.y(h * 60, height)) }
            ForEach(shifts.indices, id: \.self) { n in box(shifts[n], 1, free(shifts[n], events)) }
            ForEach(events.indices, id: \.self) { n in
                box(events[n], shifts.contains { $0.top < events[n].bottom && $0.bottom > events[n].top } ? 4 : 1, (events[n].top, events[n].bottom))
            }
            if isToday, now >= Self.first {
                Rectangle().fill(look.now).frame(height: 1.5).overlay(alignment: .leading) { Circle().fill(look.now).frame(width: 6, height: 6) }
                    .offset(y: Self.y(now, height) - 0.75)
            }
        }
        .frame(width: width, height: height)
        .clipShape(RoundedRectangle(cornerRadius: 8))
    }

    /// The first part of a shift that no event covers: its name goes there.
    private func free(_ p: Placed, _ events: [Placed]) -> (CGFloat, CGFloat) {
        var from = p.top
        for e in events where e.bottom > from && e.top < p.bottom {
            if e.top - from >= 13 { return (from, e.top) }
            from = e.bottom + 1
        }
        return (from, max(from, p.bottom))
    }

    private func box(_ p: Placed, _ inset: CGFloat, _ text: (CGFloat, CGFloat)) -> some View {
        let b = look.box(p.item.color, shift: p.item.shift), lane = (width - 1 - inset) / CGFloat(p.lanes), w = max(lane - (p.lane < p.lanes - 1 ? 1 : 0), 4), tall = max(p.bottom - p.top, 4)
        let early = p.item.begin < day, late = p.item.end > Day.add(day, 1), room = text.1 - text.0
        let shape = UnevenRoundedRectangle(topLeadingRadius: early ? 0 : 5, bottomLeadingRadius: late ? 0 : 5, bottomTrailingRadius: late ? 0 : 5, topTrailingRadius: early ? 0 : 5)
        let name = short(p.item), edge: CGFloat = p.item.shift ? 0 : 2.5, wide = w - edge - 5
        // A long name goes on two lines if there's room; the time only if there's still a line left.
        let two = name.contains(" ") && CGFloat(name.count) * 6.3 > wide && room >= 27
        return ZStack(alignment: .topLeading) {
            if inset > 1 && !look.mono { shape.fill(look.card).padding(-1) } // a thin rim keeps it apart from the shift underneath
            shape.fill(b.back)
            if edge > 0 { Rectangle().fill(b.edge).frame(width: edge).frame(width: w, alignment: .leading).clipShape(shape) }
            if room >= 11 {
                VStack(alignment: .leading, spacing: 0) {
                    Text(name).font(sys(11, .semibold)).lineLimit(two ? 2 : 1).minimumScaleFactor(0.75).foregroundStyle(b.name)
                    if room >= (two ? 40 : 27) { Text(when(p.item, early, late)).font(sys(10)).lineLimit(1).minimumScaleFactor(0.8).foregroundStyle(b.detail) }
                }
                .frame(width: wide, height: room < 17 ? room : nil, alignment: .leading)
                .offset(x: edge + 3.5, y: text.0 - p.top + (room < 17 ? 0 : 1.5))
            }
        }
        .frame(width: w, height: tall, alignment: .topLeading)
        .offset(x: inset + CGFloat(p.lane) * lane, y: p.top)
    }

    // "Nachtdienst" → "Nacht": the columns are narrow.
    private func short(_ i: Item) -> String { i.shift && i.title.count > 8 && i.title.hasSuffix("dienst") ? String(i.title.dropLast(6)) : i.title }
    private func clock(_ t: Date) -> String { Day.text(t, Day.cal.component(.minute, from: t) == 0 ? "HH" : "H:mm") }
    private func when(_ i: Item, _ early: Bool, _ late: Bool) -> String {
        early ? "to \(clock(i.end))" : late ? "from \(clock(i.begin))" : "\(clock(i.begin))–\(clock(i.end))"
    }
}

// ---------- Month ----------
struct MonthGrid: View {
    let e: Entry, look: Look, size: String
    let moves: Bool // the 5 days are next to it (extra large): show which days they are

    var body: some View {
        let m = e.shown.month, now = Day.month(e.date)
        VStack(alignment: .leading, spacing: 4) {
            Text(Day.text(m, Day.cal.component(.year, from: m) == Day.cal.component(.year, from: e.date) ? "MMMM" : "MMMM yyyy")).font(sys(14, .semibold)).foregroundStyle(look.ink).frame(height: 16)
            GeometryReader { g in days(m, g.size) }
            if moves { legend(172) }
            Footer(look: look, today: m == now ? nil : ShowIntent(size, "month", Day.key(now)), back: go(-1), on: go(1), names: ("Month before", "Next month")) {
                if !moves { legend(m == now ? 250 : 190) }
            }
        }
    }
    private func go(_ n: Int) -> ShowIntent { ShowIntent(size, "month", Day.key(Day.addMonths(e.shown.month, n))) }

    private func legend(_ width: Double) -> some View {
        // Only as many categories as fit on one line (about 5 points a letter).
        var room = width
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

    /// What a day shows. Only what starts on it: a night shift belongs to its first day.
    private struct Cell { var day: Date; var out = false, home = false, urlaub = false; var shifts: [Item] = [], events: [Item] = [] }
    private func read(_ d: Date, _ m: Date) -> Cell {
        if Day.month(d) != m { return Cell(day: d, out: true) }
        let starts = e.data.on(d).filter { $0.begin >= d }
        return Cell(day: d, home: e.data.isHome(d), urlaub: e.data.isUrlaub(d), shifts: starts.filter(\.shift), events: starts.filter { !$0.shift })
    }

    /// How tall each week is: one in which a day has two shifts is taller, so they fit one above the other.
    private func heights(_ two: [Bool], _ room: CGFloat) -> [CGFloat] {
        let n = CGFloat(two.count), twos = CGFloat(two.filter { $0 }.count), least: CGFloat = 28.5
        if twos == 0 || twos == n { return two.map { _ in room / n } }
        let high = max(room / n, min(48, (room - (n - twos) * least) / twos)), low = (room - twos * high) / (n - twos)
        return two.map { $0 ? high : low }
    }

    // Like the phone's Month: a box for each day, the date and dots at the top, shifts as bars at the bottom.
    // Everything has a fixed place: with stacks, working out 42 days took most of the time after a click.
    private func days(_ m: Date, _ size: CGSize) -> some View {
        let first = Day.monday(m), weeks = Day.between(first, Day.add(Day.addMonths(m, 1), -1)) / 7 + 1
        let cells = (0..<weeks * 7).map { read(Day.add(first, $0), m) }
        let gap: CGFloat = 3, w = (size.width - gap * 6) / 7, top: CGFloat = 15
        let tall = heights((0..<weeks).map { k in cells[k * 7..<k * 7 + 7].contains { $0.shifts.count > 1 && !$0.urlaub } }, size.height - top - CGFloat(weeks - 1) * gap)
        let tops = tall.indices.map { k in top + tall[..<k].reduce(0, +) + CGFloat(k) * gap }
        func place(_ n: Int) -> CGRect { CGRect(x: CGFloat(n % 7) * (w + gap), y: tops[n / 7], width: w, height: tall[n / 7]) }
        // All boxes of a kind are one shape, which is quicker than one for each day.
        func boxes(_ inset: CGFloat = 0, _ which: (Cell) -> Bool) -> Path {
            Path { p in
                for n in cells.indices where !cells[n].out && which(cells[n]) {
                    p.addRoundedRect(in: place(n).insetBy(dx: inset, dy: inset), cornerSize: CGSize(width: 6.5, height: 6.5), style: .continuous)
                }
            }
        }
        let now = Day.start(e.date), last = Day.add(e.shown.from, 5)
        return ZStack(alignment: .topLeading) {
            boxes { _ in true }.fill(look.fill)
            boxes { e.data.holidays.contains(Day.key($0.day)) }.fill(look.holiday)
            if moves { boxes { $0.day >= e.shown.from && $0.day < last }.fill(look.shown) }
            boxes(0.5) { _ in true }.stroke(look.edge, lineWidth: 1)
            boxes(0.5) { $0.day == now }.stroke(look.ring, lineWidth: 2)
            ForEach(0..<7, id: \.self) { n in
                Text(String(Array("MTWTFSS")[n])).font(sys(10)).foregroundStyle(look.muted).frame(width: w, height: 12).offset(x: CGFloat(n) * (w + gap))
            }
            ForEach(cells.indices, id: \.self) { n in
                let r = place(n)
                cell(cells[n], cells[n].day == now, w, r.height).frame(width: w, height: r.height, alignment: .topLeading).offset(x: r.minX, y: r.minY)
            }
            // Each button costs time to draw, so there are two a week: Mon–Wed shows Monday to Friday, Thu–Sun shows
            // Wednesday to Sunday. The clicked day is always among the 5.
            ForEach(0..<weeks * 2, id: \.self) { n in
                let late = n % 2 == 1, from = Day.add(first, n / 2 * 7 + (late ? 2 : 0))
                Button(intent: ShowIntent(self.size, moves ? "from" : "day", Day.key(from))) {
                    Color.white.opacity(0.001).frame(width: (w + gap) * (late ? 4 : 3), height: tall[n / 2] + gap).contentShape(Rectangle())
                }
                .buttonStyle(.plain).accessibilityLabel("Show 5 days from " + Day.text(from, "d MMMM"))
                .offset(x: late ? (w + gap) * 3 : 0, y: tops[n / 2])
            }
        }
        .frame(width: size.width, height: size.height, alignment: .topLeading)
    }

    private func cell(_ c: Cell, _ today: Bool, _ w: CGFloat, _ h: CGFloat) -> some View {
        let bars = c.urlaub ? [("🌴", PlannerData.urlaub)] : c.shifts.prefix(2).map { (e.data.code($0), $0.color) }
        // Large: dots and house beside the date. Extra large is narrow: they go below it, if there's room above the shifts.
        let wide = w > 34, date = Day.number(c.day), two = bars.count > 1
        let barH: CGFloat = two ? min(14, (h - (wide ? 16 : 15) - 3) / 2) : min(14, h - 17), used = CGFloat(bars.count) * (barH + 1) + 1
        let fits = wide || h - used >= 23, dots = Array(c.events.prefix(fits ? (c.home ? 1 : 3) : 0)), house = c.home && fits
        let marks = CGFloat(dots.count) * 6.5 + (house ? 10 : 0), left = wide ? w - 3 - CGFloat(dots.count) * 6.5 : (w - marks) / 2 + (house ? 10 : 0), low: CGFloat = wide ? 6 : 16.5
        return ZStack(alignment: .topLeading) {
            Text("\(date)").font(sys(11, today ? .bold : .regular)).foregroundStyle(c.out ? look.pale : today ? look.accent : look.ink).lineLimit(1).fixedSize()
                .frame(width: wide ? nil : w, height: 13).offset(x: wide ? 4.5 : 0, y: 2)
            ForEach(bars.indices, id: \.self) { n in
                bar(bars[n].0, bars[n].1, w - 4, barH).offset(x: 2, y: h - 2 - barH - CGFloat(bars.count - 1 - n) * (barH + 1))
            }
            if house { Text("🏠").font(sys(wide ? 8.5 : 7.5)).fixedSize().frame(height: 11).offset(x: wide ? (date > 9 ? 18.5 : 12) : (w - marks) / 2 - 1, y: wide ? 3 : low - 3) }
            ForEach(dots.indices, id: \.self) { n in
                Circle().fill(look.dot(dots[n].color)).frame(width: 5, height: 5).offset(x: left + CGFloat(n) * 6.5, y: low)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(([Day.text(c.day, "d MMMM")] + (c.urlaub ? ["Urlaub"] : []) + (c.home ? ["Home office"] : []) + (c.shifts + c.events).map(\.title)).joined(separator: ", "))
    }

    private func bar(_ s: String, _ c: RGB, _ w: CGFloat, _ h: CGFloat) -> some View {
        let b = look.box(c, shift: true)
        return Text(s).font(sys(min(10.5, h * 0.78) * (s.count > 2 ? 0.8 : 1), .semibold)).lineLimit(1).fixedSize().foregroundStyle(b.name).frame(width: w, height: h).background(b.back, in: RoundedRectangle(cornerRadius: 4.5))
    }
}

// ---------- the sizes ----------
/// "Tue 22 · 6½h free left · next: Nachtdienst in 30h", as at the top of the phone's widget.
struct Summary: View {
    let e: Entry, look: Look
    var body: some View {
        let left = e.data.free(Day.start(e.date), now: e.date), next = e.data.nextShift(e.date)
        let free = left < 15 ? "no free time left" : PlannerData.half(left) + "h free left"
        let day = Text(Day.text(e.date, "EEE d")).fontWeight(.semibold), shift = Text(next.map { $0.title + " in " + PlannerData.wait(e.date, $0.begin) } ?? "").fontWeight(.semibold)
        Text("\(day) · \(free)\(next == nil ? "" : " · next: ")\(shift)").font(sys(11.5)).foregroundStyle(look.ink).lineLimit(1).minimumScaleFactor(0.85)
            .frame(maxWidth: .infinity, alignment: .leading).frame(height: 15)
    }
}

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
                    .frame(width: g.size.width * 0.255)
                    FiveDays(e: e, look: look, size: "xl")
                    MonthGrid(e: e, look: look, size: "xl", moves: true).frame(width: g.size.width * 0.255)
                }
            }
            .padding(.top, 14).padding(.horizontal, 15).padding(.bottom, 9).background { Backstop(size: "xl") }
        }
    }
}

struct Large: View {
    let e: Entry, look: Look
    var body: some View {
        if let p = e.data.problem { Message(text: p, look: look).padding(16) } else {
            VStack(spacing: 7) {
                Summary(e: e, look: look)
                HStack(spacing: 0) {
                    ForEach(["Next", "5 days", "Month"], id: \.self) { t in
                        let on = t == e.shown.tab
                        Button(intent: ShowIntent("large", "tab", t)) {
                            Text(t).font(sys(12, on ? .semibold : .regular)).foregroundStyle(on ? look.ink : look.muted).frame(maxWidth: .infinity).frame(height: 21)
                                .background { if on { Capsule().fill(look.tab) } }.contentShape(Rectangle())
                        }
                        .buttonStyle(.plain).accessibilityAddTraits(on ? .isSelected : [])
                    }
                }
                .padding(2.5).background(look.track, in: Capsule())
                switch e.shown.tab {
                case "Next": GeometryReader { g in NextList(e: e, look: look, room: g.size.height, time: true) }.padding(.bottom, 5)
                case "Month": MonthGrid(e: e, look: look, size: "large", moves: false)
                default: FiveDays(e: e, look: look, size: "large")
                }
            }
            .transition(.identity)
            .padding(.top, 13).padding(.horizontal, 14).padding(.bottom, 9).background { Backstop(size: "large") }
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
                    HStack(spacing: 0) {
                        VStack(alignment: .leading, spacing: 0) {
                            Text(s.title).font(sys(12, .semibold)).foregroundStyle(b.name)
                            Text("\(dayTitle(Day.start(s.begin), e.date)) \(Day.text(s.begin, "HH:mm"))").font(sys(11)).foregroundStyle(b.detail)
                            if !s.place.isEmpty { Text(s.place).font(sys(11)).foregroundStyle(b.detail) }
                        }
                        .lineLimit(1).minimumScaleFactor(0.8).frame(maxWidth: .infinity, alignment: .leading)
                    }
                    .padding(.horizontal, 9).frame(height: 50).background(b.back, in: RoundedRectangle(cornerRadius: 9))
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

import EventKit
import Foundation

/// A colour as numbers, so colours can be mixed like in the web app.
struct RGB: Equatable {
    var r, g, b: Double
    init(_ hex: Int) { r = Double(hex >> 16 & 255) / 255; g = Double(hex >> 8 & 255) / 255; b = Double(hex & 255) / 255 }
    init?(_ text: String) {
        guard text.hasPrefix("#"), text.count == 7, let n = Int(text.dropFirst(), radix: 16) else { return nil }
        self.init(n)
    }
    /// `share` of this colour, the rest of the other.
    func mix(_ share: Double, _ o: RGB) -> RGB {
        var c = self
        c.r = r * share + o.r * (1 - share); c.g = g * share + o.g * (1 - share); c.b = b * share + o.b * (1 - share)
        return c
    }
}

/// Dates by the Mac's clock. Weeks start on Monday, texts are in English like the app.
enum Day {
    static let cal: Calendar = { var c = Calendar(identifier: .gregorian); c.timeZone = .current; c.firstWeekday = 2; return c }()
    static func start(_ d: Date) -> Date { cal.startOfDay(for: d) }
    static func add(_ d: Date, _ n: Int) -> Date { start(cal.date(byAdding: .day, value: n, to: d)!) }
    static func addMonths(_ d: Date, _ n: Int) -> Date { cal.date(byAdding: .month, value: n, to: month(d))! }
    static func month(_ d: Date) -> Date { cal.date(from: cal.dateComponents([.year, .month], from: d))! }
    static func between(_ a: Date, _ b: Date) -> Int { cal.dateComponents([.day], from: start(a), to: start(b)).day! }
    static func number(_ d: Date) -> Int { cal.component(.day, from: d) }
    /// The Monday on or before a day.
    static func monday(_ d: Date) -> Date { add(d, -((cal.component(.weekday, from: d) + 5) % 7)) }
    static func at(_ d: Date, _ minute: Int) -> Date {
        minute >= 1440 ? add(d, 1) : cal.date(bySettingHour: minute / 60, minute: minute % 60, second: 0, of: d) ?? d
    }
    // Making a formatter is slow, so each one is kept.
    private static let lock = NSLock()
    nonisolated(unsafe) private static var formatters: [String: DateFormatter] = [:]
    static func text(_ d: Date, _ format: String) -> String {
        lock.lock(); defer { lock.unlock() }
        if let f = formatters[format] { return f.string(from: d) }
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_GB"); f.timeZone = .current; f.dateFormat = format
        formatters[format] = f
        return f.string(from: d)
    }
    static func key(_ d: Date) -> String { text(d, "yyyy-MM-dd") }
    static func parse(_ s: String) -> Date? {
        let p = s.split(separator: "-").compactMap { Int($0) }
        return p.count == 3 ? cal.date(from: DateComponents(year: p[0], month: p[1], day: p[2])) : nil
    }
    static func minutes(_ hm: String?) -> Int? {
        let p = (hm ?? "").split(separator: ":").compactMap { Int($0) }
        return p.count == 2 ? p[0] * 60 + p[1] : nil
    }
}

struct Item {
    var title: String
    var place = ""
    var begin, end: Date
    var allDay = false, shift = false, normal = false
    var busy = true // takes up free time
    var color: RGB
    /// Last day of an all-day entry (its end is the midnight after, or a second before).
    var lastDay: Date { max(Day.start(begin), Day.start(end.addingTimeInterval(-1))) }
}

/// The hidden list the app keeps in one event's notes (see normalDaysEvent in js/gcal.js).
struct HiddenList: Decodable {
    var to: String?
    var name, start, end, place, color: String?
    var days, shifts, holidays: [String]?
    var codes, places, titles: [String: String]?
    var kinds: [[String]]?
    var minutes: [Int] = [] // free time: from, to, shortest gap

    enum Keys: String, CodingKey { case to, name, start, end, place, color, days, shifts, holidays, codes, places, titles, kinds, free }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        func s(_ k: Keys) -> String? { try? c.decode(String.self, forKey: k) }
        func l(_ k: Keys) -> [String]? { try? c.decode([String].self, forKey: k) }
        func m(_ k: Keys) -> [String: String]? { try? c.decode([String: String].self, forKey: k) }
        to = s(.to); name = s(.name); start = s(.start); end = s(.end); place = s(.place); color = s(.color)
        days = l(.days); shifts = l(.shifts); holidays = l(.holidays)
        codes = m(.codes); places = m(.places); titles = m(.titles)
        kinds = try? c.decode([[String]].self, forKey: .kinds)
        if var f = try? c.nestedUnkeyedContainer(forKey: .free), let a = try? f.decode(String.self), let b = try? f.decode(String.self) {
            let gap = (try? f.decode(Int.self)) ?? 30
            if let x = Day.minutes(a), let y = Day.minutes(b) { minutes = [x, y == 0 ? 1440 : y, gap] }
        }
    }
}

/// What the widget shows, read from the Mac's own copy of the two Shift Planner calendars.
struct PlannerData {
    static let calendar = "Shift Planner", listCalendar = "Shift Planner – normal days", listEvent = "Normal days (for the widget)"
    static let grey = RGB(0x9aa5b5), sage = RGB(0x5b8a72), urlaub = RGB(0x14b8a6)

    var items: [Item] = []
    var holidays: Set<String> = []
    var codes: [String: String] = [:]
    var kinds: [(name: String, color: RGB)] = []
    var freeStart = 7 * 60, freeEnd = 23 * 60, minGap = 30
    var problem: String? // why there's nothing to show

    static func load(from: Date, to: Date) -> PlannerData {
        var d = PlannerData()
        guard EKEventStore.authorizationStatus(for: .event) == .fullAccess else {
            d.problem = "Click to let the widget read your calendar"
            return d
        }
        let store = EKEventStore()
        let all = store.calendars(for: .event)
        let main = all.filter { $0.title == calendar }, hidden = all.filter { $0.title == listCalendar }
        guard !main.isEmpty else {
            d.problem = "The “Shift Planner” calendar isn’t on this Mac yet. Click for help"
            return d
        }
        let list = hidden.isEmpty ? nil : readList(store, hidden)
        d.take(list)
        let names = Set(list?.shifts ?? [])
        let places = (list?.places ?? [:]).compactMapValues { RGB($0) }, titles = (list?.titles ?? [:]).compactMapValues { RGB($0) }
        for e in store.events(matching: store.predicateForEvents(withStart: from, end: Day.add(to, 1), calendars: main)) {
            guard let a = e.startDate, let b = e.endDate else { continue }
            let title = (e.title ?? "").trimmingCharacters(in: .whitespaces), place = (e.location ?? "").trimmingCharacters(in: .whitespaces)
            let shift = !e.isAllDay && (names.isEmpty ? title.hasSuffix("dienst") : names.contains(title))
            d.items.append(Item(title: title.isEmpty ? "Untitled" : title, place: place, begin: a, end: b, allDay: e.isAllDay, shift: shift,
                normal: shift && title == list?.name, busy: !e.isAllDay && e.availability != .free,
                color: shift ? places[place] ?? grey : titles[title] ?? sage))
        }
        d.addNormalDays(list, from, to)
        d.sort()
        return d
    }

    static func readList(_ store: EKEventStore, _ calendars: [EKCalendar]) -> HiddenList? {
        let today = Date.now
        return store.events(matching: store.predicateForEvents(withStart: Day.add(today, -75), end: Day.add(today, 2), calendars: calendars))
            .filter { $0.title == listEvent }
            .compactMap { decode($0.notes ?? "") }
            .max { ($0.to ?? "") < ($1.to ?? "") }
    }

    static func decode(_ notes: String) -> HiddenList? {
        let plain = notes.replacingOccurrences(of: "&quot;", with: "\"").replacingOccurrences(of: "&amp;", with: "&")
        return [notes, plain].lazy.compactMap { try? JSONDecoder().decode(HiddenList.self, from: Data($0.utf8)) }.first
    }

    mutating func take(_ list: HiddenList?) {
        guard let list else { return }
        holidays = Set(list.holidays ?? [])
        codes = (list.codes ?? [:]).filter { !$0.value.isEmpty }
        kinds = (list.kinds ?? []).compactMap { k in k.count == 2 ? RGB(k[1]).map { (k[0], $0) } : nil }
        if list.minutes.count == 3 { freeStart = list.minutes[0]; freeEnd = list.minutes[1]; minGap = list.minutes[2] }
    }

    mutating func addNormalDays(_ list: HiddenList?, _ from: Date, _ to: Date) {
        guard let list, let days = list.days else { return }
        let name = list.name ?? "Normal day", a = Day.minutes(list.start) ?? 540, b = Day.minutes(list.end) ?? 900
        for d in days.compactMap(Day.parse) where d >= from && d <= to {
            let begin = Day.at(d, a)
            // Also copied as a normal event ("Include normal days" is on): show it once.
            if items.contains(where: { $0.begin == begin && $0.title == name }) { continue }
            items.append(Item(title: name, place: list.place ?? "", begin: begin, end: Day.at(b > a ? d : Day.add(d, 1), b),
                shift: true, normal: true, color: list.color.flatMap { RGB($0) } ?? Self.grey))
        }
    }

    /// Sorts the items and notes which day has what: a picture asks for each day many times.
    private var timed: [Date: [Item]] = [:], whole: [Date: [Item]] = [:]
    mutating func sort() {
        items.sort { $0.begin != $1.begin ? $0.begin < $1.begin : $0.end > $1.end }
        timed = [:]; whole = [:]
        for i in items {
            var d = Day.start(i.begin)
            while d <= i.lastDay {
                if i.allDay { whole[d, default: []].append(i) } else { timed[d, default: []].append(i) }
                d = Day.add(d, 1)
            }
        }
    }

    /// Minutes since that day's midnight by the clock, kept within 0–1440.
    static func minute(_ d: Date, _ t: Date) -> Int {
        if t < d { return 0 }
        if t >= Day.add(d, 1) { return 1440 }
        let c = Day.cal.dateComponents([.hour, .minute], from: t)
        return c.hour! * 60 + c.minute!
    }

    /// Timed items that touch a day.
    func on(_ d: Date) -> [Item] { timed[d] ?? [] }
    func allDay(on d: Date) -> [Item] { whole[d] ?? [] }
    func isUrlaub(_ d: Date) -> Bool { allDay(on: d).contains { $0.title.hasPrefix("🌴") } }
    func isHome(_ d: Date) -> Bool { allDay(on: d).contains { $0.title.hasPrefix("🏠") } }

    /// All-day label for a day: Urlaub first, then home office, a public holiday or another all-day event.
    func label(_ d: Date) -> String {
        if isUrlaub(d) { return "🌴 Urlaub" }
        if isHome(d) { return "🏠" }
        return holidays.contains(Day.key(d)) ? "Holiday" : allDay(on: d).first?.title ?? ""
    }

    /// Free minutes on a day, counted like the app: gaps between plans, leaving out very short ones.
    func free(_ d: Date, from: Int = 0) -> Int {
        var cur = max(freeStart, from), sum = 0
        for i in on(d) where i.busy {
            let s = Self.minute(d, i.begin), e = Self.minute(d, i.end)
            if e <= cur { continue }
            if s >= freeEnd { break }
            if s - cur >= minGap { sum += s - cur }
            cur = max(cur, e)
        }
        return freeEnd - cur >= minGap ? sum + freeEnd - cur : sum
    }
    /// Today only counts what's left of the day.
    func free(_ d: Date, now: Date) -> Int { free(d, from: Day.start(now) == d ? Self.minute(d, now) : 0) }

    /// The next shift that isn't a normal day.
    func nextShift(_ now: Date) -> Item? { items.first { $0.shift && !$0.normal && $0.begin > now } }

    func code(_ i: Item) -> String { codes[i.title] ?? (i.title.hasPrefix("Nacht") ? "Na" : String(i.title.prefix(1))) }

    static func half(_ min: Int) -> String {
        let n = Int((Double(min) / 30).rounded())
        return (n == 1 ? "" : String(n / 2)) + (n % 2 == 1 ? "½" : "")
    }

    struct Row { var day: Date; var item: Item; var details: String; var count: String }
    /// What's coming up in the next 30 days. Normal days are left out.
    func next(_ now: Date) -> [Row] {
        let today = Day.start(now)
        let shift = nextShift(now)
        var out: [Row] = []
        for i in items {
            if i.allDay {
                let first = Day.start(i.begin), d = max(first, today)
                if i.lastDay < today || i.title.hasPrefix("🏠") { continue }
                // Several days in a row (Urlaub): one row, on the first day.
                if out.contains(where: { $0.item.allDay && $0.item.title == i.title && $0.item.lastDay >= Day.add(first, -1) }) {
                    let k = out.lastIndex { $0.item.allDay && $0.item.title == i.title }!
                    out[k].item.end = max(out[k].item.end, i.end)
                    out[k].details = "Until " + Day.text(out[k].item.lastDay, "EEE d MMM")
                    continue
                }
                out.append(Row(day: d, item: i, details: i.lastDay == d ? "All day" : "Until " + Day.text(i.lastDay, "EEE d MMM"), count: ""))
            } else {
                if i.normal || i.end <= now { continue }
                let running = i.begin <= now, until = Day.text(i.end, "HH:mm")
                out.append(Row(day: running ? today : Day.start(i.begin), item: i,
                    details: running ? "until \(until)" : "\(Day.text(i.begin, "HH:mm"))–\(until)",
                    // Only a shift counts down: the one that's on, or the next.
                    count: !i.shift ? "" : running ? Self.span(now, i.end) + " left" : i.begin == shift?.begin ? "in " + Self.wait(now, i.begin) : ""))
            }
        }
        return out.filter { $0.day < Day.add(today, 30) }.sorted { $0.day != $1.day ? $0.day < $1.day : $0.item.allDay && !$1.item.allDay }
    }
    static func span(_ a: Date, _ b: Date) -> String {
        let m = max(1, Int((b.timeIntervalSince(a) / 60).rounded()))
        return m < 60 ? "\(m) min" : "\(Int((Double(m) / 60).rounded()))h"
    }
    /// "45 min", "30h" or "3 days".
    static func wait(_ now: Date, _ then: Date) -> String { then.timeIntervalSince(now) < 48 * 3600 ? span(now, then) : "\(Day.between(now, then)) days" }

    // ---------- example data for the widget gallery and for test pictures ----------
    static func sample(_ now: Date) -> PlannerData {
        var d = PlannerData()
        let today = Day.start(now), r = RGB(0x7385a3), l = RGB(0x34425e), x = RGB(0x16a34a), s = RGB(0xdb2777), e = RGB(0xea580c)
        d.kinds = [("Exercise", x), ("Social", s), ("Errands", e)]
        d.codes = ["Normal": "N", "Frühdienst": "F", "Tagdienst": "T", "Nachtdienst": "Na"]
        func add(_ n: Int, _ t: String, _ a: Double, _ b: Double, _ c: RGB, _ kind: String = "", _ place: String = "") {
            let day = Day.add(today, n), from = Int(a * 60), to = Int(b * 60)
            d.items.append(Item(title: t, place: place, begin: Day.at(day, from), end: to >= 1440 ? Day.at(Day.add(day, 1), to - 1440) : Day.at(day, to),
                shift: kind != "", normal: kind == "n", color: c))
        }
        for n in -28...33 {
            let day = Day.add(today, n), k = ((n % 14) + 14) % 14, wd = Day.cal.component(.weekday, from: day)
            if k == 1 { add(n, "Nachtdienst", 20, 32, l, "s", "Lichtenrade") }
            else if k == 5 { add(n, "Tagdienst", 8, 20, l, "s", "Lichtenrade") }
            else if k == 8 { add(n, "Frühdienst", 8, 12, l, "s", "Lichtenrade") }
            else if k != 2, wd != 1, wd != 7 { add(n, "Normal", 9, 15, r, "n", "Reinickendorf") }
            if k == 0 || k == 7 { add(n, "Gym", 18, 19.5, x) }
            if k == 7 { add(n, "Shopping", 16, 17, e) }
            if k == 2 { add(n, "Family dinner", 18, 22, s) }
            if k == 4 { add(n, "Brunch", 11, 13, s) }
        }
        d.sort()
        return d
    }
}

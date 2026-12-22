import AppIntents
import Foundation

/// Which tab and days a widget shows. Kept per size; back to today when a new day starts.
struct Shown {
    var tab = "5 days"
    var from: Date  // first of the 5 days
    var month: Date // month shown

    static func read(_ size: String, _ now: Date) -> Shown {
        let u = UserDefaults.standard, today = Day.start(now)
        var s = Shown(from: today, month: Day.month(today))
        if let t = u.string(forKey: size + ".tab") { s.tab = t }
        guard u.string(forKey: size + ".set") == Day.key(today) else { return s }
        if let f = u.string(forKey: size + ".from").flatMap(Day.parse) { s.from = f; s.month = Day.month(f) }
        if let m = u.string(forKey: size + ".month").flatMap(Day.parse) { s.month = m }
        return s
    }
}

/// A click inside the widget: another tab, other days or another month.
struct ShowIntent: AppIntent {
    static let title: LocalizedStringResource = "Show other days"
    static let isDiscoverable = false
    @Parameter(title: "Size") var size: String
    @Parameter(title: "What") var what: String // tab, from, month
    @Parameter(title: "Value") var value: String

    init() {}
    init(_ size: String, _ what: String, _ value: String) { self.size = size; self.what = what; self.value = value }

    func perform() async throws -> some IntentResult {
        let u = UserDefaults.standard
        if what != "tab" { // an old choice from another day mustn't come back
            let today = Day.key(.now)
            if u.string(forKey: size + ".set") != today { u.removeObject(forKey: size + ".from") }
            u.set(today, forKey: size + ".set")
            u.removeObject(forKey: size + ".month")
        }
        u.set(value, forKey: "\(size).\(what)")
        return .result()
    }
}

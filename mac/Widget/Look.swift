import SwiftUI

extension Color { init(_ c: RGB) { self.init(red: c.r, green: c.g, blue: c.b) } }

/// Colours for light, dark, and macOS's own one-colour style (`mono`: "Clear", tinted, or faded behind other windows).
struct Look {
    let dark: Bool, mono: Bool
    private func pick(_ light: Int, _ night: Int, _ alpha: Double = 1) -> Color { mono ? .white.opacity(alpha) : Color(RGB(dark ? night : light)) }
    private var cardRGB: RGB { RGB(dark ? 0x20262f : 0xfdfcfa) }

    var card: Color { mono ? .clear : Color(cardRGB) }
    var ink: Color { pick(0x26302c, 0xf3f5f8) }
    var muted: Color { pick(0x6d7671, 0xa7b0be, 0.7) }
    var fill: Color { pick(0xf1efea, 0x2d3542, 0.09) }
    var line: Color { pick(0xe4e0d8, 0x465061, 0.15) }
    var today: Color { pick(0xe4ece5, 0x37455c, 0.18) }
    // The month's boxes: a day, its outline, and the days shown beside it (extra large).
    var day: Color { pick(0xffffff, 0x282f3a, 0.06) }
    var edge: Color { pick(0xd3cec3, 0x566277, 0.3) }
    var shown: Color { pick(0xebe8e0, 0x3a4454, 0.16) }
    var accent: Color { pick(0x3f7a5e, 0x8fc3a8) }
    var now: Color { pick(0xd0584d, 0xff8f80) }
    var tab: Color { pick(0xfdfcfa, 0x566277, 0.25) }

    struct Box { var back, bar, name, detail: Color }
    func box(_ c: RGB, shift: Bool) -> Box {
        if mono { return Box(back: .white.opacity(shift ? 0.36 : 0.15), bar: .white, name: .white, detail: .white.opacity(0.85)) }
        if shift {
            return dark
                ? Box(back: Color(c.mix(0.42, RGB(0xdfeaff))), bar: Color(c.mix(0.85, RGB(0))), name: Color(RGB(0x10151f)), detail: Color(RGB(0x1f2838)))
                : Box(back: Color(c.mix(0.34, RGB(0xedf2fc))), bar: Color(c), name: Color(RGB(0x26302c)), detail: Color(RGB(0x3e4844)))
        }
        return dark
            ? Box(back: Color(c.mix(0.4, cardRGB)), bar: Color(c.mix(0.55, RGB(0xffffff))), name: .white, detail: Color(RGB(0xe3e8ef)))
            : Box(back: Color(c.mix(0.13, cardRGB)), bar: Color(c.mix(0.75, cardRGB)), name: Color(c.mix(0.55, RGB(0x1b2420))), detail: Color(RGB(0x4c5651)))
    }
    func dot(_ c: RGB) -> Color { mono ? .white : dark ? Color(c.mix(0.65, RGB(0xffffff))) : Color(c) }
}

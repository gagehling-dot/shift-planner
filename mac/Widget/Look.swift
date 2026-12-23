import SwiftUI

extension Color { init(_ c: RGB) { self.init(red: c.r, green: c.g, blue: c.b) } }

/// Colours for light, dark, and macOS's own one-colour style (`mono`: "Clear", tinted, or faded behind other windows).
/// They are the phone widget's (Pen.java and res/values/colors.xml): change both together.
struct Look {
    let dark: Bool, mono: Bool
    private func pick(_ light: Int, _ night: Int, _ alpha: Double = 1) -> Color { mono ? .white.opacity(alpha) : Color(RGB(dark ? night : light)) }
    private var cardRGB: RGB { RGB(dark ? 0x242b3b : 0xfbfaf7) }
    private var inkRGB: RGB { RGB(dark ? 0xf4f6fa : 0x2f3633) }

    var card: Color { mono ? .clear : Color(cardRGB) }
    var ink: Color { mono ? .white : Color(inkRGB) }
    var muted: Color { pick(0x69716c, 0xb4bccb, 0.75) }
    var pale: Color { pick(0xa9aea9, 0x868fa0, 0.45) }
    var fill: Color { pick(0xf3f1ec, 0x333c50, 0.09) }     // a day
    var edge: Color { pick(0xe2ddd3, 0x46516a, 0.2) }      // thin outline of a day in Month
    var line: Color { pick(0xe6e2da, 0x495469, 0.15) }
    var today: Color { pick(0xe7ece5, 0x3d4a66, 0.18) }
    var holiday: Color { pick(0xe6e2da, 0x4f5a74, 0.2) }
    var shown: Color { pick(0xdfe6df, 0x3b4e75, 0.16) }    // Month, extra large: the days shown beside it
    var sage: Color { pick(0xdfe6df, 0x3b4e75, 0.22) }     // the Today button
    var accent: Color { pick(0x3f6553, 0xb3ccff) }         // words
    var ring: Color { pick(0x5b8a72, 0x8ab4f8) }           // outline of today
    var now: Color { pick(0xc0675e, 0xff9d8f) }
    var track: Color { pick(0xefece6, 0x333c50, 0.09) }
    var tab: Color { pick(0xfbfaf7, 0x525f7b, 0.25) }

    // Dark: shifts are bright bars with dark letters, events dark tints with bright letters.
    private func lift(_ c: RGB) -> RGB {
        let high = max(c.r, c.g, c.b), low = min(c.r, c.g, c.b), s = high > 0 ? (high - low) / high : 0, more = s > 0 ? min(1.25, 1 / s) : 1
        var o = c
        o.r = high - (high - c.r) * more; o.g = high - (high - c.g) * more; o.b = high - (high - c.b) * more
        return o.mix(0.54, RGB(0xffffff))
    }
    struct Box { var back, edge, name, detail: Color }
    func box(_ c: RGB, shift: Bool) -> Box {
        if mono { return Box(back: .white.opacity(shift ? 0.36 : 0.15), edge: .white, name: .white, detail: .white.opacity(0.85)) }
        if shift {
            return dark ? Box(back: Color(lift(c)), edge: .clear, name: Color(RGB(0x10151f)), detail: Color(RGB(0x1c2433)))
                : Box(back: Color(c.mix(0.34, RGB(0xf4f2ee))), edge: .clear, name: ink, detail: Color(RGB(0x3c4542)))
        }
        return dark ? Box(back: Color(c.mix(0.5, cardRGB)), edge: Color(lift(c)), name: Color(c.mix(0.12, RGB(0xffffff))), detail: Color(RGB(0xdfe4ee)))
            : Box(back: Color(c.mix(0.15, cardRGB)), edge: Color(c.mix(0.55, cardRGB)), name: Color(c.mix(0.45, inkRGB)), detail: Color(RGB(0x3c4542)))
    }
    func dot(_ c: RGB) -> Color { mono ? .white : Color(dark ? c.mix(0.75, RGB(0xffffff)) : c.mix(0.85, cardRGB)) }
}

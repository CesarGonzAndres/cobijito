import SwiftUI
import WidgetKit

/// Home Screen widget: the child's name and the clock time of the last sleep, feed and diaper.
/// Data comes from the app through the shared App Group (see WidgetBridge.swift); nothing else is stored or shown.

struct LastTimes: Decodable, Equatable {
    var name: String = ""
    var sleeping: Bool = false
    var sleepAt: Double = 0   // ms since epoch
    var food: Double = 0
    var diaper: Double = 0

    static func load() -> LastTimes {
        guard let group = Bundle.main.object(forInfoDictionaryKey: "AppGroupID") as? String,
              let raw = UserDefaults(suiteName: group)?.string(forKey: "data"),
              let data = raw.data(using: .utf8),
              let t = try? JSONDecoder().decode(LastTimes.self, from: data) else { return LastTimes() }
        return t
    }

    // Tolerate missing keys, like the Android widget does.
    enum CodingKeys: String, CodingKey { case name, sleeping, sleepAt, food, diaper }
    init() {}
    init(from d: Decoder) throws {
        let c = try d.container(keyedBy: CodingKeys.self)
        name = (try? c.decode(String.self, forKey: .name)) ?? ""
        sleeping = (try? c.decode(Bool.self, forKey: .sleeping)) ?? false
        sleepAt = (try? c.decode(Double.self, forKey: .sleepAt)) ?? 0
        food = (try? c.decode(Double.self, forKey: .food)) ?? 0
        diaper = (try? c.decode(Double.self, forKey: .diaper)) ?? 0
    }
}

struct Entry: TimelineEntry {
    let date: Date
    let times: LastTimes
}

struct Provider: TimelineProvider {
    func placeholder(in context: Context) -> Entry {
        var t = LastTimes(); t.name = "Cobijito"
        t.sleepAt = Date().addingTimeInterval(-3600).timeIntervalSince1970 * 1000
        t.food = Date().addingTimeInterval(-7200).timeIntervalSince1970 * 1000
        t.diaper = Date().addingTimeInterval(-5400).timeIntervalSince1970 * 1000
        return Entry(date: Date(), times: t)
    }
    func getSnapshot(in context: Context, completion: @escaping (Entry) -> Void) {
        completion(context.isPreview ? placeholder(in: context) : Entry(date: Date(), times: .load()))
    }
    func getTimeline(in context: Context, completion: @escaping (Timeline<Entry>) -> Void) {
        let entry = Entry(date: Date(), times: .load())
        completion(Timeline(entries: [entry], policy: .after(Date().addingTimeInterval(30 * 60))))
    }
}

struct Row: View {
    let icon: String
    let color: Color
    let ms: Double
    var body: some View {
        HStack(spacing: 6) {
            Text(icon).foregroundColor(color)
            if ms > 0 {
                Text(Date(timeIntervalSince1970: ms / 1000), style: .time).fontWeight(.semibold)
            } else {
                Text("–").fontWeight(.semibold)
            }
        }
        .font(.system(size: 16))
        .foregroundColor(.white)
    }
}

struct WidgetView: View {
    let entry: Entry
    var body: some View {
        let t = entry.times
        VStack(alignment: .leading, spacing: 8) {
            Text(t.name.isEmpty ? "Cobijito" : t.name)
                .font(.system(size: 13, weight: .medium))
                .foregroundColor(.white.opacity(0.65))
                .lineLimit(1)
            Row(icon: t.sleeping ? "☾" : "☀", color: Color(red: 0.62, green: 0.55, blue: 1.0), ms: t.sleepAt)
            Row(icon: "♡", color: Color(red: 1.0, green: 0.62, blue: 0.30), ms: t.food)
            Row(icon: "💧", color: Color(red: 0.25, green: 0.80, blue: 0.75), ms: t.diaper)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        .containerBackground(Color(red: 0.055, green: 0.063, blue: 0.075), for: .widget)
    }
}

@main
struct CobijitoWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "CobijitoWidget", provider: Provider()) { entry in
            WidgetView(entry: entry)
        }
        .configurationDisplayName("Cobijito")
        .description("Último sueño, toma y pañal.")
        .supportedFamilies([.systemSmall])
    }
}

import Capacitor
import WidgetKit

/// Lets the web app hand the iOS widget its latest times (same JSON as the Android widget) via the shared App Group,
/// and asks WidgetKit to redraw. Registered in CapacitorView.swift.
@objc(WidgetBridge)
public class WidgetBridge: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "WidgetBridge"
    public let jsName = "WidgetBridge"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "update", returnType: CAPPluginReturnPromise)
    ]

    @objc func update(_ call: CAPPluginCall) {
        let json = call.getString("json") ?? "{}"
        if let group = Bundle.main.object(forInfoDictionaryKey: "AppGroupID") as? String,
           let defaults = UserDefaults(suiteName: group) {
            defaults.set(json, forKey: "data")
            WidgetCenter.shared.reloadAllTimelines()
        }
        call.resolve()
    }
}

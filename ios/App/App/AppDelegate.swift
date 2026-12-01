import UIKit
import Capacitor
import WebKit
import AVFoundation

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        return true
    }

    func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
        return ApplicationDelegateProxy.shared.application(app, open: url, options: options)
    }

    func application(_ application: UIApplication, continue userActivity: NSUserActivity, restorationHandler: @escaping ([UIUserActivityRestoring]?) -> Void) -> Bool {
        return ApplicationDelegateProxy.shared.application(application, continue: userActivity, restorationHandler: restorationHandler)
    }
}

// ===================== Native TTS engine =====================
final class NativeTTSEngine: NSObject, AVSpeechSynthesizerDelegate {
    static let shared = NativeTTSEngine()
    private let synth = AVSpeechSynthesizer()
    private var pending: [String: CAPPluginCall] = [:]
    private var currentId: String?

    override init() {
        super.init()
        synth.delegate = self
    }

    func voicesPayload() -> [[String: Any]] {
        return AVSpeechSynthesisVoice.speechVoices().map { v in
            var quality = "default"
            switch v.quality {
            case .premium: quality = "premium"
            case .enhanced: quality = "enhanced"
            default: quality = "default"
            }
            return ["id": v.identifier, "name": v.name, "lang": v.language, "quality": quality]
        }
    }

    private func qualityRank(_ v: AVSpeechSynthesisVoice) -> Int {
        switch v.quality {
        case .premium: return 3
        case .enhanced: return 2
        default: return 1
        }
    }

    private func pickVoice(lang: String, voiceId: String?) -> AVSpeechSynthesisVoice? {
        if let vid = voiceId, !vid.isEmpty, let v = AVSpeechSynthesisVoice(identifier: vid) {
            return v
        }
        let isZh = lang.lowercased().hasPrefix("zh")
        let prefix = isZh ? "zh" : "en"
        let preferred = isZh ? "zh-cn" : "en-us"
        let cands = AVSpeechSynthesisVoice.speechVoices().filter { $0.language.lowercased().hasPrefix(prefix) }
        return cands.sorted { a, b in
            if qualityRank(a) != qualityRank(b) { return qualityRank(a) > qualityRank(b) }
            let am = a.language.lowercased().hasPrefix(preferred)
            let bm = b.language.lowercased().hasPrefix(preferred)
            if am != bm { return am }
            return a.name < b.name
        }.first
    }

    func speak(text: String, lang: String, rate: Double, voiceId: String?, call: CAPPluginCall) {
        DispatchQueue.main.async {
            // .playback 让朗读无视静音开关（解决静音模式下没声）
            try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .spokenAudio, options: [])
            try? AVAudioSession.sharedInstance().setActive(true)

            if self.synth.isSpeaking { self.synth.stopSpeaking(at: .immediate) }
            guard !text.isEmpty else { call.resolve(); return }

            let u = AVSpeechUtterance(string: text)
            u.voice = self.pickVoice(lang: lang, voiceId: voiceId)
            // 网页 rate: 1.0=正常 → AVSpeech 默认 0.5
            u.rate = Float(max(0.1, min(1.0, 0.5 * rate)))
            u.pitchMultiplier = 1.0

            let id = UUID().uuidString
            self.pending[id] = call
            self.currentId = id
            self.synth.speak(u)
        }
    }

    func stop() {
        DispatchQueue.main.async {
            self.synth.stopSpeaking(at: .immediate)
            self.finishCurrent()
        }
    }

    private func finishCurrent() {
        guard let id = currentId, let call = pending[id] else { return }
        pending[id] = nil
        currentId = nil
        call.resolve()
    }

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        finishCurrent()
    }
    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) {
        finishCurrent()
    }
}

// ===================== Capacitor plugin =====================
@objc(NativeTTSPlugin)
public class NativeTTSPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "NativeTTSPlugin"
    public let jsName = "NativeTTS"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "speak", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getVoices", returnType: CAPPluginReturnPromise)
    ]

    @objc func speak(_ call: CAPPluginCall) {
        let text = call.getString("text") ?? ""
        let lang = call.getString("lang") ?? "en"
        let rate = call.getDouble("rate") ?? 1.0
        let voiceId = call.getString("voiceId")
        NativeTTSEngine.shared.speak(text: text, lang: lang, rate: rate, voiceId: voiceId, call: call)
    }

    @objc func stop(_ call: CAPPluginCall) {
        NativeTTSEngine.shared.stop()
        call.resolve()
    }

    @objc func getVoices(_ call: CAPPluginCall) {
        call.resolve(["voices": NativeTTSEngine.shared.voicesPayload()])
    }
}

// ===================== Custom bridge VC: register plugin =====================
class AppViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(NativeTTSPlugin())
    }
}

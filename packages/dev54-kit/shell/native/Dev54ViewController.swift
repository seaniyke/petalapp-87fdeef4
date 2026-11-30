import UIKit
import WebKit
import Capacitor
import AVFoundation
import LocalAuthentication

// Keep Capacitor's navigation, alerts, file chooser and bridge behaviour intact.
// Override only capture permission and the native-message trust boundary.
final class Dev54WebGate: NSObject, WKUIDelegate, WKScriptMessageHandler {
    let original: WKUIDelegate
    weak var webView: WKWebView?
    let appOrigin: String
    let microphoneOrigins: Set<String>
    let microphone: Bool

    init(original: WKUIDelegate, webView: WKWebView, config: [String: Any]) {
        self.original = original
        self.webView = webView
        appOrigin = config["origin"] as? String ?? ""
        microphoneOrigins = Set(config["microphoneOrigins"] as? [String] ?? [])
        microphone = config["microphone"] as? Bool ?? false
        super.init()
    }

    static func origin(_ url: URL?) -> String? {
        guard let url = url, url.scheme == "https", let host = url.host,
              url.user == nil, url.password == nil, url.port == nil || url.port == 443 else { return nil }
        return "https://" + host.lowercased()
    }

    func trustedTop() -> Bool { Self.origin(webView?.url) == appOrigin }

    override func responds(to selector: Selector) -> Bool {
        super.responds(to: selector) || original.responds(to: selector)
    }

    override func forwardingTarget(for selector: Selector) -> Any? {
        original.responds(to: selector) ? original : super.forwardingTarget(for: selector)
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard trustedTop(), message.frameInfo.isMainFrame,
              Self.origin(message.frameInfo.request.url) == appOrigin,
              let handler = original as? WKScriptMessageHandler else { return }
        handler.userContentController(userContentController, didReceive: message)
    }

    @available(iOS 15.0, *)
    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin,
                 initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType,
                 decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        let requestingOrigin = "https://" + origin.host.lowercased()
        guard microphone, type == .microphone, trustedTop(), origin.protocol == "https",
              origin.port == 0 || origin.port == 443,
              microphoneOrigins.contains(requestingOrigin),
              Self.origin(frame.request.url) == requestingOrigin else { decisionHandler(.deny); return }
        // OS denial/revocation is never bypassed. Mixed camera+microphone requests are denied.
        switch AVAudioSession.sharedInstance().recordPermission {
        case .granted: decisionHandler(.grant)
        case .denied: decisionHandler(.deny)
        case .undetermined:
            AVAudioSession.sharedInstance().requestRecordPermission { [weak self] granted in
                DispatchQueue.main.async {
                    decisionHandler(granted && self?.trustedTop() == true ? .grant : .deny)
                }
            }
        @unknown default: decisionHandler(.deny)
        }
    }

    @available(iOS 15.0, *)
    func webView(_ webView: WKWebView, requestDeviceOrientationAndMotionPermissionFor origin: WKSecurityOrigin,
                 initiatedByFrame frame: WKFrameInfo, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        decisionHandler(.deny)
    }
}

@objc(Dev54DevicePlugin)
public class Dev54DevicePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "Dev54DevicePlugin"
    public let jsName = "Dev54Device"
    public let pluginMethods: [CAPPluginMethod] = [CAPPluginMethod(name: "lock", returnType: CAPPluginReturnPromise)]
    @objc func lock(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            NotificationCenter.default.post(name: Notification.Name("dev54Lock"), object: nil)
            call.resolve()
        }
    }
}

@objc(Dev54ViewController)
class Dev54ViewController: CAPBridgeViewController {
    private var gate: Dev54WebGate?
    private var config: [String: Any] = [:]
    private var lockedView: UIView?
    private var privacyView: UIView?
    private var authentication: LAContext?
    private var backgroundAt: Date?
    private var initiallyLocked = false

    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        guard let configURL = Bundle.main.url(forResource: "dev54.generated", withExtension: "json"),
              let data = try? Data(contentsOf: configURL),
              let parsed = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              let webView = webView, let original = webView.uiDelegate,
              let scriptURL = Bundle.main.url(forResource: "dev54-native", withExtension: "js"),
              let script = try? String(contentsOf: scriptURL, encoding: .utf8) else {
            // Missing native resources are a packaging error, not an insecure fallback.
            fatalError("Dev54 native resources missing")
        }
        config = parsed
        let guardDelegate = Dev54WebGate(original: original, webView: webView, config: parsed)
        gate = guardDelegate
        webView.uiDelegate = guardDelegate
        let controller = webView.configuration.userContentController
        controller.removeScriptMessageHandler(forName: "bridge")
        controller.add(guardDelegate, name: "bridge")
        controller.addUserScript(WKUserScript(source: script, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        webView.configuration.preferences.javaScriptCanOpenWindowsAutomatically = false
        bridge?.registerPluginInstance(Dev54DevicePlugin())
        for (name, action) in [
            (UIApplication.didEnterBackgroundNotification, #selector(background)),
            (UIApplication.willResignActiveNotification, #selector(hidePrivateContent)),
            (UIApplication.didBecomeActiveNotification, #selector(foreground)),
            (Notification.Name("dev54Lock"), #selector(lock)),
        ] {
            NotificationCenter.default.addObserver(self, selector: action, name: name, object: nil)
        }
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        if !initiallyLocked {
            initiallyLocked = true
            if config["preview"] as? Bool == true { addWatermark() }
            lock()
        }
    }

    @objc private func hidePrivateContent() {
        guard config["preventScreenshots"] as? Bool == true, privacyView == nil else { return }
        let shield = UIView(frame: view.bounds)
        shield.backgroundColor = .systemBackground
        shield.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(shield)
        privacyView = shield
    }

    @objc private func background() {
        backgroundAt = Date()
        authentication?.invalidate()
        authentication = nil
    }

    @objc private func foreground() {
        if let date = backgroundAt, Date().timeIntervalSince(date) > 60 { lock() }
        backgroundAt = nil
        privacyView?.removeFromSuperview()
        privacyView = nil
        if lockedView != nil && authentication == nil { authenticate() }
    }

    @objc private func lock() {
        guard config["biometrics"] as? Bool == true else { return }
        if lockedView == nil {
            let shield = UIView(frame: view.bounds)
            shield.backgroundColor = .systemBackground
            shield.autoresizingMask = [.flexibleWidth, .flexibleHeight]
            let unlock = UIButton(type: .system)
            unlock.setTitle("Unlock " + (config["appName"] as? String ?? "app"), for: .normal)
            unlock.titleLabel?.font = .preferredFont(forTextStyle: .headline)
            unlock.titleLabel?.adjustsFontForContentSizeCategory = true
            unlock.translatesAutoresizingMaskIntoConstraints = false
            unlock.addTarget(self, action: #selector(authenticate), for: .touchUpInside)
            shield.addSubview(unlock)
            NSLayoutConstraint.activate([unlock.centerXAnchor.constraint(equalTo: shield.centerXAnchor),
                unlock.centerYAnchor.constraint(equalTo: shield.centerYAnchor),
                unlock.widthAnchor.constraint(lessThanOrEqualTo: shield.widthAnchor, multiplier: 0.9)])
            view.addSubview(shield)
            lockedView = shield
        }
        authenticate()
    }

    @objc private func authenticate() {
        guard authentication == nil, UIApplication.shared.applicationState == .active else { return }
        let context = LAContext()
        var error: NSError?
        guard context.canEvaluatePolicy(.deviceOwnerAuthentication, error: &error) else {
            // A phone without a passcode cannot supply an OS unlock. Leave content covered.
            if let button = lockedView?.subviews.first as? UIButton {
                button.setTitle("Set a phone passcode, then unlock", for: .normal)
            }
            return
        }
        authentication = context
        context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: "Unlock " + (config["appName"] as? String ?? "app")) { [weak self] success, _ in
            DispatchQueue.main.async {
                guard let self = self, self.authentication === context else { return }
                self.authentication = nil
                if success { self.lockedView?.removeFromSuperview(); self.lockedView = nil }
            }
        }
    }

    private func addWatermark() {
        let badge = UILabel()
        badge.text = "Dev54"
        badge.font = .preferredFont(forTextStyle: .caption1)
        badge.backgroundColor = .secondarySystemBackground
        badge.textColor = .label
        badge.translatesAutoresizingMaskIntoConstraints = false
        badge.isUserInteractionEnabled = false
        view.addSubview(badge)
        NSLayoutConstraint.activate([badge.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor, constant: -8),
            badge.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor, constant: -8)])
    }

    deinit { NotificationCenter.default.removeObserver(self) }
}
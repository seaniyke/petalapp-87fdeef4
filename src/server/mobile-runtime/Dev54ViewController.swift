import UIKit
import WebKit
import Capacitor
import LocalAuthentication
import SafariServices
import AuthenticationServices
import StoreKit
import Network

// Preserve all Capacitor delegates, navigation, permissions and authentication flows.
@objc(Dev54ViewController)
final class Dev54ViewController: CAPBridgeViewController, WKScriptMessageHandler, ASWebAuthenticationPresentationContextProviding {
    private var runtime: [String: Any] = [:]
    private var keyboardHeight: CGFloat = 0
    private var biometricContext: LAContext?
    private var lastInsets = ""
    private var navigationProxy: Dev54Navigation?
    private let networkMonitor = NWPathMonitor()
    private var connected = true
    private var offlineView: UIStackView?
    private var lastTrustedURL: URL?
    private var authSession: ASWebAuthenticationSession?
    private var currentState = "active"

    func emit(_ name: String, _ detail: Any) {
        guard trusted else { return }
        webView?.evaluateJavaScript("window.__dev54Event && window.__dev54Event(" + json(name) + "," + json(detail) + ")", completionHandler: nil)
    }
    func loaded() {
        if trusted { lastTrustedURL = webView?.url }
        offlineView?.removeFromSuperview(); offlineView = nil
        emit("networkChange", ["connected": connected]); emit("appState", ["state": currentState])
    }
    func loadFailed() {
        guard offlineView == nil else { return }
        let stack = UIStackView(); stack.axis = .vertical; stack.spacing = 16; stack.alignment = .center
        stack.backgroundColor = .systemBackground; stack.isLayoutMarginsRelativeArrangement = true; stack.layoutMargins = UIEdgeInsets(top: 32, left: 24, bottom: 32, right: 24)
        let name = UILabel(); name.text = runtime["appName"] as? String; name.font = .preferredFont(forTextStyle: .headline)
        let message = UILabel(); message.text = connected ? "Couldn’t load this page" : "You’re offline"; message.numberOfLines = 0; message.textAlignment = .center
        let retry = UIButton(type: .system); retry.setTitle("Retry", for: .normal); retry.addTarget(self, action: #selector(retryLoad), for: .touchUpInside)
        let icon = UIImageView(image: UIImage(named: "AppIcon") ?? UIImage(systemName: "wifi.slash")); icon.contentMode = .scaleAspectFit
        icon.heightAnchor.constraint(equalToConstant: 64).isActive = true; icon.widthAnchor.constraint(equalToConstant: 64).isActive = true
        [icon, name, message, retry].forEach { stack.addArrangedSubview($0) }
        stack.translatesAutoresizingMaskIntoConstraints = false; view.addSubview(stack)
        NSLayoutConstraint.activate([stack.centerXAnchor.constraint(equalTo: view.centerXAnchor), stack.centerYAnchor.constraint(equalTo: view.centerYAnchor), stack.widthAnchor.constraint(equalTo: view.widthAnchor)])
        offlineView = stack
    }
    @objc private func retryLoad() {
        guard let url = lastTrustedURL ?? URL(string: runtime["startURL"] as? String ?? "") else { return }
        webView?.load(URLRequest(url: url))
    }
    @objc private func stateChanged(_ note: Notification) {
        currentState = note.name == UIApplication.didBecomeActiveNotification ? "active" : (note.name == UIApplication.didEnterBackgroundNotification ? "background" : "inactive")
        emit("appState", ["state": currentState])
        if currentState == "active" && connected && offlineView != nil { retryLoad() }
    }
    func openExternal(_ url: URL) -> Bool {
        guard url.scheme == "https", url.user == nil, url.password == nil else { return false }
        if origin(url) == runtime["origin"] as? String { return false }
        let hosts = runtime["allowedHosts"] as? [String] ?? []
        if let host = url.host, hosts.contains(where: { $0 == host || ($0.hasPrefix("*.") && host.hasSuffix(String($0.dropFirst()))) }) { return false }
        present(SFSafariViewController(url: url), animated: true); return true
    }
    func presentFile(_ file: URL) {
        let sheet = UIActivityViewController(activityItems: [file], applicationActivities: nil)
        sheet.popoverPresentationController?.sourceView = view
        sheet.popoverPresentationController?.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1)
        sheet.completionWithItemsHandler = { _, _, _, _ in try? FileManager.default.removeItem(at: file.deletingLastPathComponent()) }
        present(sheet, animated: true)
    }
    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor { view.window ?? ASPresentationAnchor() }


    private func origin(_ url: URL?) -> String {
        guard let u = url, u.scheme == "https", let host = u.host, u.user == nil, u.password == nil else { return "" }
        return "https://" + host.lowercased() + ((u.port == nil || u.port == 443) ? "" : ":\(u.port ?? 443)")
    }
    private var trusted: Bool {
        guard let expected = runtime["origin"] as? String else { return false }
        return origin(webView?.url) == expected
    }
    private func json(_ value: Any) -> String {
        guard let data = try? JSONSerialization.data(withJSONObject: value, options: [.fragmentsAllowed]), let text = String(data: data, encoding: .utf8) else { return "null" }
        return text
    }
    private func insets() -> [String: CGFloat] {
        let safe = view.window?.safeAreaInsets ?? view.safeAreaInsets
        return ["top": safe.top, "bottom": safe.bottom, "left": safe.left, "right": safe.right, "keyboard": keyboardHeight]
    }
    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        guard let configURL = Bundle.main.url(forResource: "dev54-config", withExtension: "json"),
              let data = try? Data(contentsOf: configURL), let cfg = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let scriptURL = Bundle.main.url(forResource: "dev54-bridge", withExtension: "js"),
              let script = try? String(contentsOf: scriptURL, encoding: .utf8), let webView = webView else { return }
        runtime = cfg
        lastTrustedURL = URL(string: cfg["startURL"] as? String ?? "")
        webView.allowsBackForwardNavigationGestures = true
        navigationProxy = Dev54Navigation(owner: self, downstream: webView.navigationDelegate)
        webView.navigationDelegate = navigationProxy
        for name in [UIApplication.didBecomeActiveNotification, UIApplication.willResignActiveNotification, UIApplication.didEnterBackgroundNotification] {
            NotificationCenter.default.addObserver(self, selector: #selector(stateChanged(_:)), name: name, object: nil)
        }
        networkMonitor.pathUpdateHandler = { [weak self] path in
            DispatchQueue.main.async {
                guard let self = self else { return }
                let wasConnected = self.connected; self.connected = path.status == .satisfied
                self.emit("networkChange", ["connected": self.connected])
                if !wasConnected && self.connected && self.offlineView != nil && self.currentState == "active" { self.retryLoad() }
            }
        }
        networkMonitor.start(queue: DispatchQueue(label: "dev54.network"))
        runtime["platform"] = "ios"
        runtime["insets"] = insets()
        let controller = webView.configuration.userContentController
        controller.add(self, name: "dev54")
        controller.addUserScript(WKUserScript(source: "window.__DEV54_NATIVE_CONFIG__=" + json(runtime) + ";\n" + script, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        if let color = cfg["backgroundColor"] as? String, let bg = UIColor(dev54Hex: color) {
            webView.backgroundColor = bg; webView.scrollView.backgroundColor = bg; webView.isOpaque = false
            let requested = cfg["statusBarTheme"] as? String ?? "auto"
            var red: CGFloat = 0, green: CGFloat = 0, blue: CGFloat = 0, alpha: CGFloat = 0
            bg.getRed(&red, green: &green, blue: &blue, alpha: &alpha)
            let lightIcons = requested == "light" || (requested == "auto" && red * 0.299 + green * 0.587 + blue * 0.114 < 150.0 / 255.0)
            setStatusBarStyle(lightIcons ? .lightContent : .darkContent)
        }
        NotificationCenter.default.addObserver(self, selector: #selector(keyboardChanged(_:)), name: UIResponder.keyboardWillChangeFrameNotification, object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(keyboardHidden), name: UIResponder.keyboardWillHideNotification, object: nil)
    }
    override func viewSafeAreaInsetsDidChange() { super.viewSafeAreaInsetsDidChange(); updateInsets() }
    override func viewDidLayoutSubviews() { super.viewDidLayoutSubviews(); updateInsets() }
    @objc private func keyboardChanged(_ note: Notification) {
        if let frame = note.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect {
            let rect = view.convert(frame, from: nil)
            keyboardHeight = view.bounds.intersection(rect).isNull ? 0 : view.bounds.intersection(rect).height
            updateInsets()
        }
    }
    @objc private func keyboardHidden() { keyboardHeight = 0; updateInsets() }
    private func updateInsets() {
        guard trusted else { return }
        let value = json(insets())
        guard value != lastInsets else { return }
        lastInsets = value
        webView?.evaluateJavaScript("window.__dev54Insets && window.__dev54Insets(" + value + ")", completionHandler: nil)
    }
    private func reply(_ id: String, _ result: Any = [:], error: String? = nil) {
        DispatchQueue.main.async { [weak self] in
            guard let self = self, self.trusted else { return }
            let failure: Any
            if let error = error { failure = ["code": error, "message": "Native operation could not complete"] }
            else { failure = NSNull() }
            self.webView?.evaluateJavaScript("window.__dev54Reply && window.__dev54Reply(" + self.json(id) + "," + self.json(result) + "," + self.json(failure) + ")", completionHandler: nil)
        }
    }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard trusted, message.frameInfo.isMainFrame, let expected = runtime["origin"] as? String, origin(message.frameInfo.request.url) == expected,
              let request = message.body as? [String: Any], let id = request["id"] as? String, id.count <= 150,
              let action = request["action"] as? String else { return }
        let options = request["options"] as? [String: Any] ?? [:]
        let features = runtime["features"] as? [String] ?? []
        let feature = ["impact": "haptics", "notification": "haptics", "selection": "haptics", "share": "sharing", "authenticate": "biometrics", "biometricsAvailable": "biometrics"][action]
        if let feature = feature, !features.contains(feature) { reply(id, error: "feature_disabled"); return }
        switch action {
        case "networkStatus": reply(id, ["connected": connected])
        case "appState": reply(id, ["state": currentState])
        case "browserOpen":
            guard let value = options["url"] as? String, let url = URL(string: value), url.scheme == "https", url.user == nil, url.password == nil else { reply(id, error: "invalid_url"); return }
            present(SFSafariViewController(url: url), animated: true); reply(id, ["opened": true])
        case "browserAuth":
            guard authSession == nil else { reply(id, error: "authentication_busy"); return }
            guard let value = options["url"] as? String, let url = URL(string: value), url.scheme == "https", url.user == nil, url.password == nil,
                let scheme = options["callbackScheme"] as? String, (runtime["linkSchemes"] as? [String] ?? []).contains(scheme) else { reply(id, error: "invalid_callback_scheme"); return }
            let session = ASWebAuthenticationSession(url: url, callbackURLScheme: scheme) { [weak self] callback, error in
                DispatchQueue.main.async {
                    self?.authSession = nil
                    guard error == nil, let callback = callback, callback.scheme == scheme else { self?.reply(id, error: "authentication_canceled_or_failed"); return }
                    self?.reply(id, ["url": callback.absoluteString])
                }
            }
            authSession = session; session.presentationContextProvider = self
            if !session.start() { authSession = nil; reply(id, error: "authentication_unavailable") }
            else {
                DispatchQueue.main.asyncAfter(deadline: .now() + 115) { [weak self, weak session] in
                    guard let self = self, let session = session, self.authSession === session else { return }
                    self.authSession = nil; session.cancel(); self.reply(id, error: "authentication_timeout")
                }
            }
        case "review":
            guard let scene = view.window?.windowScene else { reply(id, error: "review_unavailable"); return }
            SKStoreReviewController.requestReview(in: scene); reply(id, ["requested": true])
        case "saveFile":
            guard let encoded = options["data"] as? String, encoded.count <= 27962028, let data = Data(base64Encoded: encoded), data.count <= 20 * 1024 * 1024,
                  let name = options["filename"] as? String, name.range(of: "^[a-zA-Z0-9][a-zA-Z0-9._-]{0,119}$", options: .regularExpression) != nil else { reply(id, error: "invalid_file"); return }
            let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
            do { try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true); let file = dir.appendingPathComponent(name); try data.write(to: file); presentFile(file); reply(id, ["opened": true, "filename": name]) }
            catch { reply(id, error: "download_failed") }
        case "insets": reply(id, insets())
        case "statusBar":
            guard let style = options["style"] as? String, ["light", "dark"].contains(style) else { reply(id, error: "invalid_style"); return }
            setStatusBarStyle(style == "light" ? .lightContent : .darkContent)
            if let color = options["backgroundColor"] as? String, let bg = UIColor(dev54Hex: color) { webView?.backgroundColor = bg; webView?.scrollView.backgroundColor = bg }
            reply(id)
        case "impact":
            let styles: [String: UIImpactFeedbackGenerator.FeedbackStyle] = ["light": .light, "medium": .medium, "heavy": .heavy, "soft": .soft, "rigid": .rigid]
            UIImpactFeedbackGenerator(style: styles[options["style"] as? String ?? ""] ?? .medium).impactOccurred(); reply(id)
        case "notification":
            let types: [String: UINotificationFeedbackGenerator.FeedbackType] = ["success": .success, "warning": .warning, "error": .error]
            UINotificationFeedbackGenerator().notificationOccurred(types[options["type"] as? String ?? ""] ?? .success); reply(id)
        case "selection": UISelectionFeedbackGenerator().selectionChanged(); reply(id)
        case "clipboardWrite": UIPasteboard.general.string = options["text"] as? String ?? ""; reply(id)
        case "clipboardRead": reply(id, ["text": UIPasteboard.general.string ?? ""])
        case "biometricsAvailable":
            let context = LAContext(); reply(id, ["available": context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: nil)])
        case "authenticate":
            guard biometricContext == nil else { reply(id, error: "biometrics_busy"); return }
            let context = LAContext(); biometricContext = context
            context.evaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, localizedReason: options["reason"] as? String ?? "Authenticate") { [weak self] success, _ in
                DispatchQueue.main.async {
                    self?.biometricContext = nil
                    let result: [String: Any] = success ? ["success": true] : ["success": false, "error": "biometrics_canceled_or_unavailable"]
                    self?.reply(id, result)
                }
            }
        case "share":
            var items: [Any] = []
            if let text = options["text"] as? String { items.append(text) }
            if let url = options["url"] as? String, let u = URL(string: url), ["https", "http"].contains(u.scheme ?? "") { items.append(u) }
            guard !items.isEmpty else { reply(id, error: "invalid_share"); return }
            let sheet = UIActivityViewController(activityItems: items, applicationActivities: nil)
            if let title = options["title"] as? String { sheet.setValue(title, forKey: "subject") }
            sheet.popoverPresentationController?.sourceView = view
            sheet.popoverPresentationController?.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1)
            sheet.completionWithItemsHandler = { [weak self] _, completed, _, _ in self?.reply(id, ["success": completed]) }
            present(sheet, animated: true)
        default: reply(id, error: "unsupported_action")
        }
    }
    deinit { networkMonitor.cancel(); authSession?.cancel(); biometricContext?.invalidate(); NotificationCenter.default.removeObserver(self) }
}
private extension UIColor {
    convenience init?(dev54Hex: String) {
        guard dev54Hex.range(of: "^#[0-9a-fA-F]{6}$", options: .regularExpression) != nil, let value = UInt32(dev54Hex.dropFirst(), radix: 16) else { return nil }
        self.init(red: CGFloat((value >> 16) & 255) / 255, green: CGFloat((value >> 8) & 255) / 255, blue: CGFloat(value & 255) / 255, alpha: 1)
    }
}

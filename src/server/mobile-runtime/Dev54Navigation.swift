import UIKit
import WebKit
import Network

// Forward every unhandled selector to Capacitor; never replace its UI/auth delegates.
final class Dev54Navigation: NSObject, WKNavigationDelegate, WKDownloadDelegate {
    weak var owner: Dev54ViewController?
    let downstream: WKNavigationDelegate?
    private var destinations: [ObjectIdentifier: URL] = [:]
    init(owner: Dev54ViewController, downstream: WKNavigationDelegate?) { self.owner = owner; self.downstream = downstream }
    override func responds(to selector: Selector!) -> Bool { super.responds(to: selector) || (downstream?.responds(to: selector) ?? false) }
    override func forwardingTarget(for selector: Selector!) -> Any? { downstream }
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if (action.targetFrame == nil || action.targetFrame?.isMainFrame == true), let url = action.request.url, owner?.openExternal(url) == true { decisionHandler(.cancel); return }
        if action.targetFrame?.isMainFrame == true && action.shouldPerformDownload { decisionHandler(.download); return }
        if let downstream = downstream, downstream.responds(to: NSSelectorFromString("webView:decidePolicyForNavigationAction:decisionHandler:")) {
            downstream.webView?(webView, decidePolicyFor: action, decisionHandler: decisionHandler)
        } else { decisionHandler(.allow) }
    }
    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        let attachment = (response.response as? HTTPURLResponse)?.value(forHTTPHeaderField: "Content-Disposition")?.lowercased().hasPrefix("attachment") ?? false
        if response.isForMainFrame && (!response.canShowMIMEType || attachment) { decisionHandler(.download); return }
        if let downstream = downstream, downstream.responds(to: NSSelectorFromString("webView:decidePolicyForNavigationResponse:decisionHandler:")) { downstream.webView?(webView, decidePolicyFor: response, decisionHandler: decisionHandler) }
        else { decisionHandler(.allow) }
    }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { downstream?.webView?(webView, didFinish: navigation); owner?.loaded() }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { downstream?.webView?(webView, didFail: navigation, withError: error); failed(error) }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { downstream?.webView?(webView, didFailProvisionalNavigation: navigation, withError: error); failed(error) }
    private func failed(_ error: Error) { if (error as NSError).code != NSURLErrorCancelled { owner?.loadFailed() } }
    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) { download.delegate = self }
    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) { download.delegate = self }
    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        guard response.expectedContentLength >= 0 && response.expectedContentLength <= 20 * 1024 * 1024 else { owner?.emit("downloadError", ["code": "download_size_unknown_or_too_large"]); completionHandler(nil); return }
        let name = "file-" + String(URL(fileURLWithPath: suggestedFilename).lastPathComponent.prefix(120))
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        do { try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true); let file = dir.appendingPathComponent(name); destinations[ObjectIdentifier(download)] = file; completionHandler(file) } catch { completionHandler(nil) }
    }
    func downloadDidFinish(_ download: WKDownload) {
        guard let file = destinations.removeValue(forKey: ObjectIdentifier(download)) else { return }
        let size = (try? file.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0
        if size > 20 * 1024 * 1024 { try? FileManager.default.removeItem(at: file); owner?.emit("downloadError", ["code": "file_too_large"]); return }
        owner?.presentFile(file)
    }
    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        if let file = destinations.removeValue(forKey: ObjectIdentifier(download)) { try? FileManager.default.removeItem(at: file) }
        owner?.emit("downloadError", ["code": "download_failed"])
    }
}

import SwiftUI
import WebKit
import UserNotifications

@main
struct PedeAiGestorApp: App {
    init() {
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge]) { _, _ in }
    }

    var body: some Scene {
        WindowGroup {
            ContentView()
                .preferredColorScheme(.dark)
        }
    }
}

struct ContentView: View {
    @State private var isLoading = true
    @State private var hasError = false
    @State private var reloadTrigger = UUID()

    private let burgundy = Color(red: 61/255.0, green: 13/255.0, blue: 27/255.0)
    private let panelURL = URL(string: "https://pede-ai-phi.vercel.app/app?mobile_app=1")!

    var body: some View {
        ZStack {
            burgundy.ignoresSafeArea()

            PedeAiWebView(
                url: panelURL,
                isLoading: $isLoading,
                hasError: $hasError,
                reloadTrigger: reloadTrigger
            )
            .ignoresSafeArea(edges: .bottom)

            if isLoading {
                VStack(spacing: 14) {
                    ProgressView()
                        .progressViewStyle(CircularProgressViewStyle(tint: .white))
                        .scaleEffect(1.3)
                    Text("Abrindo PedeAí Gestor...")
                        .font(.system(size: 14, weight: .semibold))
                        .foregroundColor(.white.opacity(0.9))
                }
                .padding(24)
                .background(burgundy.opacity(0.92))
                .cornerRadius(16)
            }

            if hasError {
                VStack(spacing: 14) {
                    Text("Sem conexão com o PedeAí")
                        .font(.system(size: 18, weight: .bold))
                        .foregroundColor(.white)
                    Text("Verifique sua internet e tente novamente.")
                        .font(.system(size: 14))
                        .foregroundColor(.white.opacity(0.75))
                    Button(action: {
                        hasError = false
                        isLoading = true
                        reloadTrigger = UUID()
                    }) {
                        Text("Tentar novamente")
                            .font(.system(size: 15, weight: .bold))
                            .foregroundColor(burgundy)
                            .padding(.horizontal, 24)
                            .padding(.vertical, 12)
                            .background(Color.white)
                            .cornerRadius(12)
                    }
                }
                .padding(28)
                .background(burgundy)
                .cornerRadius(18)
                .padding(24)
            }
        }
    }
}

struct PedeAiWebView: UIViewRepresentable {
    let url: URL
    @Binding var isLoading: Bool
    @Binding var hasError: Bool
    let reloadTrigger: UUID

    func makeCoordinator() -> Coordinator {
        Coordinator(self)
    }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.applicationNameForUserAgent = "PedeAiMobileAdmin/1.0"
        config.userContentController.add(context.coordinator, name: "pedeAiNotify")

        let webView = WKWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = context.coordinator
        webView.uiDelegate = context.coordinator
        webView.isOpaque = false
        webView.backgroundColor = UIColor(red: 21/255.0, green: 17/255.0, blue: 18/255.0, alpha: 1.0)
        webView.scrollView.backgroundColor = UIColor(red: 21/255.0, green: 17/255.0, blue: 18/255.0, alpha: 1.0)
        webView.scrollView.minimumZoomScale = 1.0
        webView.scrollView.maximumZoomScale = 1.0
        webView.scrollView.bouncesZoom = false
        webView.allowsBackForwardNavigationGestures = true

        let refresh = UIRefreshControl()
        refresh.tintColor = .white
        refresh.addTarget(context.coordinator, action: #selector(Coordinator.handleRefresh(_:)), for: .valueChanged)
        webView.scrollView.refreshControl = refresh

        context.coordinator.webView = webView
        context.coordinator.lastReloadTrigger = reloadTrigger
        webView.load(URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 30))
        return webView
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {
        if context.coordinator.lastReloadTrigger != reloadTrigger {
            context.coordinator.lastReloadTrigger = reloadTrigger
            uiView.load(URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 30))
        }
    }

    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
        var parent: PedeAiWebView
        weak var webView: WKWebView?
        var lastReloadTrigger: UUID?

        init(_ parent: PedeAiWebView) {
            self.parent = parent
        }

        func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
            guard message.name == "pedeAiNotify",
                  let dict = message.body as? [String: Any] else { return }
            let title = (dict["title"] as? String) ?? "PedeAí Gestor"
            let body = (dict["body"] as? String) ?? "Nova notificação no restaurante."
            let content = UNMutableNotificationContent()
            content.title = title
            content.body = body
            content.sound = .defaultCritical
            let req = UNNotificationRequest(identifier: UUID().uuidString, content: content, trigger: nil)
            UNUserNotificationCenter.current().add(req, withCompletionHandler: nil)
        }

        @objc func handleRefresh(_ sender: UIRefreshControl) {
            if let wv = webView {
                if wv.url != nil {
                    wv.reload()
                } else {
                    wv.load(URLRequest(url: parent.url))
                }
            }
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            DispatchQueue.main.async {
                self.parent.isLoading = false
                self.parent.hasError = false
                webView.scrollView.refreshControl?.endRefreshing()
            }
        }

        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
            DispatchQueue.main.async {
                self.parent.isLoading = false
                webView.scrollView.refreshControl?.endRefreshing()
            }
        }

        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
            DispatchQueue.main.async {
                self.parent.isLoading = false
                webView.scrollView.refreshControl?.endRefreshing()
                if (error as NSError).code != NSURLErrorCancelled {
                    self.parent.hasError = true
                }
            }
        }

        func webView(
            _ webView: WKWebView,
            createWebViewWith configuration: WKWebViewConfiguration,
            for navigationAction: WKNavigationAction,
            windowFeatures: WKWindowFeatures
        ) -> WKWebView? {
            if navigationAction.targetFrame == nil, let targetURL = navigationAction.request.url {
                if targetURL.host == parent.url.host {
                    webView.load(URLRequest(url: targetURL))
                } else {
                    UIApplication.shared.open(targetURL)
                }
            }
            return nil
        }
    }
}

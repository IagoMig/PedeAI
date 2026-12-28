import UIKit
import WebKit

@main
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?

    func application(
        _ application: UIApplication,
        didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
    ) -> Bool {
        let win = UIWindow(frame: UIScreen.main.bounds)
        win.backgroundColor = UIColor(red: 61/255.0, green: 13/255.0, blue: 27/255.0, alpha: 1.0)
        win.rootViewController = PedeAiWebViewController()
        win.makeKeyAndVisible()
        self.window = win
        return true
    }
}

final class PedeAiWebViewController: UIViewController, WKNavigationDelegate, WKUIDelegate {

    private let appURL = URL(string: "https://pede-ai-phi.vercel.app/app?mobile_app=1")!
    private var webView: WKWebView!
    private let refreshControl = UIRefreshControl()
    private let loader = UIActivityIndicatorView(style: .large)
    private let errorStack = UIStackView()

    override var preferredStatusBarStyle: UIStatusBarStyle {
        return .lightContent
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(red: 61/255.0, green: 13/255.0, blue: 27/255.0, alpha: 1.0)

        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.applicationNameForUserAgent = "PedeAiMobileAdmin/1.0"

        webView = WKWebView(frame: .zero, configuration: config)
        webView.translatesAutoresizingMaskIntoConstraints = false
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.isOpaque = false
        webView.backgroundColor = UIColor(red: 21/255.0, green: 17/255.0, blue: 18/255.0, alpha: 1.0)
        webView.scrollView.backgroundColor = UIColor(red: 21/255.0, green: 17/255.0, blue: 18/255.0, alpha: 1.0)
        webView.allowsBackForwardNavigationGestures = true

        refreshControl.tintColor = .white
        refreshControl.addTarget(self, action: #selector(handleRefresh), for: .valueChanged)
        webView.scrollView.refreshControl = refreshControl

        view.addSubview(webView)
        NSLayoutConstraint.activate([
            webView.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            webView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            webView.bottomAnchor.constraint(equalTo: view.bottomAnchor),
        ])

        loader.color = .white
        loader.translatesAutoresizingMaskIntoConstraints = false
        loader.startAnimating()
        view.addSubview(loader)
        NSLayoutConstraint.activate([
            loader.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            loader.centerYAnchor.constraint(equalTo: view.centerYAnchor),
        ])

        setupErrorOverlay()
        loadPanel()
    }

    private func setupErrorOverlay() {
        errorStack.axis = .vertical
        errorStack.alignment = .center
        errorStack.spacing = 14
        errorStack.isHidden = true
        errorStack.translatesAutoresizingMaskIntoConstraints = false

        let titleLabel = UILabel()
        titleLabel.text = "Sem conexão com o PedeAí"
        titleLabel.textColor = .white
        titleLabel.font = .systemFont(ofSize: 18, weight: .bold)

        let subLabel = UILabel()
        subLabel.text = "Verifique sua internet e tente novamente."
        subLabel.textColor = UIColor.white.withAlphaComponent(0.75)
        subLabel.font = .systemFont(ofSize: 14)

        let retryBtn = UIButton(type: .system)
        retryBtn.setTitle("Tentar novamente", for: .normal)
        retryBtn.setTitleColor(UIColor(red: 61/255.0, green: 13/255.0, blue: 27/255.0, alpha: 1.0), for: .normal)
        retryBtn.backgroundColor = .white
        retryBtn.titleLabel?.font = .systemFont(ofSize: 15, weight: .bold)
        retryBtn.layer.cornerRadius = 12
        retryBtn.contentEdgeInsets = UIEdgeInsets(top: 12, left: 24, bottom: 12, right: 24)
        retryBtn.addTarget(self, action: #selector(loadPanel), for: .touchUpInside)

        errorStack.addArrangedSubview(titleLabel)
        errorStack.addArrangedSubview(subLabel)
        errorStack.addArrangedSubview(retryBtn)
        view.addSubview(errorStack)

        NSLayoutConstraint.activate([
            errorStack.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            errorStack.centerYAnchor.constraint(equalTo: view.centerYAnchor),
            errorStack.leadingAnchor.constraint(greaterThanOrEqualTo: view.leadingAnchor, constant: 24),
            errorStack.trailingAnchor.constraint(lessThanOrEqualTo: view.trailingAnchor, constant: -24),
        ])
    }

    @objc private func loadPanel() {
        errorStack.isHidden = true
        loader.startAnimating()
        webView.load(URLRequest(url: appURL, cachePolicy: .useProtocolCachePolicy, timeoutInterval: 30))
    }

    @objc private func handleRefresh() {
        if webView.url != nil {
            webView.reload()
        } else {
            loadPanel()
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        loader.stopAnimating()
        refreshControl.endRefreshing()
        errorStack.isHidden = true
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        loader.stopAnimating()
        refreshControl.endRefreshing()
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        loader.stopAnimating()
        refreshControl.endRefreshing()
        if (error as NSError).code != NSURLErrorCancelled {
            errorStack.isHidden = false
        }
    }

    func webView(
        _ webView: WKWebView,
        createWebViewWith configuration: WKWebViewConfiguration,
        for navigationAction: WKNavigationAction,
        windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        if navigationAction.targetFrame == nil, let url = navigationAction.request.url {
            if url.host == appURL.host {
                webView.load(URLRequest(url: url))
            } else {
                UIApplication.shared.open(url)
            }
        }
        return nil
    }
}

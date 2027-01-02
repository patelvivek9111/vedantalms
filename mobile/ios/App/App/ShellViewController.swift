import UIKit
import WebKit
import Capacitor

/// Keeps the app's screens below the iPhone's status bar, and paints the strip behind the clock to match them.
final class ShellViewController: UIViewController {
    private let app = AppViewController()

    override func viewDidLoad() {
        super.viewDidLoad()
        // The page colours of the website's theme: frontend/src/styles/msTheme.css
        view.backgroundColor = UIColor { traits in
            traits.userInterfaceStyle == .dark ? UIColor(red: 9 / 255, green: 24 / 255, blue: 29 / 255, alpha: 1) : .white
        }
        addChild(app)
        app.view.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(app.view)
        NSLayoutConstraint.activate([
            app.view.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            app.view.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            app.view.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            app.view.bottomAnchor.constraint(equalTo: view.bottomAnchor)
        ])
        app.didMove(toParent: self)
    }
}

final class AppViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(NativePlugin())
        // Swipe from the left edge to go back, as in any iPhone app.
        webView?.allowsBackForwardNavigationGestures = true
        #if DEBUG
        if #available(iOS 16.4, *) { webView?.isInspectable = true }
        #endif
    }
}

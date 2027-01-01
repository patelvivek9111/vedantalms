import AuthenticationServices
import Capacitor
import QuickLook
import Security
import UIKit
import UserNotifications

/// What the app's screens ask the iPhone for. The other side is mobile/src/native.ts.
@objc(NativePlugin)
final class NativePlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "NativePlugin"
    let jsName = "MySl8teNative"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getBuild", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getToken", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setToken", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openFile", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "print", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setTheme", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "signInWithBrowser", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clearBadge", returnType: CAPPluginReturnPromise)
    ]

    private var preview: FilePreview?
    private var browserSignIn: ASWebAuthenticationSession?

    @objc func getBuild(_ call: CAPPluginCall) {
        #if DEBUG
        call.resolve(["sandbox": true])
        #else
        call.resolve(["sandbox": false])
        #endif
    }

    // MARK: Saved sign-in

    @objc func getToken(_ call: CAPPluginCall) {
        call.resolve(["value": SavedSignIn.read() as Any? ?? NSNull()])
    }

    @objc func setToken(_ call: CAPPluginCall) {
        let status = SavedSignIn.write(call.getString("value"))
        if status == errSecSuccess {
            call.resolve()
        } else {
            call.reject("The Keychain answered \(status)")
        }
    }

    // MARK: Files and printing

    @objc func openFile(_ call: CAPPluginCall) {
        guard let text = call.getString("data"), let data = Data(base64Encoded: text) else {
            return call.reject("The file is empty")
        }
        let name = (call.getString("name") ?? "File") as NSString
        do {
            let file = try FilePreview.save(data, named: name.lastPathComponent)
            DispatchQueue.main.async { [weak self] in
                guard let self, let screen = self.bridge?.viewController else { return call.reject("No screen") }
                let preview = FilePreview(file: file) { [weak self] in self?.preview = nil }
                self.preview = preview
                screen.present(preview.controller, animated: true) { call.resolve() }
            }
        } catch {
            call.reject("The file could not be saved", nil, error)
        }
    }

    @objc func print(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [weak self] in
            guard let page = self?.bridge?.webView else { return call.reject("No screen") }
            let sheet = UIPrintInteractionController.shared
            let info = UIPrintInfo(dictionary: nil)
            info.jobName = "MySl8te"
            info.outputType = .general
            sheet.printInfo = info
            sheet.printFormatter = page.viewPrintFormatter()
            sheet.present(animated: true) { _, _, error in
                if let error {
                    call.reject("Printing failed", nil, error)
                } else {
                    call.resolve()
                }
            }
        }
    }

    // MARK: Look

    @objc func setTheme(_ call: CAPPluginCall) {
        let dark = call.getBool("dark") ?? false
        DispatchQueue.main.async { [weak self] in
            // The window, so that the status bar, keyboard and file viewer follow too.
            self?.bridge?.viewController?.view.window?.overrideUserInterfaceStyle = dark ? .dark : .light
            call.resolve()
        }
    }

    @objc func clearBadge(_ call: CAPPluginCall) {
        UNUserNotificationCenter.current().setBadgeCount(0) { _ in call.resolve() }
    }

    // MARK: A school's own sign-in page

    @objc func signInWithBrowser(_ call: CAPPluginCall) {
        guard let address = call.getString("url"), let url = URL(string: address), let scheme = call.getString("scheme") else {
            return call.reject("Missing address")
        }
        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            let session = ASWebAuthenticationSession(url: url, callbackURLScheme: scheme) { [weak self] finish, error in
                self?.browserSignIn = nil
                if let finish {
                    call.resolve(["url": finish.absoluteString])
                } else {
                    call.reject("The sign-in was closed", nil, error)
                }
            }
            session.presentationContextProvider = self
            self.browserSignIn = session
            session.start()
        }
    }
}

extension NativePlugin: ASWebAuthenticationPresentationContextProviding {
    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        bridge?.viewController?.view.window ?? ASPresentationAnchor()
    }
}

/// The sign-in token, kept in the Keychain of this phone only. It is left out of backups and other devices.
private enum SavedSignIn {
    private static let item: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: "com.mysl8te.app.session",
        kSecAttrAccount as String: "token"
    ]
    /// The Keychain outlives the app, so a fresh install would otherwise open as whoever used the phone before.
    private static let installedKey = "mysl8te.installed"

    static func read() -> String? {
        guard UserDefaults.standard.bool(forKey: installedKey) else {
            SecItemDelete(item as CFDictionary)
            UserDefaults.standard.set(true, forKey: installedKey)
            return nil
        }
        var query = item
        query[kSecReturnData as String] = true
        var found: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &found) == errSecSuccess, let data = found as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    static func write(_ value: String?) -> OSStatus {
        let removed = SecItemDelete(item as CFDictionary)
        guard let value else { return removed == errSecItemNotFound ? errSecSuccess : removed }
        var new = item
        new[kSecValueData as String] = Data(value.utf8)
        new[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        return SecItemAdd(new as CFDictionary, nil)
    }
}

/// One file in the iPhone's own viewer, which has Share, Save to Files and Print.
private final class FilePreview: NSObject, QLPreviewControllerDataSource, QLPreviewControllerDelegate {
    let controller = QLPreviewController()
    private let file: URL
    private let closed: () -> Void

    init(file: URL, closed: @escaping () -> Void) {
        self.file = file
        self.closed = closed
        super.init()
        controller.dataSource = self
        controller.delegate = self
    }

    /// Kept only while it is open: the folder is emptied before the next file and when this one closes.
    private static var folder: URL {
        FileManager.default.temporaryDirectory.appendingPathComponent("opened", isDirectory: true)
    }

    static func save(_ data: Data, named name: String) throws -> URL {
        try? FileManager.default.removeItem(at: folder)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let file = folder.appendingPathComponent(name)
        try data.write(to: file, options: [.atomic, .completeFileProtection])
        return file
    }

    func numberOfPreviewItems(in controller: QLPreviewController) -> Int { 1 }

    func previewController(_ controller: QLPreviewController, previewItemAt index: Int) -> QLPreviewItem {
        file as NSURL
    }

    func previewControllerDidDismiss(_ controller: QLPreviewController) {
        try? FileManager.default.removeItem(at: Self.folder)
        closed()
    }
}

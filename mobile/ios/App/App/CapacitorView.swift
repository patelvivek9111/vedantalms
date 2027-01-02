import SwiftUI
import Capacitor

struct CapacitorView: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> ShellViewController {
        ShellViewController()
    }

    func updateUIViewController(_ controller: ShellViewController, context: Context) {}
}

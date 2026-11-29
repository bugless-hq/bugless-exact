import Foundation
#if canImport(UIKit) && os(iOS)
import UIKit
#endif

final class ZeroBugsScreenshot: ExactModule, @unchecked Sendable {
    private let center = NotificationCenter.default
    private var observers: [NSObjectProtocol] = []
    private var active: Double?
    private var lastActivation = -Double.infinity
    private var captured = false

    deinit {
        observers.forEach(center.removeObserver)
    }

    override func call(_ request: [String: Any]) -> [String: Any] {
        #if canImport(UIKit) && os(iOS)
        guard let operation = request["zeroBugsScreenshot"] as? String,
              let activation = request["activation"] as? Double else {
            return ["available": false]
        }
        let result: (available: Bool, captured: Bool?) = MainActor.assumeIsolated {
            switch operation {
            case "status":
                return (true, nil)
            case "start":
                guard activation > lastActivation else { return (true, nil) }
                stop()
                lastActivation = activation
                active = activation
                observers = [
                    center.addObserver(forName: UIApplication.userDidTakeScreenshotNotification,
                                       object: nil, queue: .main) { [weak self] _ in
                        MainActor.assumeIsolated {
                            if UIApplication.shared.applicationState == .active, self?.active == activation {
                                self?.captured = true
                            }
                        }
                    },
                    center.addObserver(forName: UIApplication.willResignActiveNotification,
                                       object: nil, queue: .main) { [weak self] _ in
                        MainActor.assumeIsolated { self?.captured = false }
                    }
                ]
                return (true, nil)
            case "read":
                let detected = active == activation && captured && UIApplication.shared.applicationState == .active
                if active == activation { captured = false }
                return (true, detected)
            case "stop":
                if active == activation { stop() }
                return (true, nil)
            default:
                return (false, nil)
            }
        }
        var response: [String: Any] = ["available": result.available]
        response["captured"] = result.captured
        return response
        #else
        return ["available": false]
        #endif
    }

    override func destroy() {
        stop()
    }

    private func stop() {
        observers.forEach(center.removeObserver)
        observers.removeAll()
        active = nil
        captured = false
    }
}

let exactModule: ExactModule.Type = ZeroBugsScreenshot.self

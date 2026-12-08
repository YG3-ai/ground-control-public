import AppKit
import Foundation
import SwiftUI

@main
struct GroundControlMenuApp: App {
  @NSApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate
  @StateObject private var model = StatusModel()

  var body: some Scene {
    MenuBarExtra {
      ContentView(model: model)
    } label: {
      Image(nsImage: menuBarStatusImage)
    }
    .menuBarExtraStyle(.menu)

    WindowGroup(id: "dashboard") {
      DashboardView(model: model)
    }
    .windowResizability(.contentSize)
    .defaultPosition(.center)
  }

  private var menuBarStatusImage: NSImage {
    let symbolName: String
    if !model.pendingApprovals.isEmpty {
      symbolName = "bell.badge"
    } else if model.workerConnected && model.relayOk {
      symbolName = "shield.checkered"
    } else {
      symbolName = model.iconName
    }
    let config = NSImage.SymbolConfiguration(pointSize: 13, weight: .semibold)
    if let symbol = NSImage(systemSymbolName: symbolName, accessibilityDescription: "Ground Control")?
      .withSymbolConfiguration(config) {
      symbol.isTemplate = true
      return symbol
    }
    return MenuBarIcon.image
  }
}

struct ApprovalItem: Identifiable {
  let id: String
  let title: String
  let detail: String
  let kind: String
}

@MainActor
final class StatusModel: ObservableObject {
  @Published var workerConnected = false
  @Published var relayOk = false
  @Published var publicURL = ""
  @Published var lastChecked = "never"
  @Published var detail = "Checking…"
  @Published var pendingApprovals: [ApprovalItem] = []
  @Published var localControlOk = false
  @Published var runtimeMessage = "Starting local runtime…"

  private var timer: Timer?
  private var lastSelfHeal = Date.distantPast

  var iconName: String {
    if !pendingApprovals.isEmpty { return "bell.badge" }
    if workerConnected && relayOk { return "antenna.radiowaves.left.and.right" }
    if relayOk { return "antenna.radiowaves.left.and.right.slash" }
    return "exclamationmark.triangle"
  }

  var statusLine: String {
    if !pendingApprovals.isEmpty {
      return "\(pendingApprovals.count) approval(s) waiting"
    }
    if workerConnected { return "Running · worker connected" }
    if relayOk { return "Relay up · worker disconnected" }
    return "Not reachable"
  }

  init() {
    startBackendServices()
    refresh()
    timer = Timer.scheduledTimer(withTimeInterval: 5, repeats: true) { [weak self] _ in
      Task { @MainActor in self?.refresh() }
    }
  }

  /// Installs and starts the runtime bundled with the app under Application
  /// Support; it never relies on a private source checkout path.
  private func startBackendServices() {
    RuntimeManager.installAndStart { result in
      switch result {
      case .success:
        self.runtimeMessage = "Local relay and worker are starting."
      case .failure(let error):
        // The dashboard remains available and shows the concrete local error.
        // A later refresh/start attempt can recover after disk or launchd fixes.
        self.runtimeMessage = "Local runtime did not start: \(error.localizedDescription)"
        print("Ground Control runtime: \(error.localizedDescription)")
      }
    }
  }

  /// Re-run ensure-services when relay is up but the worker socket is down (throttled).
  private func selfHealBackendIfNeeded(relayUp: Bool, workerUp: Bool) {
    guard relayUp, !workerUp else { return }
    let now = Date()
    guard now.timeIntervalSince(lastSelfHeal) >= 30 else { return }
    lastSelfHeal = now
    Self.runEnsureServicesScript()
  }

  private static func runEnsureServicesScript() {
    RuntimeManager.installAndStart { _ in }
  }

  func signInToYg3() {
    runtimeMessage = "Opening secure YG3 sign-in…"
    RuntimeManager.signInToYg3 { [weak self] result in
      switch result {
      case .success:
        self?.runtimeMessage = "YG3 connected for this Mac user."
      case .failure(let error):
        self?.runtimeMessage = "YG3 sign-in did not complete: \(error.localizedDescription)"
      }
    }
  }

  struct UpdateCheck {
    let message: String
    let pageURL: URL?
  }

  func checkForUpdates() async -> UpdateCheck {
    let current = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "unknown"
    let pageURL = (Bundle.main.object(forInfoDictionaryKey: "GCReleasePageURL") as? String).flatMap(URL.init(string:))
    guard let endpoint = (Bundle.main.object(forInfoDictionaryKey: "GCReleaseAPIURL") as? String).flatMap(URL.init(string:)) else {
      return UpdateCheck(message: "Current version: \(current). Update checking is not configured.", pageURL: pageURL)
    }
    do {
      var request = URLRequest(url: endpoint)
      request.setValue("GroundControlMenu", forHTTPHeaderField: "User-Agent")
      let (data, response) = try await URLSession.shared.data(for: request)
      guard let http = response as? HTTPURLResponse, http.statusCode == 200,
            let json = try JSONSerialization.jsonObject(with: data) as? [String: Any],
            let tag = json["tag_name"] as? String else {
        return UpdateCheck(message: "Current version: \(current). The latest public version could not be read.", pageURL: pageURL)
      }
      let latest = tag.trimmingCharacters(in: CharacterSet(charactersIn: "vV"))
      let newer = Self.version(latest, isNewerThan: current)
      return UpdateCheck(message: newer ? "Update available: \(latest) (current: \(current))." : "You’re up to date: \(current) (latest: \(latest)).", pageURL: pageURL)
    } catch {
      return UpdateCheck(message: "Current version: \(current). Could not reach the public release feed.", pageURL: pageURL)
    }
  }

  private static func version(_ candidate: String, isNewerThan current: String) -> Bool {
    func parts(_ value: String) -> [Int] {
      value.split(separator: ".").map { Int($0.prefix { $0.isNumber }) ?? 0 }
    }
    let a = parts(candidate), b = parts(current)
    for i in 0..<max(a.count, b.count) {
      let left = i < a.count ? a[i] : 0, right = i < b.count ? b[i] : 0
      if left != right { return left > right }
    }
    return false
  }

  func refresh() {
    Task {
      async let health = Self.fetchHealth()
      async let approvals = Self.fetchApprovals()
      let (h, a) = await (health, approvals)
      await MainActor.run {
        self.relayOk = h.ok
        self.workerConnected = h.worker
        self.publicURL = h.url
        self.detail = h.detail
        self.localControlOk = a.ok
        self.pendingApprovals = a.items
        let fmt = DateFormatter()
        fmt.timeStyle = .short
        self.lastChecked = fmt.string(from: Date())
        self.selfHealBackendIfNeeded(relayUp: h.ok, workerUp: h.worker)
      }
    }
  }

  func resolve(id: String, approve: Bool) {
    Task {
      await Self.postResolve(id: id, approve: approve)
      await MainActor.run { self.refresh() }
    }
  }

  private struct Health {
    var ok: Bool
    var worker: Bool
    var url: String
    var detail: String
  }

  private struct ApprovalsFetch {
    var ok: Bool
    var items: [ApprovalItem]
  }

  private static func fetchHealth() async -> Health {
    guard let url = URL(string: "http://127.0.0.1:8787/healthz") else {
      return Health(ok: false, worker: false, url: "", detail: "bad url")
    }
    do {
      let (data, response) = try await URLSession.shared.data(from: url)
      guard let http = response as? HTTPURLResponse, http.statusCode == 200 else {
        return Health(ok: false, worker: false, url: "", detail: "relay not responding")
      }
      let json = try JSONSerialization.jsonObject(with: data) as? [String: Any]
      let worker = (json?["worker"] as? [String: Any])?["connected"] as? Bool ?? false
      let pub = json?["public_base_url"] as? String ?? ""
      return Health(
        ok: true,
        worker: worker,
        url: pub,
        detail: worker ? "ChatGPT can reach your Mac" : "Start/reconnect worker"
      )
    } catch {
      return Health(ok: false, worker: false, url: "", detail: "relay offline")
    }
  }

  private static func fetchApprovals() async -> ApprovalsFetch {
    guard let url = URL(string: "http://127.0.0.1:8788/approvals") else {
      return ApprovalsFetch(ok: false, items: [])
    }
    do {
      let (data, response) = try await URLSession.shared.data(from: url)
      guard let http = response as? HTTPURLResponse, http.statusCode == 200 else {
        return ApprovalsFetch(ok: false, items: [])
      }
      let json = try JSONSerialization.jsonObject(with: data) as? [String: Any]
      let raw = json?["approvals"] as? [[String: Any]] ?? []
      let items = raw.compactMap { row -> ApprovalItem? in
        guard let id = row["id"] as? String,
              let title = row["title"] as? String else { return nil }
        let status = row["status"] as? String ?? ""
        guard status == "pending" else { return nil }
        return ApprovalItem(
          id: id,
          title: title,
          detail: (row["detail"] as? String) ?? "",
          kind: (row["kind"] as? String) ?? "general"
        )
      }
      return ApprovalsFetch(ok: true, items: items)
    } catch {
      return ApprovalsFetch(ok: false, items: [])
    }
  }

  private static func postResolve(id: String, approve: Bool) async {
    let action = approve ? "approve" : "deny"
    guard let url = URL(string: "http://127.0.0.1:8788/approvals/\(id)/\(action)") else {
      return
    }
    var req = URLRequest(url: url)
    req.httpMethod = "POST"
    req.setValue("application/json", forHTTPHeaderField: "Content-Type")
    req.httpBody = Data(#"{"note":"menubar"}"#.utf8)
    _ = try? await URLSession.shared.data(for: req)
  }
}

struct ContentView: View {
  @ObservedObject var model: StatusModel
  @Environment(\.openWindow) private var openWindow
  private var root: String? { ProcessInfo.processInfo.environment["GROUND_CONTROL_ROOT"] }

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      Text("Ground Control")
        .font(.headline)
      Text(model.statusLine)
        .foregroundStyle(model.workerConnected ? .primary : .secondary)
      Text(model.detail)
        .font(.caption)
        .foregroundStyle(.secondary)
      Text("Checked \(model.lastChecked)")
        .font(.caption2)
        .foregroundStyle(.tertiary)
      if model.localControlOk {
        Text("Local approvals API · :8788")
          .font(.caption2)
          .foregroundStyle(.tertiary)
      }

      if !model.pendingApprovals.isEmpty {
        Divider()
        Text("Pending approvals")
          .font(.caption)
          .foregroundStyle(.secondary)
        ForEach(model.pendingApprovals) { item in
          Text("\(item.kind): \(item.title)")
            .lineLimit(2)
          HStack {
            Button("Approve") { model.resolve(id: item.id, approve: true) }
            Button("Deny", role: .destructive) {
              model.resolve(id: item.id, approve: false)
            }
          }
        }
      }

      Divider()

      Button("Open dashboard window") {
        openWindow(id: "dashboard")
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) {
          AppDelegate.showDashboard()
        }
      }
      Button("Refresh status") { model.refresh() }
      Button("Check for updates…") { checkForUpdates() }
      Button("Open whiteboard") {
        if let url = URL(string: "http://127.0.0.1:8788/") {
          NSWorkspace.shared.open(url)
        }
      }
      if let root {
        Button("Open logs folder") { open(root + "/logs") }
      }
      if !model.publicURL.isEmpty {
        Button("Copy MCP URL") {
          NSPasteboard.general.clearContents()
          NSPasteboard.general.setString(model.publicURL + "/mcp", forType: .string)
        }
      }

      Divider()

      Button("Quit menu only (keep worker running)") {
        NSApp.terminate(nil)
      }

      Button("Stop Ground Control services…", role: .destructive) {
        confirmStopServices()
      }
    }
    .padding(4)
    .onReceive(NotificationCenter.default.publisher(for: .groundControlShowDashboard)) { _ in
      openWindow(id: "dashboard")
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) {
        AppDelegate.showDashboard()
      }
    }
  }

  private func open(_ path: String) {
    NSWorkspace.shared.open(URL(fileURLWithPath: path))
  }

  private func confirmStopServices() {
    guard let root else { return }
    let alert = NSAlert()
    alert.messageText = "Stop Ground Control?"
    alert.informativeText =
      "This stops relay, ngrok, and the worker LaunchAgents. Active ChatGPT jobs will lose the Mac connection. The menu bar icon will quit too."
    alert.alertStyle = .warning
    alert.addButton(withTitle: "Stop services")
    alert.addButton(withTitle: "Cancel")
    if alert.runModal() == .alertFirstButtonReturn {
      let script = root + "/scripts/uninstall-launchagents.sh"
      let task = Process()
      task.executableURL = URL(fileURLWithPath: "/bin/bash")
      task.arguments = [script]
      try? task.run()
      task.waitUntilExit()
      NSApp.terminate(nil)
    }
  }

  private func checkForUpdates() {
    Task {
      let result = await model.checkForUpdates()
      let alert = NSAlert()
      alert.messageText = "Ground Control updates"
      alert.informativeText = result.message
      if result.pageURL != nil { alert.addButton(withTitle: "Open releases") }
      alert.addButton(withTitle: "OK")
      if alert.runModal() == .alertFirstButtonReturn, let pageURL = result.pageURL {
        NSWorkspace.shared.open(pageURL)
      }
    }
  }
}

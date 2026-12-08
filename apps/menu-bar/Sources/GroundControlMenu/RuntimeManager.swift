import Foundation

/// Installs the generic runtime that ships inside the app into a location the
/// current macOS user owns.  No mutable state belongs in Ground Control.app:
/// the runtime creates its .env, relay data and YG3 metadata after installation.
enum RuntimeManager {
  private static let directoryName = "Ground Control"

  static func runtimeRoot() throws -> URL {
    guard let appSupport = FileManager.default.urls(
      for: .applicationSupportDirectory, in: .userDomainMask
    ).first else {
      throw RuntimeError.applicationSupportUnavailable
    }
    return appSupport.appendingPathComponent(directoryName, isDirectory: true)
      .appendingPathComponent("runtime", isDirectory: true)
  }

  static func installAndStart(completion: @escaping (Result<Void, Error>) -> Void) {
    DispatchQueue.global(qos: .utility).async {
      do {
        let root = try installRuntime()
        try runBootstrap(root: root, arguments: ["--start"])
        DispatchQueue.main.async { completion(.success(())) }
      } catch {
        DispatchQueue.main.async { completion(.failure(error)) }
      }
    }
  }

  static func signInToYg3(completion: @escaping (Result<Void, Error>) -> Void) {
    DispatchQueue.global(qos: .userInitiated).async {
      do {
        let root = try installRuntime()
        try runBootstrap(root: root, arguments: ["--yg3-login"])
        DispatchQueue.main.async { completion(.success(())) }
      } catch {
        DispatchQueue.main.async { completion(.failure(error)) }
      }
    }
  }

  /// Refresh immutable runtime files on app update, while preserving all local
  /// state, including Keychain references, .env, config, data and logs.
  @discardableResult
  private static func installRuntime() throws -> URL {
    guard let source = Bundle.main.resourceURL?.appendingPathComponent("runtime", isDirectory: true),
          FileManager.default.fileExists(atPath: source.path) else {
      throw RuntimeError.embeddedRuntimeMissing
    }
    let root = try runtimeRoot()
    let fm = FileManager.default
    try fm.createDirectory(at: root, withIntermediateDirectories: true)
    let immutable = ["node", "node_modules", "packages", "scripts", "bootstrap.mjs", "runtime-service.mjs", "config.template.yaml"]
    for item in immutable {
      let from = source.appendingPathComponent(item)
      let to = root.appendingPathComponent(item)
      guard fm.fileExists(atPath: from.path) else { throw RuntimeError.embeddedRuntimeMissing }
      if fm.fileExists(atPath: to.path) {
        try fm.removeItem(at: to)
      }
      try fm.copyItem(at: from, to: to)
    }
    return root
  }

  private static func runBootstrap(root: URL, arguments: [String]) throws {
    let task = Process()
    task.executableURL = root.appendingPathComponent("node")
    task.arguments = [root.appendingPathComponent("bootstrap.mjs").path, "--root", root.path] + arguments
    task.currentDirectoryURL = root
    task.environment = ProcessInfo.processInfo.environment.merging([
      "GROUND_CONTROL_RUNTIME_ROOT": root.path,
    ]) { _, new in new }
    let output = Pipe()
    task.standardOutput = output
    task.standardError = output
    try task.run()
    task.waitUntilExit()
    if task.terminationStatus != 0 {
      let message = String(data: output.fileHandleForReading.readDataToEndOfFile(), encoding: .utf8) ?? "runtime bootstrap failed"
      throw RuntimeError.bootstrapFailed(message.trimmingCharacters(in: .whitespacesAndNewlines))
    }
  }

  enum RuntimeError: LocalizedError {
    case applicationSupportUnavailable
    case embeddedRuntimeMissing
    case bootstrapFailed(String)

    var errorDescription: String? {
      switch self {
      case .applicationSupportUnavailable: return "Application Support is unavailable."
      case .embeddedRuntimeMissing: return "The app’s bundled runtime is missing. Reinstall Ground Control."
      case .bootstrapFailed(let message): return message.isEmpty ? "Ground Control could not start its local service." : message
      }
    }
  }
}

import Foundation
import Network

/// Cerca sulla rete locale i dispositivi che rispondono su una porta, un gruppo alla volta.
/// Lo stato si tocca solo dalla coda `queue`.
final class Finder {
  private static let atOnce = 64

  private let queue = DispatchQueue(label: "ninnolo.cerca", qos: .userInitiated)
  private let port: NWEndpoint.Port
  private let timeout: Double
  private let done: ([String]) -> Void
  private var waiting: [String]
  private var active: [String: NWConnection] = [:]
  private var found: [String] = []

  init(hosts: [String], port: UInt16, timeout: Double, done: @escaping ([String]) -> Void) {
    self.waiting = hosts
    self.port = NWEndpoint.Port(rawValue: port) ?? .any
    self.timeout = timeout
    self.done = done
  }

  func start() { queue.async { self.next() } }

  private func next() {
    while active.count < Finder.atOnce, let host = waiting.popLast() { probe(host) }
    if active.isEmpty { done(found) }
  }

  private func probe(_ host: String) {
    let connection = NWConnection(host: NWEndpoint.Host(host), port: port, using: .tcp)
    active[host] = connection
    connection.stateUpdateHandler = { state in
      switch state {
      case .ready: self.end(host, open: true)
      case .failed, .waiting(.posix(.ECONNREFUSED)): self.end(host, open: false)
      default: break
      }
    }
    connection.start(queue: queue)
    queue.asyncAfter(deadline: .now() + timeout) { self.end(host, open: false) }
  }

  private func end(_ host: String, open: Bool) {
    guard let connection = active.removeValue(forKey: host) else { return }
    connection.stateUpdateHandler = nil
    connection.cancel()
    if open { found.append(host) }
    next()
  }
}

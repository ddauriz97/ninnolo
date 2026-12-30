import AVFoundation
import AudioToolbox
import ExpoModulesCore
import UIKit

public class GuardiaModule: Module {
  public func definition() -> ModuleDefinition {
    Name("Guardia")
    Events("onTick", "onAlarm")

    OnCreate {
      Watchdog.shared.onTick = { [weak self] in self?.sendEvent("onTick", [:]) }
      Watchdog.shared.onAlarm = { [weak self] active in
        self?.sendEvent("onAlarm", ["active": active])
      }
    }

    OnDestroy {
      Watchdog.shared.onTick = nil
      Watchdog.shared.onAlarm = nil
    }

    // Titolo e testo servono solo alla notifica di Android.
    Function("start") { (role: String, _: String, _: String) in
      Watchdog.shared.start(role: role)
    }
    Function("stop") { Watchdog.shared.stop() }
    Function("arm") { (ms: Int) in Watchdog.shared.arm(seconds: Double(ms) / 1000) }
    Function("beat") { Watchdog.shared.beat() }
    Function("snooze") { (ms: Int) in Watchdog.shared.snooze(seconds: Double(ms) / 1000) }
    Function("testAlarm") { Watchdog.shared.test() }
    Function("buzz") { Watchdog.shared.buzz() }
    Function("getAddresses") { () -> [String] in localAddresses() }

    Function("getBattery") { () -> [String: Any] in
      let device = UIDevice.current
      device.isBatteryMonitoringEnabled = true
      return [
        "level": Double(device.batteryLevel),
        "charging": device.batteryState == .charging || device.batteryState == .full
      ]
    }

    Function("getVolume") { () -> Double in
      Double(AVAudioSession.sharedInstance().outputVolume)
    }
  }
}

/// Indirizzi locali, compreso quello dell'hotspot; esclude rete mobile e VPN.
private func localAddresses() -> [String] {
  var result: [String] = []
  var first: UnsafeMutablePointer<ifaddrs>?
  guard getifaddrs(&first) == 0 else { return [] }
  defer { freeifaddrs(first) }

  var cursor = first
  while let current = cursor {
    cursor = current.pointee.ifa_next
    let item = current.pointee
    guard let address = item.ifa_addr, address.pointee.sa_family == UInt8(AF_INET) else { continue }
    guard item.ifa_flags & UInt32(IFF_UP) != 0 else { continue }
    let name = String(cString: item.ifa_name)
    guard name.hasPrefix("en") || name.hasPrefix("bridge") else { continue }

    var host = [CChar](repeating: 0, count: Int(NI_MAXHOST))
    let status = getnameinfo(
      address, socklen_t(address.pointee.sa_len),
      &host, socklen_t(host.count), nil, 0, NI_NUMERICHOST)
    if status == 0 {
      let text = String(cString: host)
      if !result.contains(text) { result.append(text) }
    }
  }
  return result
}

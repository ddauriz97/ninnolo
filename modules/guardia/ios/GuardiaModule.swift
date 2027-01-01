import AVFoundation
import AudioToolbox
import ExpoModulesCore
import UIKit

public class GuardiaModule: Module {
  public func definition() -> ModuleDefinition {
    Name("Guardia")
    Events("onTick", "onAlarm", "onSegment", "onCapture")

    OnCreate {
      Lens.shared.register()
      Watchdog.shared.onTick = { [weak self] in self?.sendEvent("onTick", [:]) }
      Voice.shared.onCapture = { [weak self] pcm, level in
        self?.sendEvent("onCapture", ["pcm": pcm, "level": level])
      }
      Watchdog.shared.onAlarm = { [weak self] active in
        self?.sendEvent("onAlarm", ["active": active])
      }
    }

    OnDestroy {
      Voice.shared.onCapture = nil
      Watchdog.shared.onTick = nil
      Watchdog.shared.onAlarm = nil
    }

    // Titolo e testo servono solo alla notifica di Android.
    Function("start") { (role: String, _: String, _: String) in
      Watchdog.shared.start(role: role)
    }
    Function("stop") {
      Voice.shared.stop()
      Watchdog.shared.stop()
    }
    Function("arm") { (ms: Int) in Watchdog.shared.arm(seconds: Double(ms) / 1000) }
    Function("disarm") { Watchdog.shared.disarm() }
    Function("beat") { Watchdog.shared.beat() }
    Function("snooze") { (ms: Int) in Watchdog.shared.snooze(seconds: Double(ms) / 1000) }
    Function("setSound") { (name: String) in Watchdog.shared.setSound(name) }
    // iOS non dice alle app se l'interruttore del silenzioso è attivo: qui l'allarme suona sempre.
    Function("setFollowRinger") { (_: Bool) in }
    Function("lastExits") { () -> [String] in [] }
    Function("testAlarm") { Watchdog.shared.test() }

    Function("notice") { (_: String, title: String, text: String) in Watchdog.shared.notice(title, text) }
    Function("clearNotice") { Watchdog.shared.clearNotice() }

    Function("play") { (path: String, volume: Double) in Voice.shared.play(path, volume: volume) }
    Function("setPlayVolume") { (volume: Double) in Voice.shared.setVolume(volume) }
    Function("hush") { Voice.shared.hush() }
    Function("say") { (pcm: String) in Voice.shared.say(pcm) }
    Function("playLevel") { () -> Double in Voice.shared.level() }
    Function("capture") { (on: Bool) -> Bool in Voice.shared.capture(on) }
    // Il riconoscimento ha bisogno del microfono, che qui WebRTC non cede.
    Function("cry") { () -> Double in -1 }
    Function("motion") { () -> Double in Lens.shared.takeMotion() }

    // WebRTC su iPhone non dà accesso al microfono: per ora questo telefono non registra.
    Function("canRecord") { () -> Bool in false }
    Function("record") { (_: String, _: String, _: Int, _: Int) in }
    AsyncFunction("recordEnd") { () in }
    Function("mark") { () in }
    Function("setZoom") { (factor: Double) in Lens.shared.set(factor) }
    Function("takeLevels") { () -> [Double] in [] }

    Function("freeSpace") { () -> Double in
      let home = URL(fileURLWithPath: NSHomeDirectory())
      let values = try? home.resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey])
      return Double(values?.volumeAvailableCapacityForImportantUsage ?? 0)
    }

    Function("keepOutOfBackup") { (path: String) in
      var folder = URL(fileURLWithPath: path, isDirectory: true)
      var values = URLResourceValues()
      values.isExcludedFromBackup = true
      try? folder.setResourceValues(values)
    }

    Function("readChunk") { (path: String, offset: Double, length: Int) -> String? in
      guard let file = FileHandle(forReadingAtPath: path) else { return nil }
      defer { try? file.close() }
      do {
        try file.seek(toOffset: UInt64(offset))
        return try file.read(upToCount: length)?.base64EncodedString()
      } catch {
        return nil
      }
    }

    Function("writeChunk") { (path: String, offset: Double, data: String) in
      guard let bytes = Data(base64Encoded: data) else { return }
      if !FileManager.default.fileExists(atPath: path) {
        FileManager.default.createFile(atPath: path, contents: nil)
      }
      let file = try FileHandle(forWritingTo: URL(fileURLWithPath: path))
      defer { try? file.close() }
      try file.truncate(atOffset: UInt64(offset))
      try file.seek(toOffset: UInt64(offset))
      try file.write(contentsOf: bytes)
    }
    Function("buzz") { Watchdog.shared.buzz() }
    Function("getAddresses") { () -> [String] in localAddresses() }
    // Su iPhone una porta aperta vale per ogni rete: non serve riaprirla.
    Function("networkId") { () -> String in "" }

    AsyncFunction("findOpen") { (hosts: [String], port: Int, timeoutMs: Int, promise: Promise) in
      Finder(hosts: hosts, port: UInt16(clamping: port), timeout: Double(timeoutMs) / 1000) {
        promise.resolve($0)
      }.start()
    }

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
    Function("getAlarmVolume") { () -> Double in
      Double(AVAudioSession.sharedInstance().outputVolume)
    }
    // Il volume di un iPhone lo cambia solo la persona, con i tasti.
    Function("raiseAlarmVolume") { () -> Double in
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

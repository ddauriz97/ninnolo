import AVFoundation
import AudioToolbox
import Foundation
import UserNotifications
import WebRTC

/// Orologio e allarme su una coda propria: funzionano anche se JavaScript si blocca.
/// Tutto lo stato si tocca solo dalla coda `queue`.
final class Watchdog {
  static let shared = Watchdog()

  var onTick: (() -> Void)?
  var onAlarm: ((Bool) -> Void)?

  private let queue = DispatchQueue(label: "ninnolo.guardia", qos: .userInitiated)
  private var timer: DispatchSourceTimer?
  private var ticks = 0
  private var parent = false
  private var armed = false
  private var timeout = 0.0
  private var lastBeat = 0.0
  private var snoozedUntil = 0.0
  private var silence: AVAudioPlayer?
  private var alarm: AVAudioPlayer?
  /// Prove dell'allarme in corso: il battito non le zittisce.
  private var tests = 0
  private var testing: Bool { tests > 0 }
  private var sound = "carillon"
  /// Il file già pronto per l'avviso di chiusura.
  private var savedSound = ""

  private static let closedId = "ninnolo.interrotto"
  private static let noiseId = "ninnolo.rumore"

  private var now: Double { ProcessInfo.processInfo.systemUptime }

  func start(role: String) {
    queue.async {
      guard self.timer == nil else { return }
      self.parent = role == "parent"
      self.armed = false
      self.ticks = 0
      self.openSession()
      self.keepAlive()
      if self.parent {
        UNUserNotificationCenter.current()
          .requestAuthorization(options: [.alert, .sound]) { _, _ in }
      }
      let timer = DispatchSource.makeTimerSource(queue: self.queue)
      timer.schedule(deadline: .now(), repeating: .milliseconds(500))
      timer.setEventHandler { [weak self] in self?.tick() }
      timer.resume()
      self.timer = timer
    }
  }

  func stop() {
    queue.async {
      self.timer?.cancel()
      self.timer = nil
      self.armed = false
      self.hush()
      self.silence?.stop()
      self.silence = nil
      self.cancelClosedWarning()
      let session = RTCAudioSession.sharedInstance()
      session.lockForConfiguration()
      try? session.setActive(false)
      session.unlockForConfiguration()
    }
  }

  func arm(seconds: Double) {
    queue.async {
      self.timeout = seconds
      self.lastBeat = self.now
      self.snoozedUntil = 0
      self.armed = true
    }
  }

  /// L'ascolto è finito apposta: da qui il silenzio è voluto.
  func disarm() {
    queue.async {
      self.armed = false
      if !self.testing { self.hush() }
      self.cancelClosedWarning()
    }
  }

  func beat() {
    queue.async {
      self.lastBeat = self.now
      self.snoozedUntil = 0
      if self.armed && !self.testing { self.hush() }
    }
  }

  func snooze(seconds: Double) {
    queue.async {
      self.snoozedUntil = self.now + seconds
      self.hush()
    }
  }

  func setSound(_ name: String) {
    queue.async { self.sound = name }
  }

  func test() {
    queue.async {
      if self.timer == nil {
        try? AVAudioSession.sharedInstance().setCategory(.playback)
        try? AVAudioSession.sharedInstance().setActive(true)
      }
      self.hush()
      self.tests += 1
      self.ring()
      self.queue.asyncAfter(deadline: .now() + 4) {
        self.tests -= 1
        // Se nel frattempo il collegamento è caduto davvero, l'allarme riparte da solo.
        if !self.testing { self.hush() }
      }
      self.vibrate(times: 3)
    }
  }

  func buzz() {
    queue.async { self.vibrate(times: 3) }
  }

  private func tick() {
    ticks += 1
    if armed && alarm == nil && now >= snoozedUntil && now - lastBeat > timeout { ring() }
    // La vibrazione di iOS non ha il ciclo continuo: si ripete ogni due secondi.
    if alarm != nil && !testing && ticks % 4 == 0 {
      AudioServicesPlaySystemSound(kSystemSoundID_Vibrate)
    }
    // Ogni 5 secondi: dopo una telefonata sessione e suono di fondo vanno riavviati.
    if ticks % 10 == 0 {
      if silence?.isPlaying != true {
        openSession()
        keepAlive()
      }
      if armed { postponeClosedWarning() }
    }
    onTick?()
  }

  /// Audio dall'altoparlante, anche con l'interruttore del silenzioso.
  private func openSession() {
    let config = RTCAudioSessionConfiguration.webRTC()
    config.category = AVAudioSession.Category.playAndRecord.rawValue
    config.categoryOptions = [.defaultToSpeaker, .allowBluetoothA2DP]
    config.mode = AVAudioSession.Mode.videoChat.rawValue
    RTCAudioSessionConfiguration.setWebRTC(config)

    // Attivandola noi, WebRTC non la spegne quando il collegamento cade: è proprio allora
    // che l'app deve restare viva per suonare e ricollegarsi.
    let session = RTCAudioSession.sharedInstance()
    session.lockForConfiguration()
    defer { session.unlockForConfiguration() }
    try? session.setConfiguration(config, active: true)
    try? AVAudioSession.sharedInstance().setAllowHapticsAndSystemSoundsDuringRecording(true)
  }

  private func keepAlive() {
    silence = try? AVAudioPlayer(data: Watchdog.wav([Double](repeating: 0, count: Watchdog.rate)))
    silence?.numberOfLoops = -1
    silence?.play()
  }

  private func ring() {
    guard alarm == nil else { return }
    let player = try? AVAudioPlayer(data: Watchdog.wav(Watchdog.melody(sound)))
    player?.numberOfLoops = -1
    player?.volume = testing ? 0.8 : 0.3
    guard let player, player.play() else {
      // Al prossimo giro si riprova; intanto almeno vibra.
      AudioServicesPlaySystemSound(kSystemSoundID_Vibrate)
      return
    }
    // Comincia piano e cresce in 20 secondi: non spaventa, ma non si può ignorare.
    if !testing { player.setVolume(1, fadeDuration: 20) }
    alarm = player
    onAlarm?(true)
  }

  private func hush() {
    guard let player = alarm else { return }
    alarm = nil
    player.stop()
    onAlarm?(false)
  }

  private func vibrate(times: Int) {
    for i in 0..<times {
      queue.asyncAfter(deadline: .now() + Double(i) * 0.7) {
        AudioServicesPlaySystemSound(kSystemSoundID_Vibrate)
      }
    }
  }

  // MARK: - App chiusa da iOS

  /// Notifica programmata tra 30 secondi e rimandata di continuo: se iOS chiude l'app,
  /// nessuno la rimanda più e il genitore la riceve.
  private func postponeClosedWarning() {
    guard parent else { return }
    let content = UNMutableNotificationContent()
    content.title = translated("monitor_closed", "Monitor interrupted")
    content.body = translated("monitor_closed_hint", "Ninnolo has closed. Tap to reopen it.")
    content.sound = closedSound()
    content.interruptionLevel = .timeSensitive
    UNUserNotificationCenter.current().add(
      UNNotificationRequest(
        identifier: Watchdog.closedId,
        content: content,
        trigger: UNTimeIntervalNotificationTrigger(timeInterval: 30, repeats: false)))
  }

  /// Il suono scelto in Ninnolo: iOS lo cerca in Library/Sounds e lo accetta fino a 30 secondi.
  private func closedSound() -> UNNotificationSound {
    let name = "allarme-\(sound).wav"
    if savedSound != name {
      do {
        let folder = try FileManager.default
          .url(for: .libraryDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
          .appendingPathComponent("Sounds", isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let once = Watchdog.melody(sound)
        let times = max(1, 28 * Watchdog.rate / once.count)
        let long = [[Double]](repeating: once, count: times).flatMap { $0 }
        try Watchdog.wav(long).write(to: folder.appendingPathComponent(name), options: .atomic)
        savedSound = name
      } catch {
        return .default
      }
    }
    return UNNotificationSound(named: UNNotificationSoundName(name))
  }

  // MARK: - Rumori

  /// Un rumore nella stanza: arriva anche all'orologio, se mostra le notifiche dell'iPhone.
  func notice(_ title: String, _ text: String) {
    let content = UNMutableNotificationContent()
    content.title = title
    content.body = text
    content.sound = .default
    content.interruptionLevel = .timeSensitive
    UNUserNotificationCenter.current().add(
      UNNotificationRequest(identifier: Watchdog.noiseId, content: content, trigger: nil))
  }

  func clearNotice() {
    UNUserNotificationCenter.current().removeDeliveredNotifications(withIdentifiers: [Watchdog.noiseId])
  }

  /// Le traduzioni sono in locales/system: Expo le mette accanto a quelle dei permessi.
  private func translated(_ key: String, _ english: String) -> String {
    Bundle.main.localizedString(forKey: key, value: english, table: "InfoPlist")
  }

  private func cancelClosedWarning() {
    UNUserNotificationCenter.current()
      .removePendingNotificationRequests(withIdentifiers: [Watchdog.closedId])
  }

  // MARK: - Suoni generati

  private static let rate = 22050

  private struct Note {
    let at: Double
    let frequency: Double
    let length: Double
    let volume: Double
  }

  /// Suoni dolci, da carillon, uguali a quelli di Android.
  private static func melody(_ name: String) -> [Double] {
    let seconds: Double
    let notes: [Note]
    switch name {
    case "dindon":
      seconds = 3.0
      notes = [
        Note(at: 0, frequency: 659.3, length: 1.2, volume: 1),
        Note(at: 0.55, frequency: 523.3, length: 1.6, volume: 0.9)
      ]
    case "gocce":
      seconds = 2.6
      notes = [
        Note(at: 0, frequency: 880, length: 0.35, volume: 0.8),
        Note(at: 0.22, frequency: 1108.7, length: 0.35, volume: 0.9),
        Note(at: 0.44, frequency: 1318.5, length: 0.5, volume: 1)
      ]
    default:
      seconds = 3.6
      notes = [
        Note(at: 0, frequency: 784, length: 0.9, volume: 0.9),
        Note(at: 0.3, frequency: 659.3, length: 0.9, volume: 0.8),
        Note(at: 0.6, frequency: 784, length: 0.9, volume: 0.9),
        Note(at: 0.9, frequency: 1046.5, length: 1.6, volume: 1)
      ]
    }
    var out = [Double](repeating: 0, count: Int(Double(rate) * seconds))
    for note in notes {
      let from = Int(note.at * Double(rate))
      let count = min(out.count - from, Int(note.length * Double(rate)))
      for i in 0..<count {
        let t = Double(i) / Double(rate)
        let attack = min(1.0, t / 0.008)
        let fade = attack * exp(-4.5 * t / note.length)
        let angle = 2 * Double.pi * note.frequency * t
        let wave = sin(angle) + 0.3 * exp(-6 * t) * sin(2 * angle)
        out[from + i] += wave * fade * note.volume
      }
    }
    let top = out.map { abs($0) }.max() ?? 1
    return out.map { $0 / top * 0.85 }
  }

  /// Audio WAV mono a 16 bit.
  private static func wav(_ samples: [Double]) -> Data {
    var data = Data()
    func put<T: FixedWidthInteger>(_ value: T) {
      withUnsafeBytes(of: value.littleEndian) { data.append(contentsOf: $0) }
    }
    let bytes = UInt32(samples.count * 2)
    data.append(contentsOf: Array("RIFF".utf8))
    put(UInt32(36) + bytes)
    data.append(contentsOf: Array("WAVEfmt ".utf8))
    put(UInt32(16))
    put(UInt16(1))
    put(UInt16(1))
    put(UInt32(rate))
    put(UInt32(rate * 2))
    put(UInt16(2))
    put(UInt16(16))
    data.append(contentsOf: Array("data".utf8))
    put(bytes)
    for sample in samples { put(Int16(sample * Double(Int16.max))) }
    return data
  }
}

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
  private var testing = false

  private static let closedId = "ninnolo.interrotto"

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

  func beat() {
    queue.async {
      self.lastBeat = self.now
      self.snoozedUntil = 0
      if self.armed { self.hush() }
    }
  }

  func snooze(seconds: Double) {
    queue.async {
      self.snoozedUntil = self.now + seconds
      self.hush()
    }
  }

  func test() {
    queue.async {
      if self.timer == nil {
        try? AVAudioSession.sharedInstance().setCategory(.playback)
        try? AVAudioSession.sharedInstance().setActive(true)
      }
      self.testing = true
      self.ring()
      self.queue.asyncAfter(deadline: .now() + 3) {
        self.testing = false
        if !self.armed { self.hush() }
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
    // La vibrazione di iOS non ha il ciclo continuo: si ripete a ogni secondo.
    if alarm != nil && !testing && ticks % 2 == 0 {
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
    silence = try? AVAudioPlayer(data: Watchdog.wav { _ in 0 })
    silence?.numberOfLoops = -1
    silence?.play()
  }

  private func ring() {
    guard alarm == nil else { return }
    let player = try? AVAudioPlayer(data: Watchdog.wav { i in
      let half = Watchdog.rate / 2
      let position = i % half
      let edge = min(1, Double(min(position, half - 1 - position)) / 300)
      let frequency = i < half ? 880.0 : 1174.7
      return sin(2 * .pi * frequency * Double(position) / Double(Watchdog.rate)) * edge * 0.9
    })
    player?.numberOfLoops = -1
    player?.volume = 1
    guard let player, player.play() else {
      // Al prossimo giro si riprova; intanto almeno vibra.
      AudioServicesPlaySystemSound(kSystemSoundID_Vibrate)
      return
    }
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
    content.title = "Monitor interrotto"
    content.body = "Ninnolo si è chiusa. Tocca per riaprirla."
    content.sound = .default
    content.interruptionLevel = .timeSensitive
    UNUserNotificationCenter.current().add(
      UNNotificationRequest(
        identifier: Watchdog.closedId,
        content: content,
        trigger: UNTimeIntervalNotificationTrigger(timeInterval: 30, repeats: false)))
  }

  private func cancelClosedWarning() {
    UNUserNotificationCenter.current()
      .removePendingNotificationRequests(withIdentifiers: [Watchdog.closedId])
  }

  // MARK: - Suoni generati

  private static let rate = 22050

  /// Un secondo di audio WAV mono a 16 bit.
  private static func wav(_ sample: (Int) -> Double) -> Data {
    var data = Data()
    func put<T: FixedWidthInteger>(_ value: T) {
      withUnsafeBytes(of: value.littleEndian) { data.append(contentsOf: $0) }
    }
    let bytes = UInt32(rate * 2)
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
    for i in 0..<rate { put(Int16(sample(i) * Double(Int16.max))) }
    return data
  }
}

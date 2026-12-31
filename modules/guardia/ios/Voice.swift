import AVFoundation
import Foundation

/// Suoni nella stanza (ninna nanna e voce del genitore) e microfono del genitore.
/// Sempre 16 kHz, mono, 16 bit. Tutto lo stato si tocca solo dalla coda `queue`.
final class Voice {
  static let shared = Voice()

  var onCapture: ((String, Double) -> Void)?

  private static let rate = 16000.0
  /// Il suono di un blocco si sente, e torna nel microfono, entro questo tempo.
  private static let heard = 1.3

  private let queue = DispatchQueue(label: "ninnolo.suoni", qos: .userInitiated)
  private let format = AVAudioFormat(
    commonFormat: .pcmFormatFloat32, sampleRate: Voice.rate, channels: 1, interleaved: false)!

  private var engine: AVAudioEngine?
  private let music = AVAudioPlayerNode()
  private let speech = AVAudioPlayerNode()
  private var song: [Float] = []
  /// Volume più alto di ogni decimo di secondo del brano, per sapere quanto se ne sente nel microfono.
  private var peaks: [Double] = []
  private var songStart = 0.0
  private var volume: Float = 0
  private var ending = 0
  private var spoken: [(at: Double, peak: Double)] = []

  private var input: AVAudioEngine?

  private var now: Double { ProcessInfo.processInfo.systemUptime }

  // MARK: - Nella stanza

  func play(_ path: String, volume: Double) {
    queue.async {
      guard var data = FileManager.default.contents(atPath: path) else { return }
      // I suoni dell'app sono WAV con l'intestazione minima; la voce è audio nudo.
      if data.count > 44 && data.prefix(4) == Data("RIFF".utf8) { data = data.subdata(in: 44..<data.count) }
      let samples = Voice.floats(data)
      guard !samples.isEmpty, let buffer = self.buffer(samples), self.openEngine() else { return }
      self.ending += 1
      self.song = samples
      self.peaks = stride(from: 0, to: samples.count, by: 1600).map { from in
        Double(samples[from..<min(samples.count, from + 1600)].map { abs($0) }.max() ?? 0)
      }
      self.volume = Float(volume)
      self.music.stop()
      self.music.volume = self.volume
      self.music.scheduleBuffer(buffer, at: nil, options: .loops)
      self.music.play()
      self.songStart = self.now
    }
  }

  func setVolume(_ volume: Double) {
    queue.async {
      guard !self.song.isEmpty else { return }
      self.volume = Float(volume)
      self.music.volume = self.volume
    }
  }

  /// Sfuma e si ferma.
  func hush() {
    queue.async {
      guard !self.song.isEmpty else { return }
      self.ending += 1
      self.fade(step: 20, id: self.ending)
    }
  }

  private func fade(step: Int, id: Int) {
    guard id == ending else { return }
    guard step > 0 else {
      music.stop()
      song = []
      return
    }
    music.volume = volume * Float(step) / 20
    queue.asyncAfter(deadline: .now() + 0.12) { self.fade(step: step - 1, id: id) }
  }

  func say(_ text: String) {
    guard let data = Data(base64Encoded: text) else { return }
    queue.async {
      let samples = Voice.floats(data)
      guard !samples.isEmpty, let buffer = self.buffer(samples), self.openEngine() else { return }
      self.spoken.append((self.now, Double(samples.map { abs($0) }.max() ?? 0)))
      self.speech.scheduleBuffer(buffer)
      if !self.speech.isPlaying { self.speech.play() }
    }
  }

  /// Il suono più forte uscito da questo telefono poco fa, da 0 a 1.
  func level() -> Double {
    queue.sync {
      let since = now - Voice.heard
      spoken.removeAll { $0.at < since }
      var top = spoken.map { $0.peak }.max() ?? 0
      if !song.isEmpty && !peaks.isEmpty {
        let last = Int((now - songStart) * 10)
        for i in max(0, last - 13)...max(0, last) {
          top = max(top, peaks[i % peaks.count] * Double(music.volume))
        }
      }
      return top
    }
  }

  func stop() {
    queue.async {
      self.ending += 1
      self.song = []
      self.spoken = []
      self.music.stop()
      self.speech.stop()
      self.engine?.stop()
      self.engine = nil
      self.closeInput()
    }
  }

  private func openEngine() -> Bool {
    if let engine, engine.isRunning { return true }
    // Dopo una telefonata il motore si ferma: se ne apre uno nuovo.
    engine?.stop()
    if let old = engine {
      old.detach(music)
      old.detach(speech)
    }
    let fresh = AVAudioEngine()
    fresh.attach(music)
    fresh.attach(speech)
    fresh.connect(music, to: fresh.mainMixerNode, format: format)
    fresh.connect(speech, to: fresh.mainMixerNode, format: format)
    do {
      try fresh.start()
    } catch {
      fresh.detach(music)
      fresh.detach(speech)
      engine = nil
      return false
    }
    engine = fresh
    return true
  }

  private func buffer(_ samples: [Float]) -> AVAudioPCMBuffer? {
    guard let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(samples.count)),
      let channel = buffer.floatChannelData?[0]
    else { return nil }
    buffer.frameLength = AVAudioFrameCount(samples.count)
    for (i, v) in samples.enumerated() { channel[i] = v }
    return buffer
  }

  private static func floats(_ data: Data) -> [Float] {
    data.withUnsafeBytes { raw in
      (0..<raw.count / 2).map { i in
        Float(Int16(littleEndian: raw.loadUnaligned(fromByteOffset: i * 2, as: Int16.self))) / 32768
      }
    }
  }

  // MARK: - Microfono del genitore

  func capture(_ on: Bool) -> Bool {
    queue.sync {
      closeInput()
      if !on { return true }
      guard AVAudioSession.sharedInstance().recordPermission == .granted else { return false }
      let engine = AVAudioEngine()
      let source = engine.inputNode.outputFormat(forBus: 0)
      guard source.sampleRate > 0, source.channelCount > 0,
        let target = AVAudioFormat(
          commonFormat: .pcmFormatInt16, sampleRate: Voice.rate, channels: 1, interleaved: true),
        let converter = AVAudioConverter(from: source, to: target)
      else { return false }
      engine.inputNode.installTap(
        onBus: 0, bufferSize: AVAudioFrameCount(source.sampleRate / 10), format: source
      ) { [weak self] buffer, _ in
        let room = AVAudioFrameCount(Double(buffer.frameLength) * Voice.rate / source.sampleRate) + 32
        guard let out = AVAudioPCMBuffer(pcmFormat: target, frameCapacity: room) else { return }
        var given = false
        converter.convert(to: out, error: nil) { _, status in
          status.pointee = given ? .noDataNow : .haveData
          defer { given = true }
          return given ? nil : buffer
        }
        guard out.frameLength > 0, let samples = out.int16ChannelData?[0] else { return }
        let count = Int(out.frameLength)
        let top = (0..<count).map { abs(Int(samples[$0])) }.max() ?? 0
        let data = Data(bytes: samples, count: count * 2)
        self?.onCapture?(data.base64EncodedString(), Double(top) / 32768)
      }
      do {
        try engine.start()
      } catch {
        engine.inputNode.removeTap(onBus: 0)
        return false
      }
      input = engine
      return true
    }
  }

  private func closeInput() {
    input?.inputNode.removeTap(onBus: 0)
    input?.stop()
    input = nil
  }
}

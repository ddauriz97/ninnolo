import Foundation
import WebRTC

/// Passaggio di ogni fotogramma: ritaglia il centro per lo zoom, senza copiare l'immagine.
@objc(NinnoloLens)
final class Lens: NSObject {
  static let shared = Lens()

  private let lock = NSLock()
  private var target = 1.0
  private var zoom = 1.0
  private static let longSide = 1280.0

  private static let gridW = 40
  private static let gridH = 24
  private var seen: [Float]?
  private var seenAt = 0.0
  private var motion = -1.0

  /// Parte dell'immagine cambiata dall'ultima chiamata, da 0 a 1; negativa se la fotocamera è spenta.
  func takeMotion() -> Double {
    lock.lock()
    defer { lock.unlock() }
    let share = motion
    motion = -1
    return share
  }

  /// Due volte al secondo confronta la luce di una griglia di riquadri con quella di prima.
  private func watch(_ pixels: CVPixelBuffer) {
    let now = ProcessInfo.processInfo.systemUptime
    guard now - seenAt >= 0.48, CVPixelBufferGetPlaneCount(pixels) > 0 else { return }
    seenAt = now
    CVPixelBufferLockBaseAddress(pixels, .readOnly)
    defer { CVPixelBufferUnlockBaseAddress(pixels, .readOnly) }
    guard let base = CVPixelBufferGetBaseAddressOfPlane(pixels, 0)?.assumingMemoryBound(to: UInt8.self)
    else { return }
    let stride = CVPixelBufferGetBytesPerRowOfPlane(pixels, 0)
    let cellW = CVPixelBufferGetWidthOfPlane(pixels, 0) / Lens.gridW
    let cellH = CVPixelBufferGetHeightOfPlane(pixels, 0) / Lens.gridH
    guard cellW > 0, cellH > 0 else { return }
    var cells = [Float](repeating: 0, count: Lens.gridW * Lens.gridH)
    for i in cells.indices {
      let x = i % Lens.gridW * cellW
      let y = i / Lens.gridW * cellH
      var sum = 0
      // 64 punti per riquadro bastano a togliere il disturbo.
      for a in 0..<8 { for b in 0..<8 { sum += Int(base[(y + a * cellH / 8) * stride + x + b * cellW / 8]) } }
      cells[i] = Float(sum) / 64
    }
    defer { seen = cells }
    guard let before = seen else { return }
    let change = zip(cells, before).map { $0 - $1 }
    // Un cambio di luce uguale dappertutto non è un movimento.
    let common = change.sorted()[change.count / 2]
    let share = Double(change.filter { abs($0 - common) > 9 }.count) / Double(change.count)
    lock.lock()
    motion = max(motion, share)
    lock.unlock()
  }

  func set(_ factor: Double) {
    lock.lock()
    target = min(4, max(1, factor))
    lock.unlock()
  }

  /// react-native-webrtc non espone un modulo a Swift: lo si raggiunge per nome.
  func register() {
    guard let provider = NSClassFromString("ProcessorProvider") else { return }
    let selector = NSSelectorFromString("addProcessor:forName:")
    guard (provider as AnyObject).responds(to: selector) else { return }
    _ = (provider as AnyObject).perform(selector, with: self, with: "obiettivo" as NSString)
  }

  @objc(capturer:didCaptureVideoFrame:)
  func capturer(_ capturer: RTCVideoCapturer, didCapture frame: RTCVideoFrame) -> RTCVideoFrame {
    guard let source = frame.buffer as? RTCCVPixelBuffer else { return frame }
    watch(source.pixelBuffer)
    lock.lock()
    // Si avvicina un po' a ogni fotogramma: lo zoom scorre invece di saltare.
    zoom = abs(target - zoom) < 0.01 ? target : zoom + (target - zoom) * 0.3
    let factor = zoom
    lock.unlock()

    let width = Double(source.width)
    let height = Double(source.height)
    let cropWidth = even(width / factor)
    let cropHeight = even(height / factor)
    let scale = min(1, Lens.longSide / max(width, height))
    let buffer = RTCCVPixelBuffer(
      pixelBuffer: source.pixelBuffer,
      adaptedWidth: even(width * scale),
      adaptedHeight: even(height * scale),
      cropWidth: cropWidth,
      cropHeight: cropHeight,
      cropX: even((width - Double(cropWidth)) / 2),
      cropY: even((height - Double(cropHeight)) / 2))
    return RTCVideoFrame(buffer: buffer, rotation: frame.rotation, timeStampNs: frame.timeStampNs)
  }

  private func even(_ value: Double) -> Int32 {
    Int32(value / 2) * 2
  }
}

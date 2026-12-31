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
